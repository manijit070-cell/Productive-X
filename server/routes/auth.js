const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();
const {
  registerUser,
  loginUser,
  getUserProfile,
  sendOtp,
  verifyOtp,
  exportUserData,
  deleteAccount
} = require('../controllers/authController');
const { protect } = require('../middleware/auth');

const otpSendLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many OTP requests. Please try again later.' }
});

const authVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many authentication attempts. Please try again later.' }
});

router.post('/register', authVerifyLimiter, registerUser);
router.post('/login', authVerifyLimiter, loginUser);
router.post('/send-otp', otpSendLimiter, sendOtp);
router.post('/verify-otp', authVerifyLimiter, verifyOtp);
router.get('/profile', protect, getUserProfile);
router.get('/export', protect, exportUserData);
router.delete('/account', protect, deleteAccount);

module.exports = router;
