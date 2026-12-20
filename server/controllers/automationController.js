const Automation = require('../models/Automation');
const Task = require('../models/Task');
const Note = require('../models/Note');
const Expense = require('../models/Expense');
const Notification = require('../models/Notification');

function pickAutomationFields(body) {
  const safeBody = body && typeof body === 'object' ? body : {};
  const allowed = ['name', 'enabled', 'triggerType', 'triggerConfig', 'actionType', 'actionPayload'];
  const fields = {};
  for (const key of allowed) {
    if (safeBody[key] !== undefined) fields[key] = safeBody[key];
  }
  return fields;
}

function getTimeInZone(date, tzOffsetMinutes) {
  const d = new Date(date);
  if (typeof tzOffsetMinutes === 'number' && Number.isFinite(tzOffsetMinutes)) {
    const shifted = new Date(d.getTime() - tzOffsetMinutes * 60 * 1000);
    return {
      year: shifted.getUTCFullYear(),
      month: shifted.getUTCMonth(),
      day: shifted.getUTCDate(),
      hours: shifted.getUTCHours(),
      minutes: shifted.getUTCMinutes()
    };
  }
  return {
    year: d.getFullYear(),
    month: d.getMonth(),
    day: d.getDate(),
    hours: d.getHours(),
    minutes: d.getMinutes()
  };
}

async function executeAutomationAction(automation, userId, context = {}) {
  const payload = automation.actionPayload || {};
  const label = context.label || automation.name;

  if (automation.actionType === 'ADD_TASK') {
    const title = (String(payload.title || '').trim() || `Follow up: ${label}`).slice(0, 100);
    const task = await Task.create({
      user: userId,
      title,
      priority: ['Low', 'Medium', 'High'].includes(payload.priority) ? payload.priority : 'Medium',
      status: 'To Do',
      dueDate: new Date()
    });
    return { type: 'ADD_TASK', targetTab: 'tasks', message: `Automation "${automation.name}" created task: ${task.title}`, item: task };
  }

  if (automation.actionType === 'ADD_NOTE') {
    const title = (String(payload.title || '').trim() || String(automation.name || 'Automation Note').trim()).slice(0, 100);
    const content = String(payload.content || '').trim() || `Triggered by ${automation.triggerType} at ${new Date().toLocaleString()}`;
    const note = await Note.create({
      user: userId,
      title,
      content,
      category: 'Automation'
    });
    return { type: 'ADD_NOTE', targetTab: 'notes', message: `Automation "${automation.name}" saved note: ${note.title}`, item: note };
  }

  if (automation.actionType === 'ADD_EXPENSE') {
    const amount = Number(payload.amount);
    if (Number.isFinite(amount) && amount > 0) {
      const category = String(payload.category || '').trim() || 'Automated';
      const expense = await Expense.create({
        user: userId,
        amount,
        category,
        type: payload.type === 'Income' ? 'Income' : 'Expense',
        description: `Automation: ${automation.name}`
      });
      return { type: 'ADD_EXPENSE', targetTab: 'expenses', message: `Automation "${automation.name}" logged ₹${amount}`, item: expense };
    }
    return { type: 'NOTIFY', message: `Automation "${automation.name}" skipped (invalid amount)` };
  }

  if (automation.actionType === 'START_POMODORO') {
    const parsedMins = Number(payload.minutes);
    const minutes = Math.max(1, Math.min(180, Number.isFinite(parsedMins) ? parsedMins : 25));
    return { type: 'START_POMODORO', minutes, message: `Automation "${automation.name}" starting ${minutes}m focus session` };
  }

  // NOTIFY
  const msg = String(payload.message || '').trim() || `Automation "${automation.name}" executed`;
  await Notification.create({
    user: userId,
    message: msg,
    type: 'System'
  });
  return { type: 'NOTIFY', message: msg };
}

function matchesTrigger(automation, eventType, eventData = {}, now = new Date()) {
  if (!automation.enabled) return false;
  if (automation.triggerType !== eventType) return false;

  const config = automation.triggerConfig || {};
  const tzOffset = typeof eventData?.tzOffset === 'number' && Number.isFinite(eventData.tzOffset)
    ? eventData.tzOffset
    : null;

  if (eventType === 'schedule') {
    // Run at most once per calendar day after configured HH:MM
    const [hh = '09', mm = '00'] = String(config.time || '09:00').split(':');
    const parsedH = Math.max(0, Math.min(23, parseInt(hh, 10) || 0));
    const parsedM = Math.max(0, Math.min(59, parseInt(mm, 10) || 0));
    const targetMinutes = parsedH * 60 + parsedM;
    const nowLocal = getTimeInZone(now, tzOffset);
    const nowMinutes = nowLocal.hours * 60 + nowLocal.minutes;
    if (nowMinutes < targetMinutes) return false;

    if (automation.lastRunAt) {
      const lastLocal = getTimeInZone(automation.lastRunAt, tzOffset);
      if (
        lastLocal.year === nowLocal.year &&
        lastLocal.month === nowLocal.month &&
        lastLocal.day === nowLocal.day
      ) {
        return false;
      }
    }
    return true;
  }

  if (eventType === 'app_opened') {
    // Once per calendar day on app open
    if (automation.lastRunAt) {
      const nowLocal = getTimeInZone(now, tzOffset);
      const lastLocal = getTimeInZone(automation.lastRunAt, tzOffset);
      if (
        lastLocal.year === nowLocal.year &&
        lastLocal.month === nowLocal.month &&
        lastLocal.day === nowLocal.day
      ) {
        return false;
      }
    }
    return true;
  }

  if (eventType === 'expense_added') {
    const minAmount = Number(config.minAmount) || 0;
    const amount = Number(eventData.amount) || 0;
    if (amount < minAmount) return false;
  }

  if (config.keyword && String(config.keyword).trim()) {
    const kw = String(config.keyword).trim().toLowerCase();
    const haystack = `${eventData.title || ''} ${eventData.name || ''} ${eventData.category || ''}`.toLowerCase();
    if (!haystack.includes(kw)) return false;
  }

  return true;
}

