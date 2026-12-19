const Settings = require('../models/Settings');

function pickSettingsFields(body) {
  const allowed = ['darkMode', 'notificationsEnabled', 'pomodoroWorkTime', 'pomodoroBreakTime'];
  const fields = {};
  for (const key of allowed) {
    if (body[key] !== undefined) fields[key] = body[key];
  }
  return fields;
}

exports.getSettings = async (req, res) => {
  try {
    let settings = await Settings.findOne({ user: req.user._id });
    if (!settings) {
      settings = await Settings.create({ user: req.user._id });
    }
    res.json({ success: true, data: settings });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.updateSettings = async (req, res) => {
  try {
    const updates = pickSettingsFields(req.body);
    let settings = await Settings.findOne({ user: req.user._id });
    if (!settings) {
      settings = await Settings.create({ user: req.user._id, ...updates });
    } else {
      settings = await Settings.findOneAndUpdate({ user: req.user._id }, updates, { new: true, runValidators: true });
    }
    res.json({ success: true, data: settings });
  } catch (error) {
    const status = (error.name === 'ValidationError' || error.name === 'CastError') ? 400 : 500;
    res.status(status).json({ success: false, message: error.message });
  }
};
