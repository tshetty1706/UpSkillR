const QuizAttempt = require('../model/QuizAttempt');
const AssessmentAttempt = require('../model/AssessmentAttempt');
const Course = require('../model/Course');

const formatReviewEntry = (doc, sourceType) => {
  if (sourceType === 'assessment') {
    return {
      ...doc,
      sourceType: 'assessment',
      assessmentTitle: doc.assessmentTitle || 'Assessment',
      totalScore: doc.obtainedMarks ?? 0,
      maxScore: doc.totalMarks ?? 0,
      gradeResult: doc.resultStatus === 'PASS' ? 'passed' : doc.resultStatus === 'FAIL' ? 'failed' : 'pending',
      status: 'graded',
      appealStatus: doc.appealStatus || 'none',
      auditLog: doc.auditLog || []
    };
  }
  return {
    ...doc,
    sourceType: 'quiz',
    assessmentId: doc.quizId,
    assessmentTitle: doc.quizTitle || 'Quiz',
    appealStatus: doc.appealStatus || 'none',
    auditLog: doc.auditLog || []
  };
};

// Helper to verify instructor owns the course of a quiz or assessment attempt
const verifySubmissionCourseOwner = async (submissionId, userId) => {
  let sourceType = 'assessment';
  let submission = await AssessmentAttempt.findById(submissionId).populate('courseId', 'title instructorId instructor');
  if (!submission) {
    sourceType = 'quiz';
    submission = await QuizAttempt.findById(submissionId).populate('courseId', 'title instructorId instructor');
  }
  if (!submission) {
    const err = new Error('Attempt record not found');
    err.status = 404;
    throw err;
  }
  const uId = userId._id ? userId._id.toString() : (userId.id ? userId.id.toString() : userId.toString());
  const instId = (submission.courseId?.instructorId || submission.courseId?.instructor)?.toString();
  if (instId !== uId) {
    const err = new Error('Access denied: You do not own the course for this assessment');
    err.status = 403;
    throw err;
  }
  return { submission, sourceType };
};

/**
 * GET /api/courses/instructor/assessments-review
 * Review-only surface listing learner quiz & assessment attempts across all instructor courses
 */
exports.getInstructorAssessmentsReview = async (req, res) => {
  try {
    const uId = req.user._id ? req.user._id.toString() : (req.user.id ? req.user.id.toString() : req.user.toString());
    const instructorCourses = await Course.find({
      $or: [{ instructorId: uId }, { instructor: uId }]
    }).select('_id title');
    const courseIds = instructorCourses.map(c => c._id);

    if (courseIds.length === 0) {
      return res.json({
        success: true,
        submissions: [],
        courses: [],
        stats: { total: 0, pendingAppeals: 0, passed: 0, failed: 0 }
      });
    }

    const { courseFilter, statusFilter, appealFilter } = req.query;
    const baseCourseQuery = courseFilter && courseFilter !== 'all'
      ? { courseId: courseFilter }
      : { courseId: { $in: courseIds } };

    const [allQuizDocs, allAssessmentDocs] = await Promise.all([
      QuizAttempt.find({
        ...baseCourseQuery,
        status: { $in: ['submitted', 'graded', 'pending_review'] }
      }).populate('courseId', 'title').lean(),
      AssessmentAttempt.find({
        ...baseCourseQuery,
        submissionStatus: { $in: ['submitted', 'timed_out'] }
      }).populate('courseId', 'title').lean()
    ]);

    const allCombined = [
      ...allAssessmentDocs.map(d => formatReviewEntry(d, 'assessment')),
      ...allQuizDocs.map(d => formatReviewEntry(d, 'quiz'))
    ].sort((a, b) => new Date(b.submittedAt || 0) - new Date(a.submittedAt || 0));

    const filteredSubmissions = allCombined.filter((item) => {
      if (statusFilter && statusFilter !== 'all' && item.gradeResult !== statusFilter) return false;
      if (appealFilter && appealFilter !== 'all' && item.appealStatus !== appealFilter) return false;
      return true;
    });

    // Global stats across all authored courses
    const [statQuizDocs, statAssDocs] = courseFilter && courseFilter !== 'all'
      ? await Promise.all([
          QuizAttempt.find({ courseId: { $in: courseIds }, status: { $in: ['submitted', 'graded', 'pending_review'] } }).select('gradeResult appealStatus').lean(),
          AssessmentAttempt.find({ courseId: { $in: courseIds }, submissionStatus: { $in: ['submitted', 'timed_out'] } }).select('resultStatus appealStatus').lean()
        ])
      : [allQuizDocs, allAssessmentDocs];

    const statEntries = [
      ...statAssDocs.map(d => formatReviewEntry(d, 'assessment')),
      ...statQuizDocs.map(d => formatReviewEntry(d, 'quiz'))
    ];

    const stats = {
      total: statEntries.length,
      pendingAppeals: statEntries.filter(s => s.appealStatus === 'pending').length,
      passed: statEntries.filter(s => s.gradeResult === 'passed').length,
      failed: statEntries.filter(s => s.gradeResult === 'failed').length
    };

    res.json({
      success: true,
      submissions: filteredSubmissions,
      courses: instructorCourses,
      stats
    });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, message: err.message });
  }
};

