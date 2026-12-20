const Task = require('../models/Task');
const Expense = require('../models/Expense');
const Goal = require('../models/Goal');
const Habit = require('../models/Habit');

exports.getDashboardSummary = async (req, res) => {
  try {
    const userId = req.user._id;
    const rawOffset = Number(req.query?.tzOffset);
    const tzOffsetMs = Number.isFinite(rawOffset) ? rawOffset * 60 * 1000 : 0;

    // Shift into caller's local timezone when tzOffset is provided (getTimezoneOffset convention)
    const nowShifted = new Date(Date.now() - tzOffsetMs);
    const startShifted = new Date(Date.UTC(nowShifted.getUTCFullYear(), nowShifted.getUTCMonth(), nowShifted.getUTCDate()));
    const today = new Date(startShifted.getTime() + tzOffsetMs);
    const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);

    // Tasks summary
    const todayTasks = await Task.find({ user: userId, dueDate: { $gte: today, $lt: tomorrow } });
    const pendingTasks = await Task.countDocuments({ user: userId, status: { $ne: 'Completed' } });
    
    // Expenses summary
    const expenses = await Expense.find({ user: userId });
    let totalIncome = 0;
    let totalExpense = 0;
    expenses.forEach(exp => {
      if (exp.type === 'Income') totalIncome += exp.amount;
      else totalExpense += exp.amount;
    });

    // Goals progress (fetch all active goals so KPI count and avg progress stay exact)
    const activeGoals = await Goal.find({ user: userId, completed: false }).sort({ deadline: 1 });

    // Habits streak
    const habits = await Habit.find({ user: userId });

    res.json({
      success: true,
      data: {
        todayTasks,
        pendingTasks,
        finance: {
          totalIncome,
          totalExpense,
          balance: totalIncome - totalExpense
        },
        activeGoals,
        habits
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
