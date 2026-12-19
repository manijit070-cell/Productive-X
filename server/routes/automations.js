const express = require('express');
const router = express.Router();
const {
  getAutomations,
  createAutomation,
  updateAutomation,
  deleteAutomation,
  runAutomationNow,
  triggerAutomations
} = require('../controllers/automationController');
const { protect } = require('../middleware/auth');

router.route('/')
  .get(protect, getAutomations)
  .post(protect, createAutomation);

router.post('/trigger', protect, triggerAutomations);
router.post('/:id/run', protect, runAutomationNow);

router.route('/:id')
  .put(protect, updateAutomation)
  .delete(protect, deleteAutomation);

module.exports = router;
