const mongoose = require('mongoose');

const fitnessSchema = mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    required: true,
    ref: 'User',
    unique: true
  },
  profile: {
    weight: { type: Number, min: 10, max: 500 },
    height: { type: Number, min: 40, max: 300 },
    goal: { type: String, enum: ['Lose Weight', 'Build Muscle', 'Get Fit', 'Maintain'] },
    fitnessLevel: { type: String, enum: ['Beginner', 'Intermediate', 'Advanced'] },
    environment: { type: String, enum: ['Home', 'Gym', 'Outdoors'] },
    equipment: { type: String, enum: ['None', 'Basic (Dumbbells/Bands)', 'Full Gym'] }
  },
  plan: {
    workoutPlan: { type: mongoose.Schema.Types.Mixed }, // JSON AI generated
    nutritionPlan: { type: mongoose.Schema.Types.Mixed }, // JSON AI generated
    generatedAt: { type: Date }
  },
  chatHistory: [{
    role: { type: String, enum: ['user', 'assistant'] },
    content: { type: String },
    timestamp: { type: Date, default: Date.now }
  }],
  logs: [{
    date: { type: Date, default: Date.now },
    completedWorkout: { type: Boolean, default: false },
    caloriesConsumed: { type: Number, min: 0, max: 20000 },
    proteinConsumed: { type: Number, min: 0, max: 2000 },
    carbsConsumed: { type: Number, min: 0, max: 3000 },
    fatConsumed: { type: Number, min: 0, max: 1000 },
    notes: { type: String, maxlength: 1000 }
  }]
}, {
  timestamps: true
});

module.exports = mongoose.model('Fitness', fitnessSchema);
