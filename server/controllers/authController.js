const crypto = require('crypto');
const nodemailer = require('nodemailer');
const User = require('../models/User');
const Otp = require('../models/Otp');
const Task = require('../models/Task');
const Expense = require('../models/Expense');
const Goal = require('../models/Goal');
const Habit = require('../models/Habit');
const Note = require('../models/Note');
const Fitness = require('../models/Fitness');
const Settings = require('../models/Settings');
const Notification = require('../models/Notification');
const Automation = require('../models/Automation');
const generateToken = require('../utils/generateToken');
const { normalizeEmail, isValidEmailSyntax, validateEmailDeliverability } = require('../utils/emailValidator');

const OTP_COOLDOWN_MS = 30 * 1000;
const OTP_EXPIRY_MS = 5 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;

function safeOtpMatch(expected, actual) {
  const a = Buffer.from(String(expected || ''), 'utf8');
  const b = Buffer.from(String(actual || ''), 'utf8');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// @desc    Register new user
// @route   POST /api/auth/register
// @access  Public
exports.registerUser = async (req, res) => {
  try {
    const { name, email, password } = req.body || {};
    const trimmedName = typeof name === 'string' ? name.trim() : '';

    if (!trimmedName || !email || !password) {
      return res.status(400).json({ success: false, message: 'Please provide name, email, and password' });
    }

    if (typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters' });
    }

    const emailCheck = await validateEmailDeliverability(email);
    if (!emailCheck.valid) {
      return res.status(400).json({ success: false, message: emailCheck.message });
    }

    const normalizedEmail = emailCheck.email;
    const userExists = await User.findOne({ email: normalizedEmail });

    if (userExists) {
      return res.status(400).json({ success: false, message: 'User already exists' });
    }

    const user = await User.create({
      name: trimmedName,
      email: normalizedEmail,
      password
    });

    res.status(201).json({
      success: true,
      _id: user._id,
      name: user.name,
      email: user.email,
      token: generateToken(user._id)
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(400).json({ success: false, message: 'User already exists' });
    }
    if (error.name === 'ValidationError') {
      const messages = Object.values(error.errors).map(val => val.message);
      return res.status(400).json({ success: false, message: messages.join(', ') });
    }
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Authenticate a user
// @route   POST /api/auth/login
// @access  Public
exports.loginUser = async (req, res) => {
  try {
    const { email, password } = req.body || {};
    const normalizedEmail = normalizeEmail(email);

    if (!normalizedEmail || typeof password !== 'string' || !password) {
      return res.status(400).json({ success: false, message: 'Please provide email and password' });
    }

    const user = await User.findOne({ email: normalizedEmail }).select('+password');

    if (user && user.password && (await user.matchPassword(password))) {
      return res.json({
        success: true,
        _id: user._id,
        name: user.name,
        email: user.email,
        token: generateToken(user._id)
      });
    }

    return res.status(401).json({ success: false, message: 'Invalid email or password' });
  } catch (error) {
    console.error('Login Error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Get user profile
// @route   GET /api/auth/profile
// @access  Private
exports.getUserProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user._id);

    if (user) {
      res.json({
        success: true,
        _id: user._id,
        name: user.name,
        email: user.email,
        createdAt: user.createdAt
      });
    } else {
      res.status(404).json({ success: false, message: 'User not found' });
    }
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Send OTP to email (Login for existing users / Register for new users)
// @route   POST /api/auth/send-otp
// @access  Public
exports.sendOtp = async (req, res) => {
  let createdOtpEmail = null;
  let createdOtpPurpose = null;
  try {
    const { email, purpose, mode } = req.body || {};
    const otpPurpose = String(purpose || mode || 'login').toLowerCase();

    if (otpPurpose !== 'login' && otpPurpose !== 'register') {
      return res.status(400).json({ success: false, message: 'Invalid OTP purpose' });
    }

    let normalizedEmail = normalizeEmail(email);
    if (!isValidEmailSyntax(normalizedEmail)) {
      return res.status(400).json({ success: false, message: 'Please enter a valid email address' });
    }

    if (otpPurpose === 'register') {
      // Verify email format, non-disposable domain, DNS MX records, and SMTP mailbox availability
      const emailCheck = await validateEmailDeliverability(email);
      if (!emailCheck.valid) {
        return res.status(400).json({ success: false, message: emailCheck.message });
      }
      normalizedEmail = emailCheck.email;
    }

    // Enforce account availability per flow so random unregistered emails cannot trigger login OTP
    const existingUser = await User.findOne({ email: normalizedEmail });

    if (otpPurpose === 'login' && !existingUser) {
      return res.status(404).json({
        success: false,
        message: 'No account found with this email. Please register first.'
      });
    }

    if (otpPurpose === 'register' && existingUser) {
      return res.status(400).json({
        success: false,
        message: 'An account with this email already exists. Please login instead.'
      });
    }

    // Enforce per-email resend cooldown
    const recentOtp = await Otp.findOne({ email: normalizedEmail, purpose: otpPurpose }).sort({ _id: -1 });
    if (recentOtp && recentOtp.createdAt) {
      const elapsed = Date.now() - new Date(recentOtp.createdAt).getTime();
      if (elapsed < OTP_COOLDOWN_MS) {
        const waitSec = Math.ceil((OTP_COOLDOWN_MS - elapsed) / 1000);
        return res.status(429).json({
          success: false,
          message: `Please wait ${waitSec}s before requesting another code.`
        });
      }
    }

    // Generate cryptographically secure 6-digit OTP
    const otpCode = crypto.randomInt(100000, 1000000).toString();

    await Otp.deleteMany({ email: normalizedEmail, purpose: otpPurpose });
    await Otp.create({ email: normalizedEmail, otp: otpCode, purpose: otpPurpose });
    createdOtpEmail = normalizedEmail;
    createdOtpPurpose = otpPurpose;

    if (process.env.EMAIL_USER && process.env.EMAIL_PASS) {
      const transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: {
          user: process.env.EMAIL_USER,
          pass: process.env.EMAIL_PASS
        }
      });

      const info = await transporter.sendMail({
        from: `"ProductiveX" <${process.env.EMAIL_USER}>`,
        to: normalizedEmail,
        subject: otpPurpose === 'register' ? 'Verify your ProductiveX Email' : 'Your ProductiveX Login Code',
        html: `<p>Your secure verification code is: <strong>${otpCode}</strong></p><p>This code expires in 5 minutes.</p>`
      });

      if (info && Array.isArray(info.rejected) && info.rejected.length > 0) {
        await Otp.deleteMany({ email: normalizedEmail, purpose: otpPurpose });
        createdOtpEmail = null;
        return res.status(400).json({
          success: false,
          message: 'This email address is unavailable or rejected delivery.'
        });
      }
    } else if (process.env.NODE_ENV === 'production') {
      await Otp.deleteMany({ email: normalizedEmail, purpose: otpPurpose });
      createdOtpEmail = null;
      return res.status(503).json({
        success: false,
        message: 'Email delivery service is not configured.'
      });
    } else {
      console.log(`\n============================`);
      console.log(`🔐 [DEV] OTP for ${normalizedEmail} (${otpPurpose}): ${otpCode}`);
      console.log(`============================\n`);
    }

    res.status(200).json({ success: true, message: 'OTP sent to email' });
  } catch (error) {
    if (createdOtpEmail) {
      await Otp.deleteMany({ email: createdOtpEmail, purpose: createdOtpPurpose }).catch(() => {});
    }
    console.error('Send OTP Error:', error);
    res.status(500).json({ success: false, message: 'Error sending OTP' });
  }
};

// @desc    Verify OTP and login/register
// @route   POST /api/auth/verify-otp
// @access  Public
exports.verifyOtp = async (req, res) => {
  try {
    const { email, otp, name, password, purpose } = req.body || {};
    const normalizedEmail = normalizeEmail(email);
    const trimmedOtp = typeof otp === 'string' || typeof otp === 'number' ? String(otp).trim() : '';
    const requestedPurpose = purpose ? String(purpose).toLowerCase() : null;

    if (!normalizedEmail || !trimmedOtp) {
      return res.status(400).json({ success: false, message: 'Please provide email and OTP' });
    }

    // Sort by _id descending to get the most recently created OTP
    const otpQuery = requestedPurpose ? { email: normalizedEmail, purpose: requestedPurpose } : { email: normalizedEmail };
    const otpRecord = await Otp.findOne(otpQuery).sort({ _id: -1 });

    if (!otpRecord) {
      return res.status(400).json({ success: false, message: 'Invalid or expired OTP' });
    }

    // Enforce explicit 5-minute TTL independent of MongoDB's background TTL sweep interval
    if (otpRecord.createdAt && (Date.now() - new Date(otpRecord.createdAt).getTime() > OTP_EXPIRY_MS)) {
      await Otp.deleteMany({ email: normalizedEmail, purpose: otpRecord.purpose });
      return res.status(400).json({ success: false, message: 'Invalid or expired OTP' });
    }

    if (!safeOtpMatch(otpRecord.otp, trimmedOtp)) {
      let attempts = (otpRecord.attempts || 0) + 1;
      if (typeof Otp.findOneAndUpdate === 'function') {
        const updated = await Otp.findOneAndUpdate(
          { _id: otpRecord._id },
          { $inc: { attempts: 1 } },
          { new: true }
        );
        attempts = updated ? updated.attempts : attempts;
      } else {
        otpRecord.attempts = attempts;
        await otpRecord.save();
      }
      if (attempts >= MAX_OTP_ATTEMPTS) {
        await Otp.deleteMany({ email: normalizedEmail, purpose: otpRecord.purpose });
        return res.status(429).json({
          success: false,
          message: 'Too many invalid OTP attempts. Please request a new code.'
        });
      }
      return res.status(400).json({ success: false, message: 'Invalid or expired OTP' });
    }

    let user = await User.findOne({ email: normalizedEmail });

    if (otpRecord.purpose === 'login') {
      if (!user) {
        await Otp.deleteMany({ email: normalizedEmail, purpose: otpRecord.purpose });
        return res.status(404).json({
          success: false,
          message: 'No account found with this email. Please register first.'
        });
      }
    } else {
      // purpose === 'register'
      if (user) {
        await Otp.deleteMany({ email: normalizedEmail, purpose: otpRecord.purpose });
        return res.status(400).json({
          success: false,
          message: 'An account with this email already exists. Please login instead.'
        });
      }

      const trimmedName = typeof name === 'string' ? name.trim() : '';
      if (!trimmedName) {
        return res.status(400).json({ success: false, message: 'Please provide your full name' });
      }
      if (password && (typeof password !== 'string' || password.length < 6)) {
        return res.status(400).json({ success: false, message: 'Password must be at least 6 characters' });
      }

      const userData = {
        name: trimmedName,
        email: normalizedEmail
      };
      if (password) {
        userData.password = password;
      }
      user = await User.create(userData);
    }

    await Otp.deleteMany({ email: normalizedEmail, purpose: otpRecord.purpose });

    res.status(200).json({
      success: true,
      _id: user._id,
      name: user.name,
      email: user.email,
      token: generateToken(user._id)
    });
  } catch (error) {
    console.error('Verify OTP Error:', error);
    if (error.code === 11000) {
      return res.status(400).json({ success: false, message: 'An account with this email already exists.' });
    }
    if (error.name === 'ValidationError') {
      const messages = Object.values(error.errors).map(val => val.message);
      return res.status(400).json({ success: false, message: messages.join(', ') });
    }
    res.status(500).json({ success: false, message: 'Verification failed. Please try again.' });
  }
};

// @desc    Export all user workspace data as JSON backup
// @route   GET /api/auth/export
// @access  Private
exports.exportUserData = async (req, res) => {
  try {
    const userId = req.user._id;
    const [tasks, expenses, goals, habits, notes, fitness, settings, automations] = await Promise.all([
      Task.find({ user: userId }),
      Expense.find({ user: userId }),
      Goal.find({ user: userId }),
      Habit.find({ user: userId }),
      Note.find({ user: userId }),
      Fitness.findOne({ user: userId }),
      Settings.findOne({ user: userId }),
      Automation.find({ user: userId })
    ]);

    res.json({
      success: true,
      data: {
        exportedAt: new Date().toISOString(),
        profile: {
          name: req.user.name,
          email: req.user.email,
          createdAt: req.user.createdAt
        },
        tasks,
        expenses,
        goals,
        habits,
        notes,
        fitness,
        settings,
        automations
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Delete user account and all associated data
// @route   DELETE /api/auth/account
// @access  Private
exports.deleteAccount = async (req, res) => {
  try {
    const userId = req.user._id;
    const userEmail = req.user.email;

    await Promise.all([
      Task.deleteMany({ user: userId }),
      Expense.deleteMany({ user: userId }),
      Goal.deleteMany({ user: userId }),
      Habit.deleteMany({ user: userId }),
      Note.deleteMany({ user: userId }),
      Fitness.deleteMany({ user: userId }),
      Settings.deleteMany({ user: userId }),
      Notification.deleteMany({ user: userId }),
      Automation.deleteMany({ user: userId }),
      Otp.deleteMany({ email: userEmail }),
      User.findByIdAndDelete(userId)
    ]);

    res.json({ success: true, message: 'Account and all associated data deleted' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
