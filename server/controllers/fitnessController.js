const Fitness = require('../models/Fitness');
const { GEMINI_MODELS, getGeminiClient, parseGeminiJson } = require('../utils/gemini');

function getCalendarDayKey(date, tzOffsetMinutes) {
  const d = new Date(date);
  if (typeof tzOffsetMinutes === 'number' && Number.isFinite(tzOffsetMinutes)) {
    const shifted = new Date(d.getTime() - tzOffsetMinutes * 60 * 1000);
    return `${shifted.getUTCFullYear()}-${shifted.getUTCMonth()}-${shifted.getUTCDate()}`;
  }
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

async function generateWithFallbackModels(ai, paramsBuilder, timeoutMs = 6500) {
  for (const modelName of GEMINI_MODELS.slice(0, 2)) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        ...paramsBuilder(),
        config: {
          ...paramsBuilder().config,
          abortSignal: ac.signal
        }
      });
      clearTimeout(timer);
      return parseGeminiJson(response.text);
    } catch (err) {
      clearTimeout(timer);
      console.error(`Fitness Gemini Error (${modelName}):`, err.message);
    }
  }
  return null;
}

// @desc    Get fitness profile and plan
// @route   GET /api/fitness/profile
// @access  Private
const getFitnessData = async (req, res) => {
  try {
    const fitnessData = await Fitness.findOneAndUpdate(
      { user: req.user._id },
      { $setOnInsert: { user: req.user._id, profile: {}, logs: [] } },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    res.status(200).json({ success: true, data: fitnessData });
  } catch (error) {
    if (error.code === 11000) {
      const existing = await Fitness.findOne({ user: req.user._id });
      if (existing) return res.status(200).json({ success: true, data: existing });
    }
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Update fitness profile
// @route   POST /api/fitness/profile
// @access  Private
const updateProfile = async (req, res) => {
  try {
    const body = req.body || {};
    const profileFields = ['weight', 'height', 'goal', 'fitnessLevel', 'environment', 'equipment'];

    let fitnessData = await Fitness.findOne({ user: req.user._id });
    if (!fitnessData) {
      fitnessData = new Fitness({ user: req.user._id, profile: {}, logs: [] });
    }

    const nextProfile = { ...(fitnessData.profile?.toObject ? fitnessData.profile.toObject() : fitnessData.profile || {}) };
    for (const key of profileFields) {
      if (body[key] !== undefined) {
        if (key === 'weight' || key === 'height') {
          const num = Number(body[key]);
          if (!Number.isFinite(num)) {
            return res.status(400).json({ success: false, message: `${key} must be a valid number` });
          }
          nextProfile[key] = num;
        } else {
          nextProfile[key] = body[key];
        }
      }
    }

    fitnessData.profile = nextProfile;
    await fitnessData.save();

    res.status(200).json({ success: true, data: fitnessData });
  } catch (error) {
    const status = (error.name === 'ValidationError' || error.name === 'CastError') ? 400 : 500;
    res.status(status).json({ success: false, message: error.message });
  }
};

// @desc    Generate AI fitness plan
// @route   POST /api/fitness/generate
// @access  Private
const generatePlan = async (req, res) => {
  try {
    const fitnessData = await Fitness.findOne({ user: req.user._id });
    if (!fitnessData || !fitnessData.profile.goal) {
      return res.status(400).json({ success: false, message: 'Please complete your profile first' });
    }

    const ai = getGeminiClient();
    
    let aiResponseJSON;
    
    if (ai) {
      try {
        // Use Real AI
        const prompt = `You are an elite, science-based personal trainer and biomechanics expert.
        Create a highly optimal, customized 7-day workout plan and daily nutrition targets for a user with this profile:
        - Weight: ${fitnessData.profile.weight} kg
        - Height: ${fitnessData.profile.height} cm
        - Goal: ${fitnessData.profile.goal}
        - Fitness Level: ${fitnessData.profile.fitnessLevel}
        - Environment: ${fitnessData.profile.environment}
        - Equipment Available: ${fitnessData.profile.equipment}
        
        CRITICAL RULES FOR WORKOUT GENERATION:
        1. Biomechanical Accuracy: If you assign a specific split (e.g., "Chest and Triceps"), EVERY exercise that day MUST strictly target those muscles. Do NOT put shoulder exercises (like lateral raises) on a pure Chest/Tricep day unless it is explicitly a "Push" day.
        2. Comprehensive Targeting: Ensure you target all functional parts of a muscle group. For example, for chest, include exercises for upper (incline), middle (flat), and lower chest (decline/dips/high-to-low flies). For back, include both vertical and horizontal pulls.
        3. Equipment Strictness: You MUST strictly adhere to the user's environment and equipment. If they have 'None', provide ONLY bodyweight exercises.
        4. Optimal Volume: Ensure the sets and reps align with their specific goal (hypertrophy vs strength vs endurance).
        
        Respond strictly in JSON format matching this exact structure:
        {
          "nutrition": {
            "dailyCalories": number,
            "proteinGrams": number,
            "carbsGrams": number,
            "fatGrams": number
          },
          "workoutPlan": [
            {
              "day": "Monday",
              "focus": "String",
              "exercises": ["Exercise 1 (Sets x Reps)", "Exercise 2"]
            }
          ]
        }`;

        const parsed = await generateWithFallbackModels(ai, () => ({
          contents: prompt,
          config: { responseMimeType: 'application/json' }
        }));
        if (parsed && Array.isArray(parsed.workoutPlan) && parsed.workoutPlan.length > 0 && parsed.nutrition) {
          aiResponseJSON = parsed;
        }
      } catch (geminiError) {
        console.error('Gemini API Error, falling back to mock:', geminiError.message);
        aiResponseJSON = null; // trigger fallback below
      }
    }
    
    if (!aiResponseJSON) {
      // Mock AI Response
      aiResponseJSON = {
        nutrition: {
          dailyCalories: fitnessData.profile.goal === 'Lose Weight' ? 1800 : 2500,
          proteinGrams: 150,
          carbsGrams: 200,
          fatGrams: 70
        },
        workoutPlan: [
          { day: "Monday", focus: "Full Body Strength", exercises: ["Squats 3x10", "Pushups 3x15", "Plank 3x60s"] },
          { day: "Tuesday", focus: "Cardio", exercises: ["30 min light jog", "Stretching"] },
          { day: "Wednesday", focus: "Rest", exercises: ["Active Recovery / Yoga"] },
          { day: "Thursday", focus: "Upper Body", exercises: ["Pull-ups 3x8", "Dumbbell Press 3x12"] },
          { day: "Friday", focus: "Lower Body", exercises: ["Lunges 3x12", "Deadlifts 3x10"] },
          { day: "Saturday", focus: "HIIT", exercises: ["20 min interval sprints"] },
          { day: "Sunday", focus: "Rest", exercises: ["Rest and recover"] }
        ]
      };
    }

    fitnessData.plan = {
      workoutPlan: aiResponseJSON.workoutPlan,
      nutritionPlan: aiResponseJSON.nutrition,
      generatedAt: new Date()
    };
    
    // Clear chat history when generating a brand new plan
    fitnessData.chatHistory = [{
      role: 'assistant',
      content: "Hi! I'm Sage, your AI assistant. I just generated your new plan. Let me know if you need any adjustments or have any questions!"
    }];
    
    await fitnessData.save();

    res.status(200).json({ success: true, data: fitnessData });
  } catch (error) {
    console.error('AI Generation Error:', error);
    res.status(500).json({ success: false, message: 'Failed to generate plan. Please try again.' });
  }
};

// @desc    Log daily progress
// @route   POST /api/fitness/log
// @access  Private
const logProgress = async (req, res) => {
  try {
    const body = req.body || {};
    const { completedWorkout, caloriesConsumed, proteinConsumed, carbsConsumed, fatConsumed, notes, tzOffset } = body;

    const numericInputs = { caloriesConsumed, proteinConsumed, carbsConsumed, fatConsumed };
    for (const [k, v] of Object.entries(numericInputs)) {
      if (v !== undefined && (!Number.isFinite(Number(v)) || Number(v) < 0)) {
        return res.status(400).json({ success: false, message: `${k} must be a non-negative number` });
      }
    }

    const fitnessData = await Fitness.findOne({ user: req.user._id });
    if (!fitnessData) {
      return res.status(404).json({ success: false, message: 'Fitness data not found' });
    }

    const parsedOffset = Number.isFinite(Number(tzOffset)) ? Number(tzOffset) : null;
    const todayKey = getCalendarDayKey(new Date(), parsedOffset);

    const existingLogIndex = fitnessData.logs.findIndex(log => getCalendarDayKey(log.date, parsedOffset) === todayKey);

    if (existingLogIndex >= 0) {
      // Update today's log
      if (completedWorkout !== undefined) fitnessData.logs[existingLogIndex].completedWorkout = Boolean(completedWorkout);
      if (caloriesConsumed !== undefined) fitnessData.logs[existingLogIndex].caloriesConsumed = Number(caloriesConsumed);
      if (proteinConsumed !== undefined) fitnessData.logs[existingLogIndex].proteinConsumed = Number(proteinConsumed);
      if (carbsConsumed !== undefined) fitnessData.logs[existingLogIndex].carbsConsumed = Number(carbsConsumed);
      if (fatConsumed !== undefined) fitnessData.logs[existingLogIndex].fatConsumed = Number(fatConsumed);
      if (notes !== undefined) fitnessData.logs[existingLogIndex].notes = String(notes);
    } else {
      // Create new log
      fitnessData.logs.push({
        date: new Date(),
        completedWorkout: Boolean(completedWorkout),
        caloriesConsumed: caloriesConsumed !== undefined ? Number(caloriesConsumed) : undefined,
        proteinConsumed: proteinConsumed !== undefined ? Number(proteinConsumed) : undefined,
        carbsConsumed: carbsConsumed !== undefined ? Number(carbsConsumed) : undefined,
        fatConsumed: fatConsumed !== undefined ? Number(fatConsumed) : undefined,
        notes: notes !== undefined ? String(notes) : undefined
      });
    }

    await fitnessData.save();
    res.status(200).json({ success: true, data: fitnessData });
  } catch (error) {
    const status = (error.name === 'ValidationError' || error.name === 'CastError') ? 400 : 500;
    res.status(status).json({ success: false, message: error.message });
  }
};

// @desc    Edit AI fitness plan
// @route   POST /api/fitness/edit
// @access  Private
const editPlan = async (req, res) => {
  try {
    const { prompt: userPrompt } = req.body || {};
    const fitnessData = await Fitness.findOne({ user: req.user._id });
    
    if (!fitnessData || !Array.isArray(fitnessData.plan?.workoutPlan)) {
      return res.status(400).json({ success: false, message: 'No active plan to edit.' });
    }

    if (!userPrompt || typeof userPrompt !== 'string' || !userPrompt.trim()) {
      return res.status(400).json({ success: false, message: 'Please provide a message for Sage.' });
    }

    const ai = getGeminiClient();
    const currentPlan = JSON.stringify(fitnessData.plan);
    const profile = JSON.stringify(fitnessData.profile);

    // Add user message to history
    fitnessData.chatHistory.push({ role: 'user', content: userPrompt.trim() });

    let responseJSON = null;

    if (!ai) {
      responseJSON = {
        message: "I am currently running in offline mode (AI key not configured), so I reversed your workout days as a demo adjustment.",
        planUpdated: true,
        newPlan: {
          nutrition: fitnessData.plan.nutritionPlan || { dailyCalories: 2000, proteinGrams: 150, carbsGrams: 200, fatGrams: 60 },
          workoutPlan: [...fitnessData.plan.workoutPlan].reverse()
        }
      };
    } else {
      const systemInstruction = `You are an elite, highly interactive AI Personal Trainer. Your client's profile is: ${profile}.
          Their current active plan is: ${currentPlan}.
          
          You are having a conversation with them. 
          - If they ask for advice or clarification, provide a helpful, natural language response.
          - If they request a change to their workout or nutrition plan, adjust the plan using sports science and biomechanics.
          
          You MUST respond STRICTLY with a JSON object in this exact format:
          {
            "message": "Your conversational response here. Keep it friendly and concise.",
            "planUpdated": boolean,
            "newPlan": {
              "nutrition": { "dailyCalories": number, "proteinGrams": number, "carbsGrams": number, "fatGrams": number },
              "workoutPlan": [ { "day": "Monday", "focus": "...", "exercises": ["..."] } ]
            }
          }
          
          If you did NOT update the plan, set "planUpdated" to false, and "newPlan" to null.
          If you DID update the plan, set "planUpdated" to true, and provide the ENTIRE 7-day plan in "newPlan", including the nutrition.`;

      const rawContents = fitnessData.chatHistory.map((msg) => ({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: msg.content }]
      }));
      // Gemini multi-turn conversations must begin with a user role
      const firstUserIdx = rawContents.findIndex(m => m.role === 'user');
      const contents = firstUserIdx >= 0 ? rawContents.slice(firstUserIdx) : rawContents;

      responseJSON = await generateWithFallbackModels(ai, () => ({
        contents,
        config: {
          systemInstruction,
          responseMimeType: 'application/json'
        }
      }));

      if (!responseJSON || typeof responseJSON !== 'object' || Array.isArray(responseJSON)) {
        responseJSON = {
          message: "I am currently running in offline mock mode, but I have simulated an update to your plan! (Days reversed).",
          planUpdated: true,
          newPlan: {
            nutrition: fitnessData.plan.nutritionPlan || { dailyCalories: 2000, proteinGrams: 150, carbsGrams: 200, fatGrams: 60 },
            workoutPlan: [...fitnessData.plan.workoutPlan].reverse()
          }
        };
      }
    }

    // Add AI response to history
    fitnessData.chatHistory.push({ role: 'assistant', content: responseJSON?.message || 'Plan updated.' });

    // Update plan if AI changed it
    if (responseJSON.planUpdated && responseJSON.newPlan && Array.isArray(responseJSON.newPlan.workoutPlan)) {
      fitnessData.plan = {
        workoutPlan: responseJSON.newPlan.workoutPlan,
        nutritionPlan: responseJSON.newPlan.nutrition || fitnessData.plan.nutritionPlan,
        generatedAt: new Date()
      };
    }
    
    await fitnessData.save();
    res.status(200).json({ success: true, data: fitnessData });
  } catch (error) {
    console.error('AI Edit Error:', error);
    res.status(500).json({ success: false, message: 'Failed to chat with Sage. Please ensure your Gemini API key is working.' });
  }
};

module.exports = {
  getFitnessData,
  updateProfile,
  generatePlan,
  logProgress,
  editPlan
};
