const express = require('express');
const router = express.Router();
const path = require('path');
const multer = require('multer');

const courseController = require('../controller/courseController');
const announcementController = require('../controller/announcementController');
const courseContentController = require('../controller/courseContentController');
const assessmentReviewController = require('../controller/assessmentReviewController');
const analyticsController = require('../controller/analyticsController');
const reviewController = require('../controller/reviewController');
const learnerController = require('../controller/learnerController');
const quizController = require('../controller/quizController');
const learnerAssessmentController = require('../controller/learnerAssessmentController');
const notificationController = require('../controller/notificationController');
const videoProxyController = require('../controller/videoProxyController');
const {
  protect,
  requireLearner,
  requireSubmittedInstructor
} = require('../middleware/authMiddleware');
const {
  verifyCourseOwnership,
  verifyLessonBelongsToCourse,
  verifyResourceBelongsToCourse,
  verifyAssessmentBelongsToCourse,
  requireCourseNotCompleted
} = require('../middleware/ownershipMiddleware');

// ─── Multer Storage Configurations (In-Memory Buffer, Zero Local Disk Storage) ───
const thumbnailUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB
  fileFilter: (req, file, cb) => {
    const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (allowed.includes(file.mimetype.toLowerCase())) {
      cb(null, true);
    } else {
      cb(new Error('Invalid image format. Only JPG, PNG, and WebP allowed.'));
    }
  }
});

const resourceUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB limit
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext === '.pdf' && file.mimetype === 'application/pdf') {
      cb(null, true);
    } else {
      cb(new Error('Only PDF documents (.pdf) are allowed.'));
    }
  }
});

const videoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 500 * 1024 * 1024 }, // 500MB
  fileFilter: (req, file, cb) => {
    const allowedExts = ['.mp4', '.mov', '.webm', '.mkv', '.avi'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowedExts.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid video format. Only MP4, MOV, WebM, MKV, and AVI allowed.'));
    }
  }
});

// Middleware to prevent browser caching of API responses
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  next();
});

// ─── 0. Course Meta Options ───
router.get('/meta/options', courseController.getCourseMetaOptions);

// ─── 1. Public / Learner Course Browsing Routes ───
router.get('/', courseController.getPublishedCourses);
router.get('/published', courseController.getPublishedCourses);
router.get('/public/:id', courseController.getPublicCourseById);
router.get('/public/:id/overview', courseController.getPublicCourseOverview);

// ─── 2. Learner-Only Protected Routes ───
router.post('/enrol', protect, requireLearner, courseController.enrolInCourse);
router.post('/:courseId/enroll', protect, requireLearner, courseController.enrolInCourse);
router.get('/learner/my-enrolments', protect, requireLearner, courseController.getLearnerEnrolments);
router.get('/:courseId/overview-bundle', protect, requireLearner, courseController.getCourseOverviewBundle);
router.get('/:courseId/learning', protect, requireLearner, courseController.getEnrolledCourseLearning);
router.get('/:courseId/lessons/:lessonId/content', protect, requireLearner, courseController.getLessonContent);
// Opaque reverse-proxy video endpoints (auth + enrollment/ownership checked on every request)
router.post('/:courseId/lessons/:lessonId/video/session', videoProxyController.createVideoPlaybackSession);
router.delete('/:courseId/lessons/:lessonId/video/session', videoProxyController.revokeVideoPlaybackSession);
router.get('/:courseId/lessons/:lessonId/video/master.m3u8', videoProxyController.proxyMasterManifest);
router.get('/:courseId/lessons/:lessonId/video/playlist', videoProxyController.proxyVariantPlaylist);
router.get('/:courseId/lessons/:lessonId/video/seg', videoProxyController.proxySegment);
router.get('/:courseId/lessons/:lessonId/video/file.mp4', videoProxyController.proxyVideoFile);
router.get('/:courseId/lessons/:lessonId/video/thumbnail', videoProxyController.proxyThumbnail);
router.get('/:courseId/videos/:itemId/stream', protect, courseController.streamProtectedLocalVideo);
router.get('/:courseId/progress', protect, requireLearner, courseController.getCourseProgress);
router.post('/:courseId/progress', protect, requireLearner, courseController.updateLessonProgress);
router.post('/progress', protect, requireLearner, courseController.updateLessonProgress);
router.post('/:courseId/lessons/:lessonId/progress', protect, requireLearner, courseController.updateLessonProgress);
router.post('/:courseId/lessons/:lessonId/complete', protect, requireLearner, courseController.updateLessonProgress);
router.post('/:courseId/modules/:moduleId/complete', protect, requireLearner, courseController.completeModule);
router.post('/:courseId/modules/:moduleId/lessons/:lessonId/progress', protect, requireLearner, courseController.updateLessonProgress);
router.post('/:courseId/modules/:moduleId/lessons/:lessonId/complete', protect, requireLearner, courseController.updateLessonProgress);
router.post('/:courseId/lessons/:lessonId/watch-progress', protect, requireLearner, courseController.updateVideoWatchProgress);
router.get('/:courseId/lessons/:lessonId/watch-progress', protect, requireLearner, courseController.getVideoWatchProgress);
router.post('/:courseId/watch-progress', protect, requireLearner, courseController.updateVideoWatchProgress);
router.post('/rate', protect, requireLearner, reviewController.submitCourseReview);

