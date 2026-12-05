const express = require('express');
const router = express.Router();
const { protect, requireLearner, requireInstructor } = require('../middleware/authMiddleware');
const issueController = require('../controller/issueController');

// Learner routes
router.post('/', protect, requireLearner, issueController.createIssue);
router.get('/learner', protect, requireLearner, issueController.getLearnerIssues);
router.delete('/learner/:issueId', protect, requireLearner, issueController.deleteLearnerIssue);

// Instructor routes
router.get('/instructor', protect, requireInstructor, issueController.getInstructorIssues);
router.get('/instructor/unread-count', protect, requireInstructor, issueController.getInstructorUnreadCount);
router.patch('/instructor/mark-read', protect, requireInstructor, issueController.markInstructorIssuesRead);
router.patch('/instructor/:issueId/status', protect, requireInstructor, issueController.updateIssueStatus);

module.exports = router;
