const express = require('express');
const router = express.Router();
const { protect, requireAdmin } = require('../middleware/authMiddleware');
const adminController = require('../controller/adminController');

router.use(protect, requireAdmin);

router.get('/overview', adminController.getOverview);
router.get('/applications', adminController.getApplications);
router.get('/users', adminController.getUsers);
router.get('/courses', adminController.getCourses);
router.get('/courses/:courseId', adminController.getCourseDetails);
router.get('/activities', adminController.getActivities);
router.get('/announcements', adminController.getAnnouncements);
router.post('/announcements', adminController.createAnnouncement);
router.delete('/announcements/:id', adminController.deleteAnnouncement);

module.exports = router;