// ─── Course Reviews & Ratings (FR-09) ───
router.get('/:courseId/reviews', reviewController.getCourseReviews);
router.get('/:courseId/my-review', protect, requireLearner, reviewController.getMyCourseReview);
router.post('/:courseId/review', protect, requireLearner, reviewController.submitCourseReview);
router.patch('/:courseId/review', protect, requireLearner, reviewController.updateCourseReview);
router.put('/:courseId/review', protect, requireLearner, reviewController.updateCourseReview);
router.delete('/:courseId/review', protect, requireLearner, reviewController.deleteCourseReview);
router.post('/:courseId/access', protect, requireLearner, learnerController.recordCourseAccess);

// ─── Learner Course Section Unread Notifications ───
router.get('/:courseId/notifications/unread-counts', protect, requireLearner, notificationController.getCourseSectionUnreadCounts);
router.patch('/:courseId/notifications/:section/read', protect, requireLearner, notificationController.markCourseSectionNotificationsAsRead);

// ─── Dedicated Quiz System Routes ───
router.get('/:courseId/quizzes/:quizId/info', protect, requireLearner, quizController.getQuizInfo);
router.get('/:courseId/quizzes/:quizId/my-attempts', protect, requireLearner, quizController.getMyQuizAttempts);
router.post('/:courseId/quizzes/:quizId/start', protect, requireLearner, quizController.startQuizAttempt);
router.get('/:courseId/quizzes/:quizId/attempt/:attemptId', protect, requireLearner, quizController.getQuizAttempt);
router.post('/:courseId/quizzes/:quizId/attempt/:attemptId/submit', protect, requireLearner, quizController.submitQuizAttempt);
router.post('/:courseId/quizzes/:quizId/attempt/:attemptId/violation', protect, requireLearner, quizController.submitQuizViolation);
router.get('/:courseId/quizzes/:quizId/leaderboard', protect, quizController.getQuizLeaderboard);
router.get('/:courseId/course-leaderboard', protect, quizController.getCourseLeaderboard);

