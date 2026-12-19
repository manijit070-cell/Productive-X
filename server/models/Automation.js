const mongoose = require('mongoose');

const AutomationSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  name: {
    type: String,
    required: [true, 'Please provide an automation name'],
    trim: true,
    maxlength: [100, 'Name cannot exceed 100 characters']
  },
  enabled: {
    type: Boolean,
    default: true
  },
  triggerType: {
    type: String,
    enum: ['schedule', 'task_completed', 'habit_checked_in', 'goal_reached', 'expense_added', 'pomodoro_completed', 'app_opened'],
    required: true
  },
  triggerConfig: {
    time: { type: String, default: '09:00' }, // HH:MM for schedule
    minAmount: { type: Number, default: 0 },  // For expense_added
    keyword: { type: String, default: '' }    // Optional keyword filter
  },
  actionType: {
    type: String,
    enum: ['ADD_TASK', 'ADD_NOTE', 'ADD_EXPENSE', 'START_POMODORO', 'NOTIFY'],
    required: true
  },
  actionPayload: {
    title: { type: String, trim: true },
    priority: { type: String, enum: ['Low', 'Medium', 'High'], default: 'Medium' },
    content: { type: String },
    category: { type: String, trim: true },
    amount: { type: Number },
    type: { type: String, enum: ['Expense', 'Income'], default: 'Expense' },
    minutes: { type: Number, default: 25 },
    message: { type: String }
  },
  lastRunAt: {
    type: Date,
    default: null
  },
  runCount: {
    type: Number,
    default: 0
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

module.exports = mongoose.model('Automation', AutomationSchema);
