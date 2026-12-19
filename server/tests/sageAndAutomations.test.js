const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { _helpers: aiHelpers } = require('../controllers/aiController');
const { _helpers: autoHelpers } = require('../controllers/automationController');
const { resolveEdgeVoice, inferLanguageFromText } = require('../utils/tts');

test('detectWakeWord detects Sage variants accurately without substring false positives', async () => {
  const wakewordSource = fs.readFileSync(path.resolve(__dirname, '../../client/js/wakeword.js'), 'utf8');
  const { detectWakeWord, isCancelCommand, isFarewellCommand } = await import(
    `data:text/javascript;base64,${Buffer.from(wakewordSource, 'utf8').toString('base64')}`
  );

  // Positive wake-word matches
  let res = detectWakeWord('Hey Sage, add a task to buy milk');
  assert.equal(res.matched, true);
  assert.equal(res.wakeWord, 'sage');
  assert.equal(res.command, 'add a task to buy milk');

  res = detectWakeWord('sage');
  assert.equal(res.matched, true);
  assert.equal(res.command, '');

  res = detectWakeWord('OK say start a 25 minute timer');
  assert.equal(res.matched, true);
  assert.equal(res.wakeWord, 'say');
  assert.equal(res.command, 'start a 25 minute timer');

  res = detectWakeWord('Saige open expenses');
  assert.equal(res.matched, true);
  assert.equal(res.command, 'open expenses');

  // Negative checks: common words containing "say" or "sage" substrings must NOT trigger
  for (const phrase of [
    'today was a good day',
    'yesterday I finished work',
    'send a message to the team',
    'always stay focused',
    'okay let us continue'
  ]) {
    const neg = detectWakeWord(phrase);
    assert.equal(neg.matched, false, `Expected no wake match for: "${phrase}"`);
  }

  // Cancel / sleep voice commands
  assert.equal(isCancelCommand('stop listening'), true);
  assert.equal(isCancelCommand('Never mind.'), true);
  assert.equal(isCancelCommand('add task buy coffee'), false);

  // Farewell / dismissal commands
  for (const byePhrase of ['bye', 'Goodbye Sage', 'ok thanks, bye!', 'see you later', 'you can go now', "that's all thanks"]) {
    assert.equal(isFarewellCommand(byePhrase), true, `Expected farewell match for: "${byePhrase}"`);
  }
  assert.equal(isFarewellCommand('add a task to buy goodbye card'), false);
  assert.equal(isFarewellCommand('open expenses'), false);
});

test('aiController local NLU handles single, compound, summary, and automation commands', () => {
  const ctx = {
    pendingTasksCount: 3,
    balance: 4500,
    habits: ['Read (streak 4)'],
    goals: ['Finish thesis (50%)'],
    automations: [{ name: 'Morning Plan', enabled: true }]
  };

  // Compound command
  const compound = aiHelpers.parseCommandLocally('add high priority task Prepare slides and then start a 15 minute focus timer', ctx);
  assert.equal(compound.actions.length, 2);
  assert.equal(compound.actions[0].action, 'ADD_TASK');
  assert.equal(compound.actions[0].payload.title, 'Prepare slides');
  assert.equal(compound.actions[0].payload.priority, 'High');
  assert.equal(compound.actions[1].action, 'START_POMODORO');
  assert.equal(compound.actions[1].payload.minutes, 15);

  // Expense logging
  const exp = aiHelpers.parseCommandLocally('spent 250 on coffee', ctx);
  assert.equal(exp.action, 'ADD_EXPENSE');
  assert.equal(exp.payload.amount, 250);
  assert.equal(exp.payload.type, 'Expense');
  assert.equal(exp.payload.category, 'coffee');

  // Note creation
  const note = aiHelpers.parseCommandLocally('create a note Meeting: review Q4 targets', ctx);
  assert.equal(note.action, 'ADD_NOTE');
  assert.equal(note.payload.title, 'Meeting');
  assert.equal(note.payload.content, 'review Q4 targets');

  // Automation creation
  const auto = aiHelpers.parseCommandLocally('create an automation every day at 8:30 am to add task Plan my day', ctx);
  assert.equal(auto.action, 'CREATE_AUTOMATION');
  assert.equal(auto.payload.triggerType, 'schedule');
  assert.equal(auto.payload.triggerConfig.time, '08:30');
  assert.equal(auto.payload.actionType, 'ADD_TASK');
  assert.equal(auto.payload.actionPayload.title, 'Plan my day');

  // Daily briefing
  const brief = aiHelpers.parseCommandLocally('give me my daily briefing', ctx);
  assert.equal(brief.action, 'CHAT');
  assert.match(brief.message, /3 pending tasks/);
  assert.match(brief.message, /4,500/);

  // Natural navigation variations & prefixes
  for (const navCmd of ['navigate to tasks', 'Sage navigate to tasks', 'go to my tasks', 'take me to tasks', 'open the tasks tab']) {
    const navRes = aiHelpers.parseCommandLocally(navCmd, ctx);
    assert.equal(navRes.action, 'NAVIGATE', `Failed NAVIGATE for: ${navCmd}`);
    assert.equal(navRes.payload.tab, 'tasks');
  }

  // Habit variations including typos & prepositions
  const habitTypo = aiHelpers.parseCommandLocally('add a habbit of going gym', ctx);
  assert.equal(habitTypo.action, 'ADD_HABIT');
  assert.equal(habitTypo.payload.name, 'going gym');

  const habitPrep = aiHelpers.parseCommandLocally('add a habit of going to the gym', ctx);
  assert.equal(habitPrep.action, 'ADD_HABIT');
  assert.equal(habitPrep.payload.name, 'going to the gym');

  // Automation trigger word order: "complete a task" -> task_completed
  const autoTaskDone = aiHelpers.parseCommandLocally('create an automation when I complete a task add a note Celebrate', ctx);
  assert.equal(autoTaskDone.action, 'CREATE_AUTOMATION');
  assert.equal(autoTaskDone.payload.triggerType, 'task_completed');
  assert.equal(autoTaskDone.payload.actionType, 'ADD_NOTE');
  assert.equal(autoTaskDone.payload.actionPayload.title, 'Celebrate');

  // Farewell intent sets endSession=true
  const farewell = aiHelpers.parseCommandLocally('ok thanks bye', ctx);
  assert.equal(farewell.action, 'CHAT');
  assert.equal(farewell.endSession, true);

  // JSON normalization (<think> stripping and flat payload keys)
  const parsedThink = aiHelpers.extractJsonObject('<think>reasoning</think>\n```json\n{"action":"NAVIGATE","tab":"tasks","message":"Opening"}\n```');
  assert.equal(parsedThink.action, 'NAVIGATE');
  const norm = aiHelpers.normalizeAiActionItem(parsedThink);
  assert.equal(norm.action, 'NAVIGATE');
  assert.equal(norm.payload.tab, 'tasks');
});