/**
 * POST /api/courses/instructor/assessments-review/:submissionId/grant-attempt
 */
exports.grantExtraAttempt = async (req, res) => {
  try {
    const { submissionId } = req.params;
    const { reason } = req.body;
    const { submission } = await verifySubmissionCourseOwner(submissionId, req.user);

    submission.extraAttemptsGranted = (submission.extraAttemptsGranted || 0) + 1;
    submission.cooldownUntil = null; // Clear cooldown immediately
    if (!Array.isArray(submission.auditLog)) submission.auditLog = [];

    submission.auditLog.push({
      action: 'grant_extra_attempt',
      performedBy: req.user.fullName || 'Instructor',
      performedByRole: 'instructor',
      reason: reason ? reason.trim() : 'Instructor granted an extra attempt',
      timestamp: new Date()
    });

    await submission.save();
    res.json({ success: true, message: 'Extra attempt granted successfully', submission });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, message: err.message });
  }
};

/**
 * POST /api/courses/instructor/assessments-review/:submissionId/mark-complete
 */
exports.markCompleteManually = async (req, res) => {
  try {
    const { submissionId } = req.params;
    const { reason } = req.body;
    const { submission, sourceType } = await verifySubmissionCourseOwner(submissionId, req.user);

    submission.manuallyMarkedComplete = true;
    if (sourceType === 'assessment') {
      submission.resultStatus = 'PASS';
      submission.submissionStatus = 'submitted';
    } else {
      submission.gradeResult = 'passed';
      submission.status = 'graded';
    }
    if (!Array.isArray(submission.auditLog)) submission.auditLog = [];

    submission.auditLog.push({
      action: 'mark_complete_manually',
      performedBy: req.user.fullName || 'Instructor',
      performedByRole: 'instructor',
      reason: reason ? reason.trim() : 'Manually passed by instructor',
      timestamp: new Date()
    });

    await submission.save();
    res.json({ success: true, message: 'Assessment manually marked complete', submission });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, message: err.message });
  }
};

/**
 * POST /api/courses/instructor/assessments-review/:submissionId/resolve-appeal
 */
exports.resolveAppeal = async (req, res) => {
  try {
    const { submissionId } = req.params;
    const { decision, reason } = req.body;

    if (!['approved', 'rejected'].includes(decision)) {
      return res.status(400).json({ success: false, message: 'Decision must be "approved" or "rejected"' });
    }

    const { submission } = await verifySubmissionCourseOwner(submissionId, req.user);
    submission.appealStatus = decision;

    if (decision === 'approved') {
      submission.extraAttemptsGranted = (submission.extraAttemptsGranted || 0) + 1;
      submission.cooldownUntil = null;
    }
    if (!Array.isArray(submission.auditLog)) submission.auditLog = [];

    submission.auditLog.push({
      action: `appeal_${decision}`,
      performedBy: req.user.fullName || 'Instructor',
      performedByRole: 'instructor',
      reason: reason ? reason.trim() : `Learner appeal ${decision}`,
      timestamp: new Date()
    });

    await submission.save();
    res.json({ success: true, message: `Appeal ${decision} successfully`, submission });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, message: err.message });
  }
};

/**
 * POST /api/courses/instructor/assessments-review/:submissionId/reset-attempts
 */
exports.resetAttempts = async (req, res) => {
  try {
    const { submissionId } = req.params;
    const { reason } = req.body;
    const { submission } = await verifySubmissionCourseOwner(submissionId, req.user);

    submission.cooldownUntil = null;
    submission.extraAttemptsGranted = (submission.extraAttemptsGranted || 0) + 1;
    if (!Array.isArray(submission.auditLog)) submission.auditLog = [];

    submission.auditLog.push({
      action: 'reset_attempts',
      performedBy: req.user.fullName || 'Instructor',
      performedByRole: 'instructor',
      reason: reason ? reason.trim() : 'Attempt counter reset by instructor',
      timestamp: new Date()
    });

    await submission.save();
    res.json({ success: true, message: 'Attempts reset successfully', submission });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, message: err.message });
  }
};
