const Automation = require('../models/Automation');
const Task = require('../models/Task');
const Note = require('../models/Note');
const Expense = require('../models/Expense');
const Notification = require('../models/Notification');

function pickAutomationFields(body) {
  const allowed = ['name', 'enabled', 'triggerType', 'triggerConfig', 'actionType', 'actionPayload'];
  const fields = {};
  for (const key of allowed) {
    if (body[key] !== undefined) fields[key] = body[key];
  }
  return fields;
}

async function executeAutomationAction(automation, userId, context = {}) {
  const payload = automation.actionPayload || {};
  const label = context.label || automation.name;

  if (automation.actionType === 'ADD_TASK') {
    const title = String(payload.title || `Follow up: ${label}`).trim().slice(0, 100);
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
    const title = String(payload.title || automation.name).trim().slice(0, 100);
    const content = String(payload.content || `Triggered by ${automation.triggerType} at ${new Date().toLocaleString()}`);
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
    if (!isNaN(amount) && amount > 0) {
      const expense = await Expense.create({
        user: userId,
        amount,
        category: String(payload.category || 'Automated').trim(),
        type: payload.type === 'Income' ? 'Income' : 'Expense',
        description: `Automation: ${automation.name}`
      });
      return { type: 'ADD_EXPENSE', targetTab: 'expenses', message: `Automation "${automation.name}" logged ₹${amount}`, item: expense };
    }
    return { type: 'NOTIFY', message: `Automation "${automation.name}" skipped (invalid amount)` };
  }

  if (automation.actionType === 'START_POMODORO') {
    const minutes = Math.max(1, Math.min(180, Number(payload.minutes) || 25));
    return { type: 'START_POMODORO', minutes, message: `Automation "${automation.name}" starting ${minutes}m focus session` };
  }

  // NOTIFY
  const msg = String(payload.message || `Automation "${automation.name}" executed`).trim();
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

  if (eventType === 'schedule') {
    // Run at most once per calendar day after configured HH:MM
    const [hh = '09', mm = '00'] = String(config.time || '09:00').split(':');
    const targetMinutes = (parseInt(hh, 10) || 0) * 60 + (parseInt(mm, 10) || 0);
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    if (nowMinutes < targetMinutes) return false;

    if (automation.lastRunAt) {
      const last = new Date(automation.lastRunAt);
      if (
        last.getFullYear() === now.getFullYear() &&
        last.getMonth() === now.getMonth() &&
        last.getDate() === now.getDate()
      ) {
        return false;
      }
    }
    return true;
  }

  if (eventType === 'app_opened') {
    // Once per calendar day on app open
    if (automation.lastRunAt) {
      const last = new Date(automation.lastRunAt);
      if (
        last.getFullYear() === now.getFullYear() &&
        last.getMonth() === now.getMonth() &&
        last.getDate() === now.getDate()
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
    const { eventType, eventData } = req.body;
    if (!eventType) {
      return res.status(400).json({ success: false, message: 'eventType is required' });
    }

    const candidates = await Automation.find({
      user: req.user._id,
      enabled: true,
      triggerType: eventType
    });

    const executed = [];
    const now = new Date();

    for (const automation of candidates) {
      if (matchesTrigger(automation, eventType, eventData, now)) {
        const result = await executeAutomationAction(automation, req.user._id, {
          label: eventData?.title || eventData?.name || eventData?.category || automation.name
        });
        automation.lastRunAt = now;
        automation.runCount = (automation.runCount || 0) + 1;
        await automation.save();
        executed.push({ automationId: automation._id, name: automation.name, result });
      }
    }

    res.json({ success: true, data: executed });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports._helpers = {
  matchesTrigger,
  executeAutomationAction
};