// ─── Dedicated Learner Assessment System Routes ───
router.get('/:courseId/learner-assessments', protect, requireLearner, learnerAssessmentController.getCourseAssessments);
router.get('/:courseId/assessments', protect, (req, res, next) => {
  if (req.user && req.user.role === 'learner') {
    return learnerAssessmentController.getCourseAssessments(req, res, next);
  }
  return next();
});
router.get('/:courseId/assessments/:assessmentId/details', protect, requireLearner, learnerAssessmentController.getSingleAssessmentDetails);
router.get('/:courseId/assessments/:assessmentId/leaderboard', protect, learnerAssessmentController.getAssessmentLeaderboard);
router.post('/:courseId/assessments/:assessmentId/start', protect, requireLearner, learnerAssessmentController.startAssessmentAttempt);
router.get('/:courseId/assessments/:assessmentId/attempt/:attemptId', protect, requireLearner, learnerAssessmentController.getAssessmentAttempt);
router.patch('/:courseId/assessments/:assessmentId/attempt/:attemptId/answers', protect, requireLearner, learnerAssessmentController.saveAssessmentDraftAnswers);
router.post('/:courseId/assessments/:assessmentId/attempt/:attemptId/submit', protect, requireLearner, learnerAssessmentController.submitAssessmentAttempt);
router.post('/:courseId/assessments/:assessmentId/attempt/:attemptId/violation', protect, requireLearner, learnerAssessmentController.submitAssessmentViolation);


// ─── 3. Instructor Course Management (Collection Level) ───
router.get('/instructor/dashboard-summary', protect, requireSubmittedInstructor, courseController.getInstructorDashboardSummary);
router.get('/instructor/my-courses', protect, requireSubmittedInstructor, courseController.getInstructorCourses);
router.get('/instructor/analytics', protect, requireSubmittedInstructor, analyticsController.getInstructorAnalytics);
router.get('/instructor/questions', protect, requireSubmittedInstructor, courseController.getInstructorQuestions);
router.get('/instructor/notifications', protect, requireSubmittedInstructor, notificationController.getLearnerNotifications);
router.patch('/instructor/notifications/read-all', protect, requireSubmittedInstructor, notificationController.markAllNotificationsAsRead);
router.patch('/instructor/notifications/:id/read', protect, requireSubmittedInstructor, notificationController.markNotificationAsRead);
router.post('/', protect, requireSubmittedInstructor, thumbnailUpload.single('thumbnail'), courseController.createCourse);

// ─── Assessment Review Surface (Sidebar) ───
router.get('/instructor/assessments-review', protect, requireSubmittedInstructor, assessmentReviewController.getInstructorAssessmentsReview);
router.post('/instructor/assessments-review/:submissionId/grant-attempt', protect, requireSubmittedInstructor, assessmentReviewController.grantExtraAttempt);
router.post('/instructor/assessments-review/:submissionId/mark-complete', protect, requireSubmittedInstructor, assessmentReviewController.markCompleteManually);
router.post('/instructor/assessments-review/:submissionId/resolve-appeal', protect, requireSubmittedInstructor, assessmentReviewController.resolveAppeal);
router.post('/instructor/assessments-review/:submissionId/reset-attempts', protect, requireSubmittedInstructor, assessmentReviewController.resetAttempts);

