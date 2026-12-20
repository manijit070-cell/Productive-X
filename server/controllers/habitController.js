const Habit = require('../models/Habit');

function pickHabitFields(body) {
  const safeBody = body && typeof body === 'object' ? body : {};
  const allowed = ['name', 'streak', 'tracking'];
  const fields = {};
  for (const key of allowed) {
    if (safeBody[key] !== undefined) fields[key] = safeBody[key];
  }
  if (fields.streak !== undefined) {
    const parsedStreak = Number(fields.streak);
    fields.streak = Number.isFinite(parsedStreak) ? Math.max(0, Math.floor(parsedStreak)) : 0;
  }
  return fields;
}

exports.getHabits = async (req, res) => {
  try {
    const habits = await Habit.find({ user: req.user._id }).sort({ createdAt: -1 });
    res.json({ success: true, data: habits });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.createHabit = async (req, res) => {
  try {
    const fields = pickHabitFields(req.body);
    fields.user = req.user._id;
    const habit = await Habit.create(fields);
    res.status(201).json({ success: true, data: habit });
  } catch (error) {
    const status = (error.name === 'ValidationError' || error.name === 'CastError') ? 400 : 500;
    res.status(status).json({ success: false, message: error.message });
  }
};

exports.updateHabit = async (req, res) => {
  try {
    let habit = await Habit.findById(req.params.id);
    if (!habit) return res.status(404).json({ success: false, message: 'Habit not found' });
    if (habit.user.toString() !== req.user._id.toString()) {
      return res.status(401).json({ success: false, message: 'Not authorized' });
    }
    const updates = pickHabitFields(req.body);
    habit = await Habit.findByIdAndUpdate(req.params.id, updates, { new: true, runValidators: true });
    res.json({ success: true, data: habit });
  } catch (error) {
    const status = (error.name === 'ValidationError' || error.name === 'CastError') ? 400 : 500;
    res.status(status).json({ success: false, message: error.message });
  }
};

exports.deleteHabit = async (req, res) => {
  try {
    const habit = await Habit.findById(req.params.id);
    if (!habit) return res.status(404).json({ success: false, message: 'Habit not found' });
    if (habit.user.toString() !== req.user._id.toString()) {
      return res.status(401).json({ success: false, message: 'Not authorized' });
    }
    await habit.deleteOne();
    res.json({ success: true, data: {} });
  } catch (error) {
    const status = error.name === 'CastError' ? 400 : 500;
    res.status(status).json({ success: false, message: error.message });
  }
};
