/**
 * Automated Data-Exposure / Leak Test
 *
 * Verifies API responses (as learner, instructor, admin) never expose:
 *   - deleteAccount*, otp*, resetPassword*, passwordChangedAt, deletionStatus, __v, googleId, githubId, password
 *   - learnerId inside other users' leaderboard rows
 *   - a "token" field outside login/OAuth-completion responses
 *
 * Usage: node scripts/test_data_exposure.js
 */
require('dotenv').config();
const mongoose = require('mongoose');
const authController = require('../controller/authController');
const quizController = require('../controller/quizController');
const learnerAssessmentController = require('../controller/learnerAssessmentController');
const adminContestController = require('../controller/adminContestController');
const courseController = require('../controller/courseController');
const reviewController = require('../controller/reviewController');
const { Learner, Instructor } = require('../model/User');
const InstructorApplication = require('../model/InstructorApplication');
const Course = require('../model/Course');
const Enrolment = require('../model/Enrolment');
const WeeklyContest = require('../model/WeeklyContest');
const ContestResult = require('../model/ContestResult');

const FORBIDDEN_KEY_PATTERNS = [
  /^deleteAccount/i,
  /^otp/i,
  /^resetPassword/i,
  /^verificationOtp$/i,
  /^passwordChangedAt$/i,
  /^deletionStatus$/i,
  /^__v$/,
  /^googleId$/i,
  /^githubId$/i,
  /^password$/i,
  /^muxAssetId$/i,
  /^muxPlaybackId$/i,
  /^muxSignedPlaybackId$/i,
  /^muxPublicPlaybackId$/i,
  /^uploadId$/i,
  /^cloudinaryPublicId$/i,
  /^thumbnail_public_id$/i,
  /^avatarPublicId$/i,
  /^certificatePublicId$/i
];

const mockRes = () => {
  const out = { statusCode: 200, body: null };
  return {
    out,
    set() { return this; },
    setHeader() { return this; },
    status(code) { out.statusCode = code; return this; },
    json(data) { out.body = data; return this; }
  };
};

function scanForForbiddenKeys(obj, pathStr = '$', findings = [], opts = {}) {
  if (!obj || typeof obj !== 'object') return findings;
  if (Array.isArray(obj)) {
    obj.forEach((item, idx) => scanForForbiddenKeys(item, `${pathStr}[${idx}]`, findings, opts));
    return findings;
  }

  for (const [key, val] of Object.entries(obj)) {
    const curPath = `${pathStr}.${key}`;
    for (const pat of FORBIDDEN_KEY_PATTERNS) {
      if (pat.test(key)) {
        findings.push(`Forbidden key "${key}" at ${curPath}`);
      }
    }
    if (key === 'token' && !opts.allowToken) {
      findings.push(`Unexpected "token" field at ${curPath}`);
    }
    if (key === 'learnerId' && opts.forbidOtherLearnerId && obj.isCurrentUser === false) {
      findings.push(`Exposed other user's "learnerId" at ${curPath}`);
    }
    if (opts.forbidPeerIds && ['learnerId', 'userId', 'applicationId', 'instructorId'].includes(key)) {
      findings.push(`Exposed peer/internal ID "${key}" at ${curPath}`);
    }
    if (val && typeof val === 'object') {
      scanForForbiddenKeys(val, curPath, findings, opts);
    }
  }
  return findings;
}