// ─── ID-Based Curriculum System ───
router.get('/:courseId/curriculum', protect, requireSubmittedInstructor, courseContentController.getCurriculumTree);
router.post('/:courseId/curriculum/modules', protect, requireSubmittedInstructor, courseContentController.createModule);
router.patch('/:courseId/curriculum/modules/:moduleId', protect, requireSubmittedInstructor, courseContentController.updateModule);
router.patch('/:courseId/curriculum/modules/:moduleId/toggle-state', protect, requireSubmittedInstructor, courseContentController.toggleModuleState);
router.patch('/:courseId/curriculum/modules/:moduleId/reorder', protect, requireSubmittedInstructor, courseContentController.reorderModule);
router.delete('/:courseId/curriculum/modules/:moduleId', protect, requireSubmittedInstructor, courseContentController.deleteModule);
router.post('/:courseId/curriculum/modules/:moduleId/lessons', protect, requireSubmittedInstructor, courseContentController.createLesson);
router.patch('/:courseId/curriculum/modules/:moduleId/lessons/:lessonId', protect, requireSubmittedInstructor, courseContentController.updateLesson);
router.delete('/:courseId/curriculum/modules/:moduleId/lessons/:lessonId', protect, requireSubmittedInstructor, courseContentController.deleteLesson);
router.patch('/:courseId/curriculum/modules/:moduleId/lessons/:lessonId/toggle-state', protect, requireSubmittedInstructor, courseContentController.toggleLessonState);
router.patch('/:courseId/curriculum/modules/:moduleId/lessons/:lessonId/reorder', protect, requireSubmittedInstructor, courseContentController.reorderLesson);
router.post('/:courseId/curriculum/lessons/:lessonId/items', protect, requireSubmittedInstructor, courseContentController.createContentItem);
router.patch('/:courseId/curriculum/lessons/:lessonId/items/:itemId', protect, requireSubmittedInstructor, courseContentController.updateContentItem);
router.delete('/:courseId/curriculum/lessons/:lessonId/items/:itemId', protect, requireSubmittedInstructor, courseContentController.deleteContentItem);
router.patch('/:courseId/curriculum/lessons/:lessonId/items/:itemId/toggle-state', protect, requireSubmittedInstructor, courseContentController.toggleContentItemState);
router.patch('/:courseId/curriculum/lessons/:lessonId/items/:itemId/reorder', protect, requireSubmittedInstructor, courseContentController.reorderContentItem);
router.post('/:courseId/curriculum/notes', protect, requireSubmittedInstructor, courseContentController.attachNote);
router.patch('/:courseId/curriculum/notes/:noteId', protect, requireSubmittedInstructor, courseContentController.updateNote);
router.delete('/:courseId/curriculum/notes/:noteId', protect, requireSubmittedInstructor, courseContentController.deleteNote);
router.patch('/:courseId/curriculum/notes/:noteId/toggle-state', protect, requireSubmittedInstructor, courseContentController.toggleNoteState);
router.post('/:courseId/curriculum/assessments', protect, requireSubmittedInstructor, courseContentController.createAssessment);
router.patch('/:courseId/curriculum/assessments/:assessmentId', protect, requireSubmittedInstructor, courseContentController.updateAssessment);
router.delete('/:courseId/curriculum/assessments/:assessmentId', protect, requireSubmittedInstructor, courseContentController.deleteAssessment);
router.patch('/:courseId/curriculum/assessments/:assessmentId/toggle-state', protect, requireSubmittedInstructor, courseContentController.toggleAssessmentState);
router.get('/:courseId/curriculum/assessments/:assessmentId/view', protect, courseContentController.getAssessmentForLearner);
router.post('/:courseId/curriculum/upload/video', protect, requireSubmittedInstructor, verifyCourseOwnership, requireCourseNotCompleted, videoUpload.single('video'), courseContentController.uploadVideoFromDevice);
router.post('/:courseId/curriculum/upload/resource', protect, requireSubmittedInstructor, verifyCourseOwnership, requireCourseNotCompleted, resourceUpload.single('file'), courseContentController.uploadResourceFromDevice);

// ─── 4. Parameterized Course Routes ───
router.get('/:id/faqs', courseController.getCourseFaqs);
router.post('/:id/faqs', protect, requireSubmittedInstructor, verifyCourseOwnership, requireCourseNotCompleted, courseController.addCourseFaq);
router.put('/:id/faqs/:faqIndex', protect, requireSubmittedInstructor, verifyCourseOwnership, requireCourseNotCompleted, courseController.updateCourseFaq);
router.delete('/:id/faqs/:faqIndex', protect, requireSubmittedInstructor, verifyCourseOwnership, requireCourseNotCompleted, courseController.deleteCourseFaq);
router.get('/:id/questions', courseController.getCourseQuestions);
router.post('/:id/questions', protect, requireLearner, courseController.askCourseQuestion);

