const Settings = require('../models/Settings');

function pickSettingsFields(body) {
  const safeBody = body && typeof body === 'object' ? body : {};
  const allowed = ['darkMode', 'notificationsEnabled', 'pomodoroWorkTime', 'pomodoroBreakTime'];
  const fields = {};
  for (const key of allowed) {
    if (safeBody[key] !== undefined) fields[key] = safeBody[key];
  }
  return fields;
}

exports.getSettings = async (req, res) => {
  try {
    const settings = await Settings.findOneAndUpdate(
      { user: req.user._id },
      { $setOnInsert: { user: req.user._id } },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    res.json({ success: true, data: settings });
  } catch (error) {
    if (error.code === 11000) {
      const existing = await Settings.findOne({ user: req.user._id });
      if (existing) return res.json({ success: true, data: existing });
    }
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.updateSettings = async (req, res) => {
  try {
    const updates = pickSettingsFields(req.body);
    const settings = await Settings.findOneAndUpdate(
      { user: req.user._id },
      { $set: updates, $setOnInsert: { user: req.user._id } },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    );
    res.json({ success: true, data: settings });
  } catch (error) {
    const status = (error.name === 'ValidationError' || error.name === 'CastError') ? 400 : 500;
    res.status(status).json({ success: false, message: error.message });
  }
};
