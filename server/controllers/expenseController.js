const Expense = require('../models/Expense');

function pickExpenseFields(body) {
  const allowed = ['type', 'amount', 'category', 'description', 'date'];
  const fields = {};
  for (const key of allowed) {
    if (body[key] !== undefined) fields[key] = body[key];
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
    if (isNaN(amount) || amount <= 0) {
      return res.status(400).json({ success: false, message: 'Amount must be a positive number' });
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
      if (isNaN(amount) || amount <= 0) {
        return res.status(400).json({ success: false, message: 'Amount must be a positive number' });
      }
      updates.amount = amount;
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