// ─── 4. Course Details & Instructor Scoped Routes ───
router.get('/:id', courseController.getCourseUniversal);
router.get('/:id/overview', protect, requireSubmittedInstructor, verifyCourseOwnership, courseController.getCourseOverview);
router.put('/:id', protect, requireSubmittedInstructor, verifyCourseOwnership, requireCourseNotCompleted, courseController.updateCourse);
router.put('/:id/basic-info', protect, requireSubmittedInstructor, verifyCourseOwnership, requireCourseNotCompleted, courseController.updateCourseBasicInfo);
router.put('/:id/thumbnail', protect, requireSubmittedInstructor, verifyCourseOwnership, requireCourseNotCompleted, thumbnailUpload.single('thumbnail'), courseController.updateCourseThumbnail);
router.put('/:id/overview', protect, requireSubmittedInstructor, verifyCourseOwnership, requireCourseNotCompleted, courseController.updateCourseOverview);
router.post('/:id/questions/:questionId/reply', protect, requireSubmittedInstructor, verifyCourseOwnership, courseController.replyCourseQuestion);
router.delete('/:id', protect, requireSubmittedInstructor, verifyCourseOwnership, requireCourseNotCompleted, courseController.deleteCourse);
router.post('/:id/publish', protect, requireSubmittedInstructor, verifyCourseOwnership, courseController.publishCourse);

// ─── 5. Modules Management ───
router.post('/:id/modules', protect, requireSubmittedInstructor, verifyCourseOwnership, requireCourseNotCompleted, courseController.addModule);
router.put('/:id/modules/:moduleIndex', protect, requireSubmittedInstructor, verifyCourseOwnership, requireCourseNotCompleted, courseController.updateModule);
router.delete('/:id/modules/:moduleIndex', protect, requireSubmittedInstructor, verifyCourseOwnership, requireCourseNotCompleted, courseController.deleteModule);
router.post('/:id/modules/reorder', protect, requireSubmittedInstructor, verifyCourseOwnership, requireCourseNotCompleted, courseController.reorderModules);

// ─── 6. Nested Course Lessons ───
router.get('/:id/lessons', protect, requireSubmittedInstructor, verifyCourseOwnership, courseController.getCourseLessons);
router.post('/:id/lessons', protect, requireSubmittedInstructor, verifyCourseOwnership, requireCourseNotCompleted, courseController.addLesson);
router.get('/:id/lessons/:lessonIndex', protect, requireSubmittedInstructor, verifyCourseOwnership, verifyLessonBelongsToCourse, courseController.getLesson);
router.put('/:id/lessons/:lessonIndex', protect, requireSubmittedInstructor, verifyCourseOwnership, verifyLessonBelongsToCourse, requireCourseNotCompleted, courseController.updateLesson);
router.delete('/:id/lessons/:lessonIndex', protect, requireSubmittedInstructor, verifyCourseOwnership, verifyLessonBelongsToCourse, requireCourseNotCompleted, courseController.deleteLesson);

// ─── 7. Lesson Resources Upload & Management ───
router.get('/:id/resources', protect, requireSubmittedInstructor, verifyCourseOwnership, courseController.getCourseResources);
router.post('/:id/resources', protect, requireSubmittedInstructor, verifyCourseOwnership, requireCourseNotCompleted, courseController.addResource);
router.post('/:id/lessons/:lessonIndex/resources/upload', protect, requireSubmittedInstructor, verifyCourseOwnership, requireCourseNotCompleted, resourceUpload.single('file'), courseController.uploadLessonResource);
router.delete('/:id/lessons/:lessonIndex/resources/:resourceId', protect, requireSubmittedInstructor, verifyCourseOwnership, requireCourseNotCompleted, courseController.deleteLessonResource);
router.get('/:id/resources/:resourceIndex', protect, requireSubmittedInstructor, verifyCourseOwnership, verifyResourceBelongsToCourse, courseController.getResource);
router.put('/:id/resources/:resourceIndex', protect, requireSubmittedInstructor, verifyCourseOwnership, verifyResourceBelongsToCourse, requireCourseNotCompleted, courseController.updateResource);
router.delete('/:id/resources/:resourceIndex', protect, requireSubmittedInstructor, verifyCourseOwnership, verifyResourceBelongsToCourse, requireCourseNotCompleted, courseController.deleteResource);

