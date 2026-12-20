const { GEMINI_MODELS, getGeminiClient } = require('../utils/gemini');
const { CURATED_VOICES, inferLanguageFromText, synthesizeSpeechBuffer } = require('../utils/tts');
const Habit = require('../models/Habit');
const Task = require('../models/Task');
const Goal = require('../models/Goal');
const Expense = require('../models/Expense');
const Note = require('../models/Note');
const Automation = require('../models/Automation');

const VALID_TABS = new Set(['dashboard', 'tasks', 'expenses', 'goals', 'habits', 'notes', 'pomodoro', 'fitness', 'settings']);
const FAREWELL_TEXT_REGEX = /^(?:(?:ok|okay|alright|all\s+right|well|thanks|thank\s+you|thanks\s+a\s+lot|thank\s+you\s+so\s+much|got\s+it|cool|great|awesome|no|nope|nah|hey|hi)[\s,!.]*)*(?:bye(?:\s+bye)?|good\s*bye|good\s*night|see\s+(?:you|ya)(?:\s+(?:later|soon|tomorrow))?|catch\s+you\s+later|talk\s+to\s+you\s+later|ttyl|take\s+care|cya|peace\s+out|i'?m\s+done|i\s+am\s+done|we'?re\s+done|that'?s\s+(?:all|it)|that\s+is\s+all|nothing\s+else|you\s+(?:can|may)\s+(?:go|leave|stop|close)(?:\s+now)?|go\s+away|exit|close(?:\s+sage)?|sign\s+off|power\s+off|shut\s+down)(?:[\s,!.]*(?:sage|thanks|thank\s+you|for\s+now|now|please|buddy|friend))*[.!?]*$/i;

let preferredGeminiModel = null;

function isNonRetriableGeminiError(err) {
  const msg = String(err?.message || '').toLowerCase();
  const status = err?.status || err?.statusCode || err?.code;
  return status === 400 || status === 401 || status === 403 || status === 429 ||
    /\b(api key|unauthorized|forbidden|permission denied|quota|rate limit)\b/.test(msg);
}

function isFarewellMessage(rawText) {
  const text = String(rawText || '').trim();
  return Boolean(text && FAREWELL_TEXT_REGEX.test(text));
}

function normalizeTab(raw) {
  const t = String(raw || '').toLowerCase().trim().replace(/[^a-z-]/g, '');
  if (t === 'task' || t === 'tasks' || t === 'kanban' || t === 'todo' || t === 'to-do') return 'tasks';
  if (t === 'habit' || t === 'habits' || t === 'habbit' || t === 'habbits') return 'habits';
  if (t === 'goal' || t === 'goals' || t === 'milestone' || t === 'milestones') return 'goals';
  if (t === 'note' || t === 'notes') return 'notes';
  if (t === 'expense' || t === 'expenses' || t === 'finance' || t === 'money' || t === 'budget') return 'expenses';
  if (t === 'pomodoro' || t === 'focus' || t === 'timer') return 'pomodoro';
  if (t === 'fitness' || t === 'sage' || t === 'workout' || t === 'automation' || t === 'automations') return 'fitness';
  if (t === 'dashboard' || t === 'home' || t === 'overview') return 'dashboard';
  if (t === 'setting' || t === 'settings') return 'settings';
  return VALID_TABS.has(t) ? t : null;
}

function stripLeadingPolitePrefixes(text) {
  let cleaned = String(text || '').trim();
  const prefixRegex = /^(?:(?:hey|hi|ok|okay)\s+)?(?:sage|please|kindly|can\s+you|could\s+you|would\s+you|will\s+you|i\s+want\s+(?:you\s+)?to|i\s+need\s+(?:you\s+)?to|let'?s)\s+/i;
  for (let i = 0; i < 3; i++) {
    const next = cleaned.replace(prefixRegex, '').trim();
    if (next === cleaned) break;
    cleaned = next;
  }
  return cleaned;
}

function extractJsonObject(rawText) {
  let text = String(rawText || '');
  text = text.replace(/<think>[\s\S]*?<\/think>/gi, '');
  text = text.replace(/```json/gi, '').replace(/```/g, '').trim();
  try {
    return JSON.parse(text);
  } catch (_) {
    const firstBrace = text.indexOf('{');
    const lastBrace = text.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return JSON.parse(text.slice(firstBrace, lastBrace + 1));
    }
    throw new Error('Invalid AI JSON response');
  }
}

function normalizeAiActionItem(item) {
  if (!item || typeof item !== 'object') {
    return { action: 'CHAT', payload: {} };
  }
  const action = String(item.action || item.type || 'CHAT').toUpperCase().trim();
  const payload = (item.payload && typeof item.payload === 'object') ? { ...item.payload } : {};

  // Merge top-level payload properties if the LLM emitted flat keys like { action: "NAVIGATE", tab: "tasks" }
  const topLevelKeys = ['tab', 'page', 'target', 'title', 'name', 'priority', 'amount', 'category', 'type', 'description', 'content', 'minutes', 'progress', 'theme', 'prompt', 'triggerType', 'triggerConfig', 'actionType', 'actionPayload'];
  for (const k of topLevelKeys) {
    if (item[k] !== undefined && payload[k] === undefined) {
      payload[k] = item[k];
    }
  }
  if (!payload.tab && (payload.page || payload.target)) {
    payload.tab = payload.page || payload.target;
  }

  return { action, payload };
}

/**
 * Deterministic local NLU parser used when Gemini API is unavailable or unconfigured,
 * and useful for reliable offline/compound command parsing.
 */
function parseCommandLocally(commandText, context = {}) {
  const text = stripLeadingPolitePrefixes(commandText);

  const compoundParts = text.split(/\s+(?:and\s+then|,\s*then)\s+/i);
  if (compoundParts.length > 1) {
    const actions = [];
    const messages = [];
    for (const part of compoundParts) {
      const sub = parseSingleClauseLocally(part.trim(), context);
      if (sub.actions && sub.actions.length) {
        actions.push(...sub.actions);
      } else if (sub.action && sub.action !== 'CHAT') {
        actions.push({ action: sub.action, payload: sub.payload || {} });
      }
      if (sub.message) messages.push(sub.message);
    }
    if (actions.length > 0) {
      return {
        action: actions[0].action,
        payload: actions[0].payload,
        actions,
        message: messages.join(' ')
      };
    }
  }

  return parseSingleClauseLocally(text, context);
}

function parseSingleClauseLocally(rawText, context = {}) {
  const text = stripLeadingPolitePrefixes(rawText);
  const lower = text.toLowerCase().trim();

  if (isFarewellMessage(rawText) || isFarewellMessage(text)) {
    return {
      action: 'CHAT',
      payload: {},
      endSession: true,
      message: 'Goodbye! Let me know whenever you need me.'
    };
  }

  // Theme switching
  if (/\b(light|dark)\s*(mode|theme)\b/i.test(lower)) {
    const theme = /\blight\b/i.test(lower) ? 'light' : 'dark';
    return {
      action: 'SET_THEME',
      payload: { theme },
      message: `Switched workspace to ${theme} mode.`
    };
  }

  // Pomodoro controls
  if (/\b(pause|stop)\s+(the\s+)?(pomodoro|timer|focus)\b/i.test(lower)) {
    return { action: 'PAUSE_POMODORO', payload: {}, message: 'Paused your focus timer.' };
  }
  if (/\b(reset|restart)\s+(the\s+)?(pomodoro|timer|focus)\b/i.test(lower)) {
    return { action: 'RESET_POMODORO', payload: {}, message: 'Reset your focus timer.' };
  }
  const pomoMatch = lower.match(/\b(?:start|begin|set|run)\s+(?:a\s+)?(?:(\d+)\s*(?:min|mins|minute|minutes)\s+)?(?:pomodoro|focus(?:\s+timer|\s+session)?|timer)(?:\s+(?:for\s+)?(\d+)\s*(?:min|mins|minute|minutes))?\b/i);
  if (pomoMatch) {
    const mins = parseInt(pomoMatch[1] || pomoMatch[2] || '25', 10);
    return {
      action: 'START_POMODORO',
      payload: { minutes: Math.max(1, Math.min(180, mins || 25)) },
      message: `Starting a ${Math.max(1, Math.min(180, mins || 25))}-minute focus session.`
    };
  }

  // Create automation (supports explicit "automation" or "when/whenever/every day at ...")
  const isAutomationIntent =
    (/\b(automate|automation|rule|routine)\b/i.test(lower) && /\b(create|add|set|make|when|whenever|every)\b/i.test(lower)) ||
    /^(?:when|whenever)\s+i\s+/i.test(lower) ||
    /^every\s+(?:day|morning|evening)\s+(?:at\s+)?\d{1,2}/i.test(lower);

  if (isAutomationIntent) {
    const timeMatch = lower.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i);
    let triggerType = 'schedule';
    const triggerConfig = { time: '09:00', minAmount: 0, keyword: '' };

    if (/\btask\b.*\b(complete|completed|done|finish)|\b(complete|completed|done|finish)\b.*\btask\b/i.test(lower)) {
      triggerType = 'task_completed';
    } else if (/\b(habit|habbit)\b.*\b(check|complete|done)|\b(check|complete|done)\b.*\b(habit|habbit)\b/i.test(lower)) {
      triggerType = 'habit_checked_in';
    } else if (/\bgoal\b.*\b(reach|complete|done|100)|\b(reach|complete)\b.*\bgoal\b/i.test(lower)) {
      triggerType = 'goal_reached';
    } else if (/\bexpense\b/i.test(lower)) {
      triggerType = 'expense_added';
      const amtMatch = lower.match(/(?:over|above|>=|>)\s*(?:₹|rs\.?|inr|\$)?\s*(\d+)/i);
      if (amtMatch) triggerConfig.minAmount = Number(amtMatch[1]);
    } else if (/\b(pomodoro|focus)\b.*\b(finish|complete|done|end)|\b(finish|complete)\b.*\b(pomodoro|focus)\b/i.test(lower)) {
      triggerType = 'pomodoro_completed';
    } else if (/\bopen\b/i.test(lower)) {
      triggerType = 'app_opened';
    } else if (timeMatch) {
      let hh = Math.max(0, Math.min(23, parseInt(timeMatch[1], 10) || 0));
      const mm = Math.max(0, Math.min(59, parseInt(timeMatch[2] || '0', 10) || 0));
      const ampm = (timeMatch[3] || '').toLowerCase();
      if (ampm === 'pm' && hh < 12) hh += 12;
      if (ampm === 'am' && hh === 12) hh = 0;
      triggerConfig.time = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    }

    const taskMatch = text.match(/(?:add|create)\s+(?:a\s+)?task\s+(?:called\s+|named\s+|of\s+|to\s+)?["']?(.+?)["']?$/i);
    const noteMatch = text.match(/(?:add|create|save)\s+(?:a\s+)?note\s+(?:called\s+|titled\s+|saying\s+)?["']?(.+?)["']?$/i);
    const notifyMatch = text.match(/(?:notify|alert|remind)\s+(?:me\s+)?(?:to\s+|about\s+|saying\s+)?["']?(.+?)["']?$/i);
    const expenseAutoMatch = text.match(/(?:add|log)\s+(?:an?\s+)?expense\s+(?:of\s+)?(?:₹|rs\.?|inr|\$)?\s*(\d+(?:\.\d+)?)\s*(?:on|for)?\s*(.*)$/i);

    let actionType = 'ADD_TASK';
    let actionPayload = { title: 'Automated follow-up', priority: 'Medium' };
    if (noteMatch) {
      actionType = 'ADD_NOTE';
      actionPayload = { title: noteMatch[1].trim().slice(0, 100) || 'Automated Note', content: 'Created automatically by Sage.' };
    } else if (notifyMatch) {
      actionType = 'NOTIFY';
      actionPayload = { message: notifyMatch[1].trim().slice(0, 200) || 'Automated reminder' };
    } else if (expenseAutoMatch) {
      actionType = 'ADD_EXPENSE';
      actionPayload = { amount: parseFloat(expenseAutoMatch[1]), category: (expenseAutoMatch[2] || '').trim() || 'Automated', type: 'Expense' };
    } else if (taskMatch) {
      actionType = 'ADD_TASK';
      actionPayload = { title: taskMatch[1].trim().slice(0, 100) || 'Automated task', priority: 'Medium' };
    } else if (/\bpomodoro|focus\b/i.test(lower) && triggerType !== 'pomodoro_completed') {
      actionType = 'START_POMODORO';
      actionPayload = { minutes: 25 };
    }

    return {
      action: 'CREATE_AUTOMATION',
      payload: {
        name: text.slice(0, 80),
        triggerType,
        triggerConfig,
        actionType,
        actionPayload
      },
      message: `Created automation "${text.slice(0, 60)}".`
    };
  }

  // List automations
  if (/\b(list|show|my)\s+automations?\b/i.test(lower)) {
    const count = (context.automations || []).length;
    const enabledCount = (context.automations || []).filter(a => a.enabled).length;
    return {
      action: 'LIST_AUTOMATIONS',
      payload: {},
      message: count > 0
        ? `You have ${count} automation${count > 1 ? 's' : ''} (${enabledCount} active): ${(context.automations || []).slice(0, 3).map(a => a.name).join(', ')}.`
        : 'You have no automations yet. Open the Sage tab or ask me to create one!'
    };
  }

  // Complete task
  const completeTaskMatch = text.match(/^(?:complete|finish|done with|mark\s+(?:as\s+)?(?:done|completed?))\s+(?:the\s+|my\s+)?(?:task\s+)?["']?(.+?)["']?$/i);
  if (completeTaskMatch && !/\b(habit|habbit)\b/i.test(lower)) {
    return {
      action: 'COMPLETE_TASK',
      payload: { title: completeTaskMatch[1].trim() },
      message: `Marking task "${completeTaskMatch[1].trim()}" as completed.`
    };
  }

  // Check in habit
  const checkinHabitMatch = text.match(/^(?:check\s*in|complete|mark\s+(?:done|complete))\s+(?:the\s+|my\s+)?(?:habit|habbit)\s+(?:of\s+)?["']?(.+?)["']?$/i);
  if (checkinHabitMatch) {
    return {
      action: 'CHECKIN_HABIT',
      payload: { name: checkinHabitMatch[1].trim() },
      message: `Checking in habit "${checkinHabitMatch[1].trim()}".`
    };
  }

  // Add task
  const addTaskMatch = text.match(/^(?:add|create|new|remind me to)\s+(?:a\s+)?(?:(high|medium|low)\s+priority\s+)?(?:task|to-?do)\s+(?:called\s+|named\s+|of\s+|for\s+|about\s+|to\s+)?["']?(.+?)["']?$/i)
    || text.match(/^remind me to\s+["']?(.+?)["']?$/i);
  if (addTaskMatch) {
    const hasPriorityGroup = addTaskMatch.length >= 3;
    const rawTitle = hasPriorityGroup ? addTaskMatch[2] : addTaskMatch[1];
    const title = String(rawTitle || '').replace(/^(?:to|of)\s+/i, '').trim();
    const priority = hasPriorityGroup && addTaskMatch[1]
      ? addTaskMatch[1].charAt(0).toUpperCase() + addTaskMatch[1].slice(1).toLowerCase()
      : 'Medium';
    if (title) {
      return {
        action: 'ADD_TASK',
        payload: { title, priority },
        message: `Added ${priority.toLowerCase()} priority task: "${title}".`
      };
    }
  }

  // Add habit (handles "habit" and common typo "habbit", plus "of / for / to / called / named")
  const addHabitMatch = text.match(/^(?:add|create|track|start|new)\s+(?:a\s+|new\s+)?(?:daily\s+)?(?:habit|habbit)\s+(?:called\s+|named\s+|of\s+|for\s+|about\s+|to\s+)?["']?(.+?)["']?$/i);
  if (addHabitMatch) {
    const habitName = addHabitMatch[1].trim();
    return {
      action: 'ADD_HABIT',
      payload: { name: habitName },
      message: `Added habit: "${habitName}".`
    };
  }

  // Add goal
  const addGoalMatch = text.match(/^(?:add|create|set|new)\s+(?:a\s+)?goal\s+(?:called\s+|named\s+|of\s+|for\s+|to\s+)?["']?(.+?)["']?$/i);
  if (addGoalMatch) {
    return {
      action: 'ADD_GOAL',
      payload: { title: addGoalMatch[1].trim() },
      message: `Added goal: "${addGoalMatch[1].trim()}".`
    };
  }

  // Add note
  const addNoteMatch = text.match(/^(?:add|create|take|write|save)\s+(?:a\s+)?note\s+(?:called\s+|titled\s+|about\s+)?["']?(.+?)["']?$/i);
  if (addNoteMatch) {
    const raw = addNoteMatch[1].trim();
    const [titlePart, ...rest] = raw.split(/:\s*|\s+-\s+/);
    const title = (titlePart || 'Quick Note').trim().slice(0, 100);
    const content = rest.length > 0 ? rest.join(': ').trim() : raw;
    return {
      action: 'ADD_NOTE',
      payload: { title, content },
      message: `Saved note: "${title}".`
    };
  }

  // Add expense or income
  const expMatch = text.match(/(?:add|log|spent|spend|paid|record)\s+(?:an?\s+)?(?:(income|expense)\s+)?(?:of\s+)?(?:₹|rs\.?|inr|\$)?\s*(\d+(?:\.\d+)?)\s*(?:on|for|from|in)?\s*(.*)$/i);
  if (expMatch && (/\b(expense|income|spent|spend|paid|earned|salary)\b/i.test(lower))) {
    const amount = parseFloat(expMatch[2]);
    const type = /\b(income|earned|salary)\b/i.test(lower) ? 'Income' : 'Expense';
    const category = (expMatch[3] || 'General').trim() || 'General';
    return {
      action: 'ADD_EXPENSE',
      payload: { amount, type, category },
      message: `Logged ${type.toLowerCase()} of ₹${amount} under ${category}.`
    };
  }

  // Navigation (supports "navigate to tasks", "go to my tasks", "take me to habits", "open expenses page")
  const navMatch = lower.match(/^(?:go\s+to|open|show(?:\s+me)?|navigate\s+to|switch\s+to|take\s+me\s+to|view)\s+(?:the\s+|my\s+)?([a-z-]+)(?:\s+(?:page|tab|section|module))?$/i);
  if (navMatch) {
    const tab = normalizeTab(navMatch[1]);
    if (tab) {
      return {
        action: 'NAVIGATE',
        payload: { tab },
        message: `Opening ${tab}.`
      };
    }
  }

  // Daily briefing / summary queries
  if (/\b(briefing|summary|status|overview|tasks?|balance|spend|spending|habits?|goals?)\b/i.test(lower)) {
    const pTasks = context.pendingTasksCount ?? 0;
    const balance = context.balance ?? 0;
    const habitCount = (context.habits || []).length;
    const goalCount = (context.goals || []).length;
    return {
      action: 'CHAT',
      payload: {},
      message: `Here is your workspace pulse: you have ${pTasks} pending task${pTasks === 1 ? '' : 's'}, ${goalCount} active goal${goalCount === 1 ? '' : 's'}, ${habitCount} tracked habit${habitCount === 1 ? '' : 's'}, and a net balance of ₹${balance.toLocaleString('en-IN')}.`
    };
  }

  return {
    action: 'CHAT',
    payload: {},
    message: `I heard "${text}". You can ask me to navigate to any tab, add or complete tasks, add or check in habits, log expenses, save notes, start a Pomodoro timer, or create automations!`
  };
}

async function buildWorkspaceContext(userId) {
  const [tasks, goals, habits, expenses, automations, notesCount] = await Promise.all([
    Task.find({ user: userId }).sort({ createdAt: -1 }).limit(15).select('title status priority dueDate'),
    Goal.find({ user: userId, completed: false }).sort({ deadline: 1 }).limit(5).select('title progress deadline'),
    Habit.find({ user: userId }).limit(10).select('name streak tracking'),
    Expense.find({ user: userId }).select('type amount category'),
    Automation.find({ user: userId }).limit(10).select('name enabled triggerType actionType'),
    Note.countDocuments({ user: userId })
  ]);

  let totalIncome = 0;
  let totalExpense = 0;
  expenses.forEach(e => {
    if (e.type === 'Income') totalIncome += e.amount;
    else totalExpense += e.amount;
  });

  const pendingTasks = tasks.filter(t => t.status !== 'Completed');

  return {
    pendingTasksCount: pendingTasks.length,
    pendingTaskTitles: pendingTasks.slice(0, 6).map(t => `${t.title} (${t.priority})`),
    goals: goals.map(g => `${g.title} (${g.progress}%)`),
    habits: habits.map(h => `${h.name} (streak ${h.streak})`),
    balance: totalIncome - totalExpense,
    totalIncome,
    totalExpense,
    notesCount,
    automations
  };
}

function getClientDateKey(date, tzOffsetMinutes) {
  const d = new Date(date);
  if (typeof tzOffsetMinutes === 'number' && Number.isFinite(tzOffsetMinutes)) {
    const shifted = new Date(d.getTime() - tzOffsetMinutes * 60 * 1000);
    return `${shifted.getUTCFullYear()}-${shifted.getUTCMonth()}-${shifted.getUTCDate()}`;
  }
  return d.toDateString();
}

async function executeSingleAction(action, payload = {}, userId, { tzOffset = null } = {}) {
  if (action === 'ADD_HABIT') {
    const habitName = (String(payload.name || payload.title || '').trim() || 'New Habit').slice(0, 100);
    await Habit.create({ user: userId, name: habitName });
    return { action, payload: { name: habitName } };
  }

  if (action === 'CHECKIN_HABIT') {
    const query = String(payload.name || payload.title || '').trim().toLowerCase();
    const habits = await Habit.find({ user: userId });
    const match = habits.find(h => h.name.toLowerCase().includes(query)) || (query === '' ? habits[0] : null);
    if (match) {
      const todayKey = getClientDateKey(new Date(), tzOffset);
      const alreadyDone = (match.tracking || []).some(d => getClientDateKey(d, tzOffset) === todayKey);
      if (!alreadyDone) {
        match.tracking.push(new Date());
        match.streak = (match.streak || 0) + 1;
        await match.save();
      }
      return { action, payload: { name: match.name, streak: match.streak, alreadyDone } };
    }
    return { action: 'CHAT', payload: {} };
  }

  if (action === 'ADD_TASK') {
    const taskTitle = (String(payload.title || payload.name || '').trim() || 'New Task').slice(0, 100);
    const priority = ['Low', 'Medium', 'High'].includes(payload.priority) ? payload.priority : 'Medium';
    await Task.create({
      user: userId,
      title: taskTitle,
      priority,
      status: 'To Do'
    });
    return { action, payload: { title: taskTitle, priority } };
  }

  if (action === 'COMPLETE_TASK') {
    const query = String(payload.title || payload.name || '').trim().toLowerCase();
    const tasks = await Task.find({ user: userId, status: { $ne: 'Completed' } });
    const match = tasks.find(t => t.title.toLowerCase().includes(query)) || (query === '' ? tasks[0] : null);
    if (match) {
      match.status = 'Completed';
      await match.save();
      return { action, payload: { title: match.title, _id: match._id } };
    }
    return { action: 'CHAT', payload: {} };
  }

  if (action === 'ADD_GOAL') {
    const goalTitle = (String(payload.title || payload.name || '').trim() || 'New Goal').slice(0, 100);
    await Goal.create({
      user: userId,
      title: goalTitle,
      deadline: new Date(new Date().setMonth(new Date().getMonth() + 1))
    });
    return { action, payload: { title: goalTitle } };
  }

  if (action === 'UPDATE_GOAL') {
    const query = String(payload.title || payload.name || '').trim().toLowerCase();
    const parsedProgress = Number(payload.progress);
    if (!Number.isFinite(parsedProgress)) {
      return { action: 'CHAT', payload: {} };
    }
    const progress = Math.max(0, Math.min(100, parsedProgress));
    const goals = await Goal.find({ user: userId, completed: false });
    const match = goals.find(g => g.title.toLowerCase().includes(query)) || (query === '' ? goals[0] : null);
    if (match) {
      match.progress = progress;
      if (progress >= 100) match.completed = true;
      await match.save();
      return { action, payload: { title: match.title, progress } };
    }
    return { action: 'CHAT', payload: {} };
  }

  if (action === 'ADD_EXPENSE') {
    const amount = Number(payload.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return { action: 'CHAT', payload: {} };
    }
    const category = (String(payload.category || '').trim() || 'General').slice(0, 80);
    await Expense.create({
      user: userId,
      amount,
      category,
      type: payload.type === 'Income' ? 'Income' : 'Expense',
      description: String(payload.description || '')
    });
    return { action, payload: { ...payload, amount, category } };
  }

  if (action === 'ADD_NOTE') {
    const title = (String(payload.title || '').trim() || 'Quick Note').slice(0, 100);
    const content = String(payload.content || '').trim() || title;
    await Note.create({ user: userId, title, content });
    return { action, payload: { title, content } };
  }

  if (action === 'CREATE_AUTOMATION') {
    const validTriggers = ['schedule', 'task_completed', 'habit_checked_in', 'goal_reached', 'expense_added', 'pomodoro_completed', 'app_opened'];
    const validActions = ['ADD_TASK', 'ADD_NOTE', 'ADD_EXPENSE', 'START_POMODORO', 'NOTIFY'];
    const triggerType = validTriggers.includes(payload.triggerType) ? payload.triggerType : 'schedule';
    const actionType = validActions.includes(payload.actionType) ? payload.actionType : 'ADD_TASK';

    const rawConfig = payload.triggerConfig && typeof payload.triggerConfig === 'object' ? payload.triggerConfig : {};
    const triggerConfig = {
      time: typeof rawConfig.time === 'string' && /^\d{1,2}:\d{2}$/.test(rawConfig.time) ? rawConfig.time : '09:00',
      minAmount: Number.isFinite(Number(rawConfig.minAmount)) ? Math.max(0, Number(rawConfig.minAmount)) : 0,
      keyword: typeof rawConfig.keyword === 'string' ? rawConfig.keyword.trim().slice(0, 80) : ''
    };

    const rawActionPayload = payload.actionPayload && typeof payload.actionPayload === 'object' ? { ...payload.actionPayload } : {};
    if (actionType === 'ADD_EXPENSE') {
      if (rawActionPayload.amount === undefined && payload.amount !== undefined) rawActionPayload.amount = payload.amount;
      if (rawActionPayload.category === undefined && payload.category !== undefined) rawActionPayload.category = payload.category;
    }
    const actionPayload = {
      title: (String(rawActionPayload.title || '').trim() || 'Automated task').slice(0, 100),
      priority: ['Low', 'Medium', 'High'].includes(rawActionPayload.priority) ? rawActionPayload.priority : 'Medium',
      content: String(rawActionPayload.content || '').trim() || 'Created automatically by Sage.',
      minutes: Number.isFinite(Number(rawActionPayload.minutes)) ? Math.max(1, Math.min(180, Number(rawActionPayload.minutes))) : 25,
      message: String(rawActionPayload.message || '').trim() || 'Sage reminder triggered.',
      ...(Number.isFinite(Number(rawActionPayload.amount)) ? { amount: Number(rawActionPayload.amount) } : {}),
      ...(rawActionPayload.category ? { category: String(rawActionPayload.category).trim().slice(0, 80) } : {}),
      type: rawActionPayload.type === 'Income' ? 'Income' : 'Expense'
    };

    const auto = await Automation.create({
      user: userId,
      name: (String(payload.name || '').trim() || 'Sage Automation').slice(0, 100),
      triggerType,
      triggerConfig,
      actionType,
      actionPayload
    });
    return { action, payload: { automation: auto } };
  }

  if (action === 'NAVIGATE' && payload.tab) {
    const tab = normalizeTab(payload.tab);
    return { action, payload: { tab: tab || 'dashboard' } };
  }

  return { action, payload };
}

exports.processCommand = async (req, res) => {
  try {
    const { command, history = [], audioBase64, audioMimeType, tzOffset } = req.body || {};
    const parsedTzOffset = Number.isFinite(Number(tzOffset)) ? Number(tzOffset) : null;
    const userId = req.user._id;

    const hasAudio = typeof audioBase64 === 'string' && audioBase64.trim().length > 0;
    const hasText = typeof command === 'string' && command.trim().length > 0;

    if (!hasAudio && !hasText) {
      return res.status(400).json({ success: false, message: 'No command provided' });
    }

    if (hasAudio && audioBase64.length > 2 * 1024 * 1024) {
      return res.status(400).json({ success: false, message: 'Voice clip is too large.' });
    }

    let trimmedCommand = hasText ? command.trim() : '';
    const quickLocal = (!hasAudio && trimmedCommand)
      ? parseCommandLocally(trimmedCommand, {})
      : null;
    // Never bypass LLM if compound clauses include context-dependent briefing/summary or list automations
    const quickActions = Array.isArray(quickLocal?.actions) ? quickLocal.actions : [];
    const hasContextDependentClause =
      /\b(briefing|summary|status|overview|automations?)\b/i.test(trimmedCommand) ||
      quickActions.some(a => a.action === 'CHAT' || a.action === 'LIST_AUTOMATIONS');
    const canBypassLlm = Boolean(
      quickLocal &&
      !hasContextDependentClause &&
      ((quickLocal.action && quickLocal.action !== 'CHAT' && quickLocal.action !== 'LIST_AUTOMATIONS') || quickLocal.endSession)
    );

    let responseJSON = canBypassLlm ? quickLocal : null;
    let context = null;
    let geminiFailed = false;

    if (!canBypassLlm) {
      const ai = getGeminiClient();

      if (hasAudio && !ai) {
        return res.status(400).json({ success: false, message: 'Voice language auto-detection requires GEMINI_API_KEY.' });
      }

      context = await buildWorkspaceContext(userId);

      if (ai) {
        const systemPrompt = `You are "Sage", an elite multilingual AI productivity assistant and automation engine for ProductiveX.
Current workspace state for this user:
- Pending Tasks (${context.pendingTasksCount}): ${context.pendingTaskTitles.join(', ') || 'None'}
- Active Goals: ${context.goals.join(', ') || 'None'}
- Tracked Habits: ${context.habits.join(', ') || 'None'}
- Finance: Income ₹${context.totalIncome}, Expense ₹${context.totalExpense}, Balance ₹${context.balance}
- Notes count: ${context.notesCount}
- Automations (${context.automations.length}): ${context.automations.map(a => `${a.name} [${a.triggerType}->${a.actionType}, ${a.enabled ? 'ON' : 'OFF'}]`).join('; ') || 'None'}

CRITICAL RULES:
1. Auto-detect the user's spoken or written language and return its ISO-639-1 code in "language" (e.g. "en", "hi", "es", "fr", "de", "ar", "ja", "ko", "pt", "zh", "bn", "ta", "te", "mr").
2. ALWAYS write "message" in the EXACT same language (and natural conversational script/style) that the user used.
3. Always emit the actual action object(s) in "actions" whenever the user asks to navigate, create, complete, log, start, or automate something. Never reply with CHAT alone when an action is requested.
4. ${hasAudio ? 'If the user provided audio, transcribe it verbatim into "transcript". If the audio is silent or unintelligible noise with no real speech, set "transcript": "", "emptyAudio": true, "message": "", "actions": [{"action":"CHAT","payload":{}}].' : ''}

Respond with a STRICT JSON object:
{
  ${hasAudio ? '"transcript": "exact transcription of what the user said",' : ''}
  "language": "en",
  "actions": [
    {
      "action": "NAVIGATE" | "ADD_TASK" | "COMPLETE_TASK" | "ADD_HABIT" | "CHECKIN_HABIT" | "ADD_GOAL" | "UPDATE_GOAL" | "ADD_EXPENSE" | "ADD_NOTE" | "START_POMODORO" | "PAUSE_POMODORO" | "RESET_POMODORO" | "SET_THEME" | "CREATE_AUTOMATION" | "LIST_AUTOMATIONS" | "EDIT_FITNESS" | "CHAT",
      "payload": {}
    }
  ],
  "message": "Concise, helpful conversational reply in the user's exact language.",
  "endSession": false${hasAudio ? ',\n  "emptyAudio": false' : ''}
}

Set "endSession": true whenever the user is declining further help (e.g. "no", "no thanks", "nahi", "no gracias", "non merci"), saying goodbye, or dismissing you in any language (e.g. "bye", "goodbye", "alvida", "see you", "that's all", "I'm done", "you can go"). Otherwise false.

Payload schemas:
- NAVIGATE: { "tab": "dashboard"|"tasks"|"expenses"|"goals"|"habits"|"notes"|"pomodoro"|"fitness"|"settings" }
- ADD_TASK: { "title": string, "priority": "Low"|"Medium"|"High" }
- COMPLETE_TASK: { "title": string }
- ADD_HABIT: { "name": string }
- CHECKIN_HABIT: { "name": string }
- ADD_GOAL: { "title": string }
- UPDATE_GOAL: { "title": string, "progress": number }
- ADD_EXPENSE: { "amount": number, "category": string, "type": "Expense"|"Income", "description": string }
- ADD_NOTE: { "title": string, "content": string }
- START_POMODORO: { "minutes": number }
- SET_THEME: { "theme": "dark"|"light" }
- CREATE_AUTOMATION: { "name": string, "triggerType": "schedule"|"task_completed"|"habit_checked_in"|"goal_reached"|"expense_added"|"pomodoro_completed"|"app_opened", "triggerConfig": { "time": "HH:MM", "minAmount": number, "keyword": string }, "actionType": "ADD_TASK"|"ADD_NOTE"|"ADD_EXPENSE"|"START_POMODORO"|"NOTIFY", "actionPayload": { "title": string, "priority": "Medium", "content": string, "minutes": number, "message": string } }
- EDIT_FITNESS: { "prompt": string }
- CHAT / LIST_AUTOMATIONS / PAUSE_POMODORO / RESET_POMODORO: {}`;

      const contents = [];
      if (Array.isArray(history)) {
        history.slice(-6).forEach(msg => {
          if (msg && (msg.role === 'user' || msg.role === 'assistant') && typeof msg.content === 'string') {
            contents.push({
              role: msg.role === 'assistant' ? 'model' : 'user',
              parts: [{ text: msg.content.slice(0, 500) }]
            });
          }
        });
      }

      if (hasAudio) {
        const cleanMime = String(audioMimeType || 'audio/webm').split(';')[0].trim() || 'audio/webm';
        contents.push({
          role: 'user',
          parts: [
            { inlineData: { mimeType: cleanMime, data: audioBase64.trim() } },
            { text: trimmedCommand ? `Hint/context: ${trimmedCommand}` : 'Transcribe this voice command, detect its language, and respond in that language.' }
          ]
        });
      } else {
        contents.push({ role: 'user', parts: [{ text: trimmedCommand }] });
      }

        const orderedModels = (preferredGeminiModel
          ? [preferredGeminiModel, ...GEMINI_MODELS.filter((m) => m !== preferredGeminiModel)]
          : GEMINI_MODELS).slice(0, 2);

        const geminiTimeoutMs = hasAudio ? 5500 : 3800;

        for (const modelName of orderedModels) {
          const ac = new AbortController();
          const timeoutId = setTimeout(() => ac.abort(), geminiTimeoutMs);
          try {
            const response = await ai.models.generateContent({
              model: modelName,
              contents,
              config: {
                systemInstruction: systemPrompt,
                responseMimeType: 'application/json',
                abortSignal: ac.signal
              }
            });
            clearTimeout(timeoutId);

            const responseText = response.text || '{}';
            const parsed = extractJsonObject(responseText);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              responseJSON = parsed;
              preferredGeminiModel = modelName;
            }
            break;
          } catch (aiError) {
            clearTimeout(timeoutId);
            geminiFailed = true;
            console.error(`Gemini AI Error (${modelName}):`, aiError.message);
            if (isNonRetriableGeminiError(aiError)) break;
          }
        }
      }
    }

    if (hasAudio && !responseJSON && geminiFailed) {
      return res.status(502).json({
        success: false,
        message: 'Voice transcription service is temporarily unavailable. Please try typing or speaking again.'
      });
    }

    if (hasAudio && (!responseJSON || responseJSON.emptyAudio || !String(responseJSON.transcript || '').trim())) {
      return res.status(200).json({
        success: true,
        data: {
          action: 'CHAT',
          payload: {},
          actions: [],
          transcript: '',
          language: responseJSON?.language || 'en',
          message: '',
          emptyAudio: true,
          endSession: false
        }
      });
    }

    if (hasAudio && responseJSON?.transcript) {
      trimmedCommand = String(responseJSON.transcript).trim();
    }

    if (!responseJSON || typeof responseJSON !== 'object' || Array.isArray(responseJSON)) {
      responseJSON = parseCommandLocally(trimmedCommand, context || {});
    }

    const rawActions = Array.isArray(responseJSON.actions) && responseJSON.actions.length > 0
      ? responseJSON.actions
      : [{ action: responseJSON.action || 'CHAT', payload: responseJSON.payload || {} }];

    let normalizedActions = rawActions.map(normalizeAiActionItem);

    // If Gemini returned CHAT for something local NLU clearly recognizes as an action, rescue it
    if (normalizedActions.length === 1 && normalizedActions[0].action === 'CHAT' && !responseJSON.endSession) {
      const localCheck = parseCommandLocally(trimmedCommand, context || {});
      if (Array.isArray(localCheck.actions) && localCheck.actions.length > 0) {
        normalizedActions = localCheck.actions.map(normalizeAiActionItem);
      } else if (localCheck.action && localCheck.action !== 'CHAT') {
        normalizedActions = [normalizeAiActionItem({ action: localCheck.action, payload: localCheck.payload })];
      }
    }

    const executedActions = [];
    for (const item of normalizedActions) {
      const result = await executeSingleAction(item.action, item.payload || {}, userId, { tzOffset: parsedTzOffset });
      executedActions.push(result);
    }

    const primary = executedActions[0] || { action: 'CHAT', payload: {} };
    let replyMessage = responseJSON.message || 'Done!';
    if (normalizedActions.some(a => a.action === 'ADD_EXPENSE') && primary.action === 'CHAT') {
      replyMessage = 'Please specify a valid positive amount for that transaction.';
    }
    const detectedLanguage = String(responseJSON.language || '').trim().toLowerCase().split('-')[0]
      || inferLanguageFromText(replyMessage || trimmedCommand);
    const endSession = Boolean(
      responseJSON.endSession ||
      (primary.action === 'CHAT' && isFarewellMessage(trimmedCommand))
    );

    res.status(200).json({
      success: true,
      data: {
        action: primary.action,
        payload: primary.payload,
        actions: executedActions,
        transcript: trimmedCommand,
        language: detectedLanguage || 'en',
        message: replyMessage,
        endSession,
        ttsAudioBase64: null,
        ttsMimeType: null
      }
    });
  } catch (error) {
    console.error('AI Controller Error:', error);
    res.status(500).json({ success: false, message: 'Server Error: ' + error.message });
  }
};

exports.synthesizeVoice = async (req, res) => {
  try {
    const { text, language, voice } = req.body || {};
    const stripped = typeof text === 'string' ? text.replace(/<[^>]*>?/gm, '').trim() : '';
    if (!stripped) {
      return res.status(400).json({ success: false, message: 'No text provided for TTS.' });
    }

    const { buffer, voice: resolvedVoice, contentType } = await synthesizeSpeechBuffer(text, { language, voice });
    res.set({
      'Content-Type': contentType,
      'Content-Length': buffer.length,
      'X-Sage-Voice': resolvedVoice,
      'Cache-Control': 'no-store'
    });
    res.send(buffer);
  } catch (error) {
    console.error('TTS Synthesis Error:', error.message);
    res.status(502).json({ success: false, message: 'Neural TTS unavailable: ' + error.message });
  }
};

exports.listVoices = (req, res) => {
  res.status(200).json({
    success: true,
    data: { voices: CURATED_VOICES }
  });
};

exports._helpers = {
  parseCommandLocally,
  normalizeTab,
  extractJsonObject,
  normalizeAiActionItem
};
