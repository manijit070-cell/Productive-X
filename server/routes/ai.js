const express = require('express');
const router = express.Router();
const aiController = require('../controllers/aiController');
const { protect } = require('../middleware/auth');

router.post('/command', protect, aiController.processCommand);
router.post('/tts', protect, aiController.synthesizeVoice);
router.get('/voices', protect, aiController.listVoices);

module.exports = router;