// ─── 8. Lesson Assessments & Question Authoring ───
router.get('/:id/assessments', protect, requireSubmittedInstructor, verifyCourseOwnership, courseController.getCourseAssessments);
router.post('/:id/assessments', protect, requireSubmittedInstructor, verifyCourseOwnership, requireCourseNotCompleted, courseController.addAssessment);
router.post('/:id/lessons/:lessonIndex/assessments', protect, requireSubmittedInstructor, verifyCourseOwnership, requireCourseNotCompleted, courseController.createLessonAssessment);
router.put('/:id/lessons/:lessonIndex/assessments/:assessmentId', protect, requireSubmittedInstructor, verifyCourseOwnership, requireCourseNotCompleted, courseController.updateLessonAssessment);
router.delete('/:id/lessons/:lessonIndex/assessments/:assessmentId', protect, requireSubmittedInstructor, verifyCourseOwnership, requireCourseNotCompleted, courseController.deleteLessonAssessment);
router.post('/:id/lessons/:lessonIndex/assessments/:assessmentId/publish', protect, requireSubmittedInstructor, verifyCourseOwnership, requireCourseNotCompleted, courseController.publishLessonAssessment);

// ─── 9. Question Authoring ───
router.post('/:id/lessons/:lessonIndex/assessments/:assessmentId/questions', protect, requireSubmittedInstructor, verifyCourseOwnership, requireCourseNotCompleted, courseController.addQuestion);
router.put('/:id/lessons/:lessonIndex/assessments/:assessmentId/questions/:questionId', protect, requireSubmittedInstructor, verifyCourseOwnership, requireCourseNotCompleted, courseController.updateQuestion);
router.delete('/:id/lessons/:lessonIndex/assessments/:assessmentId/questions/:questionId', protect, requireSubmittedInstructor, verifyCourseOwnership, requireCourseNotCompleted, courseController.deleteQuestion);
router.post('/:id/lessons/:lessonIndex/assessments/:assessmentId/questions/reorder', protect, requireSubmittedInstructor, verifyCourseOwnership, requireCourseNotCompleted, courseController.reorderQuestions);

// ─── 10. Instructor Submissions & Auditable Grading ───
router.get('/:id/assessments/:assessmentId/submissions', protect, requireSubmittedInstructor, verifyCourseOwnership, courseController.getAssessmentSubmissions);
router.get('/submissions/:submissionId', protect, requireSubmittedInstructor, courseController.getSubmissionDetails);
router.post('/submissions/:submissionId/grade', protect, requireSubmittedInstructor, courseController.gradeSubmission);

// ─── 11. Course Announcements ───
router.get('/:id/announcements', protect, requireSubmittedInstructor, verifyCourseOwnership, announcementController.getCourseAnnouncements);
router.post('/:id/announcements', protect, requireSubmittedInstructor, verifyCourseOwnership, announcementController.createAnnouncement);
router.put('/:id/announcements/:announcementId', protect, requireSubmittedInstructor, verifyCourseOwnership, announcementController.updateAnnouncement);
router.delete('/:id/announcements/:announcementId', protect, requireSubmittedInstructor, verifyCourseOwnership, announcementController.deleteAnnouncement);
router.patch('/:id/announcements/:announcementId/publish', protect, requireSubmittedInstructor, verifyCourseOwnership, announcementController.togglePublishAnnouncement);
router.get('/:id/learner-announcements', protect, requireLearner, announcementController.getLearnerCourseAnnouncements);

module.exports = router;
