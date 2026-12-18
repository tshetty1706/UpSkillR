const express = require('express');
const router = express.Router();
const { protect, requireAdmin } = require('../middleware/authMiddleware');
const adminController = require('../controller/adminController');
const adminInstructorController = require('../controller/adminInstructorController');

router.use(protect, requireAdmin);

router.get('/overview', adminController.getOverview);
router.get('/dashboard-summary', adminController.getDashboardSummary);

// Instructor Applications (Pending & Changes Requested active review workflow)
router.get('/applications', adminInstructorController.getApplications);
router.get('/applications/:id', adminInstructorController.getApplicationDetail);
router.patch('/applications/:id/notes', adminInstructorController.saveReviewNotes);
router.post('/applications/:id/approve', adminInstructorController.approveApplication);
router.post('/applications/:id/reject', adminInstructorController.rejectApplication);
router.post('/applications/:id/request-changes', adminInstructorController.requestChanges);

// Approved Instructors Management
router.get('/instructors', adminInstructorController.getApprovedInstructors);
router.get('/instructors/:instructorId', adminInstructorController.getInstructorDetail);
router.post('/instructors/:instructorId/messages', adminInstructorController.sendMessageToInstructor);
router.post('/instructors/:instructorId/messages/:messageId/retry-email', adminInstructorController.retryInstructorMessageEmail);
router.patch('/instructors/:instructorId/pause', adminInstructorController.pauseInstructorAccount);
router.patch('/instructors/:instructorId/resume', adminInstructorController.resumeInstructorAccount);

// Inactivity Monitoring & Paused Instructor Messages (Read-Only)
router.get('/inactivity', adminInstructorController.getInactivityMonitoring);
router.put('/inactivity/config', adminInstructorController.updateInactivityConfig);
router.get('/instructor-messages', adminInstructorController.getPausedInstructorMessages);
router.patch('/instructor-messages/:id/read', adminInstructorController.markPausedInstructorMessageRead);
router.delete('/instructor-messages/:id', adminInstructorController.deletePausedInstructorMessage);

// Secure Document Proxy for Admin Preview & Download
router.get('/documents/proxy', adminInstructorController.proxyAdminDocument);

router.get('/users', adminController.getUsers);
router.get('/courses', adminController.getCourses);
router.get('/courses/:courseId', adminController.getCourseDetails);
router.get('/announcements', adminController.getAnnouncements);
router.post('/announcements', adminController.createAnnouncement);
router.put('/announcements/:id', adminController.updateAnnouncement);
router.post('/announcements/refresh-market-trends', adminController.refreshMarketTrends);
router.delete('/announcements/:id', adminController.deleteAnnouncement);

module.exports = router;