test('automationController matchesTrigger enforces schedule, daily deduplication, minAmount, and keywords', () => {
  const morningNow = new Date(2026, 11, 19, 9, 30, 0);
  const earlyNow = new Date(2026, 11, 19, 8, 15, 0);

  const scheduleAuto = {
    enabled: true,
    triggerType: 'schedule',
    triggerConfig: { time: '09:00' },
    lastRunAt: null
  };

  assert.equal(autoHelpers.matchesTrigger(scheduleAuto, 'schedule', {}, earlyNow), false);
  assert.equal(autoHelpers.matchesTrigger(scheduleAuto, 'schedule', {}, morningNow), true);

  // Already ran today -> do not repeat same calendar day
  scheduleAuto.lastRunAt = new Date(2026, 11, 19, 9, 1, 0);
  assert.equal(autoHelpers.matchesTrigger(scheduleAuto, 'schedule', {}, morningNow), false);

  // Ran yesterday -> run again today
  scheduleAuto.lastRunAt = new Date(2026, 11, 18, 9, 1, 0);
  assert.equal(autoHelpers.matchesTrigger(scheduleAuto, 'schedule', {}, morningNow), true);

  // Expense threshold filter
  const expenseAuto = {
    enabled: true,
    triggerType: 'expense_added',
    triggerConfig: { minAmount: 1000 }
  };
  assert.equal(autoHelpers.matchesTrigger(expenseAuto, 'expense_added', { amount: 400 }), false);
  assert.equal(autoHelpers.matchesTrigger(expenseAuto, 'expense_added', { amount: 1500 }), true);

  // Keyword filter
  const taskAuto = {
    enabled: true,
    triggerType: 'task_completed',
    triggerConfig: { keyword: 'deploy' }
  };
  assert.equal(autoHelpers.matchesTrigger(taskAuto, 'task_completed', { title: 'Buy groceries' }), false);
  assert.equal(autoHelpers.matchesTrigger(taskAuto, 'task_completed', { title: 'Deploy production build' }), true);
});

test('tts resolveEdgeVoice and inferLanguageFromText select natural voices per language and gender', () => {
  assert.equal(inferLanguageFromText('नमस्ते सेज'), 'hi');
  assert.equal(inferLanguageFromText('مرحبا'), 'ar');
  assert.equal(inferLanguageFromText('Hello Sage'), 'en');

  assert.equal(resolveEdgeVoice('en', 'en-US-EmmaMultilingualNeural'), 'en-US-EmmaMultilingualNeural');
  assert.equal(resolveEdgeVoice('hi', 'en-US-EmmaMultilingualNeural'), 'hi-IN-SwaraNeural');
  assert.equal(resolveEdgeVoice('hi', 'en-US-AndrewMultilingualNeural'), 'hi-IN-MadhurNeural');
  assert.equal(resolveEdgeVoice('es', 'en-US-EmmaMultilingualNeural'), 'es-ES-ElviraNeural');
  assert.equal(resolveEdgeVoice('fr', 'en-US-AndrewMultilingualNeural'), 'fr-FR-YvesNeural');
  assert.equal(resolveEdgeVoice('pa', 'en-US-EmmaMultilingualNeural'), 'en-US-EmmaMultilingualNeural');
});
