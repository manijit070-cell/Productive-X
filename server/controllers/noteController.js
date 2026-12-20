const Note = require('../models/Note');

function pickNoteFields(body) {
  const safeBody = body && typeof body === 'object' ? body : {};
  const allowed = ['title', 'content', 'isPinned', 'colorLabel', 'category'];
  const fields = {};
  for (const key of allowed) {
    if (safeBody[key] !== undefined) fields[key] = safeBody[key];
  }
  return fields;
}

exports.getNotes = async (req, res) => {
  try {
    const notes = await Note.find({ user: req.user._id }).sort({ isPinned: -1, updatedAt: -1 });
    res.json({ success: true, data: notes });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.createNote = async (req, res) => {
  try {
    const fields = pickNoteFields(req.body);
    fields.user = req.user._id;
    const note = await Note.create(fields);
    res.status(201).json({ success: true, data: note });
  } catch (error) {
    const status = (error.name === 'ValidationError' || error.name === 'CastError') ? 400 : 500;
    res.status(status).json({ success: false, message: error.message });
  }
};

exports.updateNote = async (req, res) => {
  try {
    let note = await Note.findById(req.params.id);
    if (!note) return res.status(404).json({ success: false, message: 'Note not found' });
    if (note.user.toString() !== req.user._id.toString()) {
      return res.status(401).json({ success: false, message: 'Not authorized' });
    }
    const updates = pickNoteFields(req.body);
    updates.updatedAt = Date.now();
    note = await Note.findByIdAndUpdate(req.params.id, updates, { new: true, runValidators: true });
    res.json({ success: true, data: note });
  } catch (error) {
    const status = (error.name === 'ValidationError' || error.name === 'CastError') ? 400 : 500;
    res.status(status).json({ success: false, message: error.message });
  }
};

exports.deleteNote = async (req, res) => {
  try {
    const note = await Note.findById(req.params.id);
    if (!note) return res.status(404).json({ success: false, message: 'Note not found' });
    if (note.user.toString() !== req.user._id.toString()) {
      return res.status(401).json({ success: false, message: 'Not authorized' });
    }
    await note.deleteOne();
    res.json({ success: true, data: {} });
  } catch (error) {
    const status = error.name === 'CastError' ? 400 : 500;
    res.status(status).json({ success: false, message: error.message });
  }
};