async function run() {
  await mongoose.connect(process.env.MONGO_URL, { dbName: 'UpSkillr', serverSelectionTimeoutMS: 10000 });
  const failures = [];
  const samples = {};

  const learner = await Learner.findOne({}).lean();
  const instructor = await Instructor.findOne({}).lean();
  const appDoc = await InstructorApplication.findOne({ instructorId: instructor?._id }).lean()
    || await InstructorApplication.findOne({}).lean();
  const enrolment = await Enrolment.findOne({}).lean();
  const course = await Course.findById(enrolment?.courseId).lean() || await Course.findOne({ status: 'published' }).lean();

  // 1. GET /api/auth/me (learner)
  if (learner) {
    const req = { user: { id: String(learner._id), role: 'learner', email: learner.email }, token: 'fake-jwt-for-test' };
    const res = mockRes();
    await authController.getCurrentUser(req, res);
    samples.meLearner = res.out.body;
    const f = scanForForbiddenKeys(res.out.body, 'me(learner)', [], { allowToken: false });
    if (f.length) failures.push({ endpoint: 'GET /api/auth/me (learner)', issues: f });
  }

  // 2. GET /api/auth/me (instructor)
  if (appDoc || instructor) {
    const instId = String(appDoc?._id || instructor?._id);
    const req = { user: { id: instId, role: 'instructor', email: appDoc?.email || '' }, token: 'fake-jwt-for-test' };
    const res = mockRes();
    await authController.getCurrentUser(req, res);
    const f = scanForForbiddenKeys(res.out.body, 'me(instructor)', [], { allowToken: false });
    if (f.length) failures.push({ endpoint: 'GET /api/auth/me (instructor)', issues: f });
  }

  // 3. GET /api/auth/me (admin)
  {
    const req = {
      user: { id: 'admin', role: 'admin', email: (process.env.ADMIN_EMAIL || 'admin@test.local').toLowerCase(), fullName: 'Administrator', username: 'UpskillrAdmin', isVerified: true },
      token: 'fake-jwt-for-test'
    };
    const res = mockRes();
    await authController.getCurrentUser(req, res);
    const f = scanForForbiddenKeys(res.out.body, 'me(admin)', [], { allowToken: false });
    if (f.length) failures.push({ endpoint: 'GET /api/auth/me (admin)', issues: f });
  }

  // 4. GET /api/courses/:courseId/course-leaderboard
  if (course && learner) {
    const req = {
      params: { courseId: String(course._id) },
      query: { page: '1', limit: '10' },
      user: { id: String(learner._id), role: 'learner' }
    };
    const res = mockRes();
    await quizController.getCourseLeaderboard(req, res);
    samples.courseLeaderboardRow = res.out.body?.leaderboard?.[0] || null;
    const f = scanForForbiddenKeys(res.out.body, 'courseLeaderboard', [], { forbidOtherLearnerId: true });
    if (f.length) failures.push({ endpoint: 'GET /api/courses/:courseId/course-leaderboard', issues: f });
    // Also check if duplicate/internal fields exist
    const row = res.out.body?.leaderboard?.[0];
    if (row) {
      const dupKeys = ['combinedMarks', 'combinedEarnedMarks', 'combinedMaxMarks', 'combinedTotalPossibleMarks', 'totalMarks', 'finalRank', 'lastSubmittedAt', 'totalTimeTakenSeconds', 'timeTakenSeconds'].filter((k) => k in row);
      if (dupKeys.length) {
        failures.push({ endpoint: 'GET /api/courses/:courseId/course-leaderboard (duplicate/internal fields)', issues: dupKeys.map((k) => `Unexpected field "${k}"`) });
      }
    }
  }

  // 5. GET /api/courses/:courseId/questions (Q&A)
  if (course) {
    const req = { params: { id: String(course._id) }, query: {} };
    const res = mockRes();
    await courseController.getCourseQuestions(req, res);
    const f = scanForForbiddenKeys(res.out.body, 'questions', [], { forbidPeerIds: true });
    if (f.length) failures.push({ endpoint: 'GET /api/courses/:id/questions', issues: f });
  }

  // 6. GET /api/courses/:courseId/reviews
  if (course) {
    const req = { params: { courseId: String(course._id) }, query: {} };
    const res = mockRes();
    await reviewController.getCourseReviews(req, res);
    const f = scanForForbiddenKeys(res.out.body, 'reviews', [], { forbidPeerIds: true });
    if (f.length) failures.push({ endpoint: 'GET /api/courses/:courseId/reviews', issues: f });
  }

  // 6b. Public catalog & overview & learner learning payload
  {
    const pubReq = { query: {} };
    const pubRes = mockRes();
    await courseController.getPublishedCourses(pubReq, pubRes);
    const f = scanForForbiddenKeys(pubRes.out.body, 'publishedCourses', [], { forbidPeerIds: true });
    if (f.length) failures.push({ endpoint: 'GET /api/courses/published', issues: f });
  }
  if (course) {
    const ovReq = { params: { id: String(course._id) }, headers: {}, socket: { remoteAddress: '127.0.0.1' } };
    const ovRes = mockRes();
    await courseController.getPublicCourseOverview(ovReq, ovRes);
    const f = scanForForbiddenKeys(ovRes.out.body, 'publicOverview', [], { forbidPeerIds: true });
    if (f.length) failures.push({ endpoint: 'GET /api/courses/public/:id/overview', issues: f });
  }
  if (enrolment) {
    const learnReq = { params: { courseId: String(enrolment.courseId) }, query: {}, user: { id: String(enrolment.learnerId), role: 'learner' } };
    const learnRes = mockRes();
    await courseController.getEnrolledCourseLearning(learnReq, learnRes);
    const f = scanForForbiddenKeys(learnRes.out.body, 'learning', [], { forbidPeerIds: true });
    if (f.length) failures.push({ endpoint: 'GET /api/courses/:courseId/learning', issues: f });
  }

  // 7. Weekly contest leaderboard (if a contest exists)
  const contestResult = await ContestResult.findOne({}).lean();
  if (contestResult && learner) {
    const req = {
      params: { contestId: String(contestResult.contestId) },
      query: { page: '1', limit: '10' },
      user: { id: String(learner._id), role: 'learner' }
    };
    const res = mockRes();
    await adminContestController.getLearnerContestLeaderboard(req, res);
    const f = scanForForbiddenKeys(res.out.body, 'contestLeaderboard', [], { forbidOtherLearnerId: true });
    if (f.length) failures.push({ endpoint: 'GET /api/learners/me/weekly-contests/:contestId/leaderboard', issues: f });
  }

  // 8. Admin users & courses check
  const adminController = require('../controller/adminController');
  {
    const req = { query: { page: '1', limit: '5' }, user: { id: 'admin', role: 'admin' } };
    const res = mockRes();
    await adminController.getUsers(req, res);
    const f = scanForForbiddenKeys(res.out.body, 'adminUsers', []);
    if (f.length) failures.push({ endpoint: 'GET /api/admin/users', issues: f });
  }

  console.log('\n=== SAMPLES ===');
  if (samples.meLearner?.user) {
    console.log('ME_LEARNER_KEYS:', Object.keys(samples.meLearner.user));
    console.log('ME_LEARNER_HAS_TOKEN:', 'token' in samples.meLearner);
  }
  if (samples.courseLeaderboardRow) {
    console.log('LEADERBOARD_ROW_KEYS:', Object.keys(samples.courseLeaderboardRow));
  }

  console.log('\n=== LEAK TEST RESULT ===');
  if (failures.length === 0) {
    console.log('PASS: 0 data-exposure issues found across all tested endpoints!');
    await mongoose.disconnect();
    process.exit(0);
  } else {
    console.error(`FAIL: Found ${failures.length} endpoint(s) with data-exposure issues:\n`);
    for (const item of failures) {
      console.error(`  - ${item.endpoint} (${item.issues.length} issue(s)):`);
      item.issues.slice(0, 12).forEach((iss) => console.error(`      * ${iss}`));
      if (item.issues.length > 12) console.error(`      * ... and ${item.issues.length - 12} more`);
    }
    await mongoose.disconnect();
    process.exit(1);
  }
}

run().catch(async (err) => {
  console.error('Leak test fatal error:', err.message);
  try { await mongoose.disconnect(); } catch (_) {}
  process.exit(1);
});