exports.getAutomations = async (req, res) => {
  try {
    const automations = await Automation.find({ user: req.user._id }).sort({ createdAt: -1 });
    res.json({ success: true, data: automations });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.createAutomation = async (req, res) => {
  try {
    const fields = pickAutomationFields(req.body);
    fields.user = req.user._id;
    const automation = await Automation.create(fields);
    res.status(201).json({ success: true, data: automation });
  } catch (error) {
    const status = (error.name === 'ValidationError' || error.name === 'CastError') ? 400 : 500;
    res.status(status).json({ success: false, message: error.message });
  }
};

exports.updateAutomation = async (req, res) => {
  try {
    let automation = await Automation.findById(req.params.id);
    if (!automation) return res.status(404).json({ success: false, message: 'Automation not found' });
    if (automation.user.toString() !== req.user._id.toString()) {
      return res.status(401).json({ success: false, message: 'Not authorized' });
    }
    const updates = pickAutomationFields(req.body);
    if (updates.triggerConfig && typeof updates.triggerConfig === 'object') {
      updates.triggerConfig = {
        ...(automation.triggerConfig?.toObject ? automation.triggerConfig.toObject() : automation.triggerConfig || {}),
        ...updates.triggerConfig
      };
    }
    if (updates.actionPayload && typeof updates.actionPayload === 'object') {
      updates.actionPayload = {
        ...(automation.actionPayload?.toObject ? automation.actionPayload.toObject() : automation.actionPayload || {}),
        ...updates.actionPayload
      };
    }
    automation = await Automation.findByIdAndUpdate(req.params.id, updates, { new: true, runValidators: true });
    res.json({ success: true, data: automation });
  } catch (error) {
    const status = (error.name === 'ValidationError' || error.name === 'CastError') ? 400 : 500;
    res.status(status).json({ success: false, message: error.message });
  }
};

exports.deleteAutomation = async (req, res) => {
  try {
    const automation = await Automation.findById(req.params.id);
    if (!automation) return res.status(404).json({ success: false, message: 'Automation not found' });
    if (automation.user.toString() !== req.user._id.toString()) {
      return res.status(401).json({ success: false, message: 'Not authorized' });
    }
    await automation.deleteOne();
    res.json({ success: true, data: {} });
  } catch (error) {
    const status = error.name === 'CastError' ? 400 : 500;
    res.status(status).json({ success: false, message: error.message });
  }
};

exports.runAutomationNow = async (req, res) => {
  try {
    const automation = await Automation.findById(req.params.id);
    if (!automation) return res.status(404).json({ success: false, message: 'Automation not found' });
    if (automation.user.toString() !== req.user._id.toString()) {
      return res.status(401).json({ success: false, message: 'Not authorized' });
    }

    const result = await executeAutomationAction(automation, req.user._id);
    automation.lastRunAt = new Date();
    automation.runCount = (automation.runCount || 0) + 1;
    await automation.save();

    res.json({ success: true, data: { automation, result } });
  } catch (error) {
    const status = error.name === 'CastError' ? 400 : 500;
    res.status(status).json({ success: false, message: error.message });
  }
};

exports.triggerAutomations = async (req, res) => {
  try {
    const { eventType, eventData, tzOffset } = req.body || {};
    if (!eventType || typeof eventType !== 'string') {
      return res.status(400).json({ success: false, message: 'eventType must be a valid string' });
    }

    const mergedEventData = {
      ...(eventData && typeof eventData === 'object' ? eventData : {}),
      ...(Number.isFinite(Number(tzOffset)) ? { tzOffset: Number(tzOffset) } : {})
    };

    const candidates = await Automation.find({
      user: req.user._id,
      enabled: true,
      triggerType: eventType
    });

    const executed = [];
    const now = new Date();

    for (const automation of candidates) {
      if (!matchesTrigger(automation, eventType, mergedEventData, now)) continue;

      // Atomically claim once-per-day schedule/app_opened executions to prevent concurrent duplicate triggers
      const claimFilter = { _id: automation._id };
      if (eventType === 'schedule' || eventType === 'app_opened') {
        claimFilter.lastRunAt = automation.lastRunAt || null;
      }
      const claimed = await Automation.findOneAndUpdate(
        claimFilter,
        { $set: { lastRunAt: now }, $inc: { runCount: 1 } },
        { new: true }
      );
      if (!claimed) continue;

      try {
        const result = await executeAutomationAction(claimed, req.user._id, {
          label: mergedEventData?.title || mergedEventData?.name || mergedEventData?.category || claimed.name
        });
        executed.push({ automationId: claimed._id, name: claimed.name, result });
      } catch (execErr) {
        console.error(`Automation execution error (${claimed._id}):`, execErr.message);
      }
    }

    res.json({ success: true, data: executed });
  } catch (error) {
    const status = (error.name === 'ValidationError' || error.name === 'CastError') ? 400 : 500;
    res.status(status).json({ success: false, message: error.message });
  }
};

exports._helpers = {
  matchesTrigger,
  executeAutomationAction
};
