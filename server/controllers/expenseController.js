const Expense = require('../models/Expense');

function pickExpenseFields(body) {
  const safeBody = body && typeof body === 'object' ? body : {};
  const allowed = ['type', 'amount', 'category', 'description', 'date'];
  const fields = {};
  for (const key of allowed) {
    if (safeBody[key] !== undefined) fields[key] = safeBody[key];
  }
  return fields;
}

exports.getExpenses = async (req, res) => {
  try {
    const expenses = await Expense.find({ user: req.user._id }).sort({ date: -1 });
    res.json({ success: true, data: expenses });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.createExpense = async (req, res) => {
  try {
    const fields = pickExpenseFields(req.body);
    const amount = Number(fields.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ success: false, message: 'Amount must be a positive number' });
    }
    if (typeof fields.category === 'string') {
      fields.category = fields.category.trim();
    }
    if (!fields.category) {
      return res.status(400).json({ success: false, message: 'Please add a category' });
    }
    fields.amount = amount;
    fields.user = req.user._id;

    const expense = await Expense.create(fields);
    res.status(201).json({ success: true, data: expense });
  } catch (error) {
    const status = (error.name === 'ValidationError' || error.name === 'CastError') ? 400 : 500;
    res.status(status).json({ success: false, message: error.message });
  }
};

exports.updateExpense = async (req, res) => {
  try {
    let expense = await Expense.findById(req.params.id);
    if (!expense) return res.status(404).json({ success: false, message: 'Expense not found' });
    if (expense.user.toString() !== req.user._id.toString()) {
      return res.status(401).json({ success: false, message: 'Not authorized' });
    }
    const updates = pickExpenseFields(req.body);
    if (updates.amount !== undefined) {
      const amount = Number(updates.amount);
      if (!Number.isFinite(amount) || amount <= 0) {
        return res.status(400).json({ success: false, message: 'Amount must be a positive number' });
      }
      updates.amount = amount;
    }
    if (updates.category !== undefined) {
      updates.category = String(updates.category || '').trim();
      if (!updates.category) {
        return res.status(400).json({ success: false, message: 'Please add a category' });
      }
    }
    expense = await Expense.findByIdAndUpdate(req.params.id, updates, { new: true, runValidators: true });
    res.json({ success: true, data: expense });
  } catch (error) {
    const status = (error.name === 'ValidationError' || error.name === 'CastError') ? 400 : 500;
    res.status(status).json({ success: false, message: error.message });
  }
};

exports.deleteExpense = async (req, res) => {
  try {
    const expense = await Expense.findById(req.params.id);
    if (!expense) return res.status(404).json({ success: false, message: 'Expense not found' });
    if (expense.user.toString() !== req.user._id.toString()) {
      return res.status(401).json({ success: false, message: 'Not authorized' });
    }
    await expense.deleteOne();
    res.json({ success: true, data: {} });
  } catch (error) {
    const status = error.name === 'CastError' ? 400 : 500;
    res.status(status).json({ success: false, message: error.message });
  }
};
