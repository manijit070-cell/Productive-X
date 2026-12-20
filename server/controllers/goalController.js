const Goal = require('../models/Goal');

function pickGoalFields(body) {
  const safeBody = body && typeof body === 'object' ? body : {};
  const allowed = ['title', 'deadline', 'progress', 'priority', 'completed'];
  const fields = {};
  for (const key of allowed) {
    if (safeBody[key] !== undefined) fields[key] = safeBody[key];
  }
  if (fields.progress !== undefined) {
    const p = Number(fields.progress);
    if (Number.isFinite(p)) {
      if (p >= 100) {
        fields.progress = 100;
        fields.completed = true;
      } else if (p >= 0) {
        fields.progress = p;
        if (safeBody.completed === undefined) fields.completed = false;
      }
    }
  } else if (fields.completed === true) {
    fields.progress = 100;
  }
  return fields;
}

exports.getGoals = async (req, res) => {
  try {
    const goals = await Goal.find({ user: req.user._id }).sort({ deadline: 1 });
    res.json({ success: true, data: goals });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.createGoal = async (req, res) => {
  try {
    const fields = pickGoalFields(req.body);
    fields.user = req.user._id;
    const goal = await Goal.create(fields);
    res.status(201).json({ success: true, data: goal });
  } catch (error) {
    const status = (error.name === 'ValidationError' || error.name === 'CastError') ? 400 : 500;
    res.status(status).json({ success: false, message: error.message });
  }
};

exports.updateGoal = async (req, res) => {
  try {
    let goal = await Goal.findById(req.params.id);
    if (!goal) return res.status(404).json({ success: false, message: 'Goal not found' });
    if (goal.user.toString() !== req.user._id.toString()) {
      return res.status(401).json({ success: false, message: 'Not authorized' });
    }
    const updates = pickGoalFields(req.body);
    goal = await Goal.findByIdAndUpdate(req.params.id, updates, { new: true, runValidators: true });
    res.json({ success: true, data: goal });
  } catch (error) {
    const status = (error.name === 'ValidationError' || error.name === 'CastError') ? 400 : 500;
    res.status(status).json({ success: false, message: error.message });
  }
};

exports.deleteGoal = async (req, res) => {
  try {
    const goal = await Goal.findById(req.params.id);
    if (!goal) return res.status(404).json({ success: false, message: 'Goal not found' });
    if (goal.user.toString() !== req.user._id.toString()) {
      return res.status(401).json({ success: false, message: 'Not authorized' });
    }
    await goal.deleteOne();
    res.json({ success: true, data: {} });
  } catch (error) {
    const status = error.name === 'CastError' ? 400 : 500;
    res.status(status).json({ success: false, message: error.message });
  }
};
