const express = require('express');
const router = express.Router();
const { protect, requireAdmin } = require('../middleware/authMiddleware');
const adminContestController = require('../controller/adminContestController');

router.use(protect, requireAdmin);

router.get('/', adminContestController.getContests);
router.post('/', adminContestController.createContest);
router.get('/:id', adminContestController.getContestDetails);
router.patch('/:id', adminContestController.updateContest);
router.post('/:id/cancel', adminContestController.cancelContest);
router.delete('/:id', adminContestController.deleteContest);

module.exports = router;
