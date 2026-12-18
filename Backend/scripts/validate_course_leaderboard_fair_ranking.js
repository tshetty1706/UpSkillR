const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const mongoose = require('mongoose');

const Course = require('../model/Course');
const Enrolment = require('../model/Enrolment');
const { Learner } = require('../model/User');
const QuizAttempt = require('../model/QuizAttempt');
const AssessmentAttempt = require('../model/AssessmentAttempt');
const quizController = require('../controller/quizController');
const { calculateCourseLeaderboard } = require('../services/leaderboardService');

function mockRes() {
  const out = { statusCode: 200, body: null };
  out.status = (s) => {
    out.statusCode = s;
    return out;
  };
  out.json = (b) => {
    out.body = b;
    return out;
  };
  return out;
}

async function callCtrl(fn, req) {
  const res = mockRes();
  await fn(req, res);
  return res;
}

async function run() {
  console.log('==================================================================');
  console.log('🧪 UpSkillR — Fair Course Leaderboard (All 15 Acceptance Scenarios)');
  console.log('==================================================================\n');

  let passed = 0;
  let total = 0;
  const assert = (cond, label, detail = '') => {
    total++;
    if (cond) {
      console.log(`✅ [PASS] ${label}`);
      passed++;
    } else {
      console.error(`❌ [FAIL] ${label}${detail ? ' -> ' + detail : ''}`);
    }
  };

  const mongoUrl = process.env.MONGO_URL || process.env.MONGO_URI;
  await mongoose.connect(mongoUrl, { dbName: 'UpSkillr' });

  const suffix = Date.now();
  const courseId = new mongoose.Types.ObjectId();
  const qIds = Array.from({ length: 5 }, () => new mongoose.Types.ObjectId());
  const assId = new mongoose.Types.ObjectId();
  const learnerIds = Array.from({ length: 5 }, () => new mongoose.Types.ObjectId());

  try {
    // 5 learners: L0 (Person 1), L1 (Person 2), L2 (Person 3), L3 (Person 4), L4 (Enrolled only / Tie tests)
    await Learner.insertMany(
      learnerIds.map((id, idx) => ({
        _id: id,
        fullName: `Leaderboard Learner ${idx + 1}`,
        email: `lb_${idx + 1}_${suffix}@example.com`,
        password: 'Password123!',
        role: 'learner'
      }))
    );

    // Course with 5 published quizzes (10, 20, 20, 25, 25 -> 100 total marks) & 1 published assessment (50 marks)
    const quizMarksArr = [10, 20, 20, 25, 25];
    const course = await Course.create({
      _id: courseId,
      title: `Fair Leaderboard Test Course ${suffix}`,
      category: 'Programming',
      skillLevel: 'Beginner',
      status: 'published',
      instructorId: new mongoose.Types.ObjectId(),
      modules: [
        {
          _id: new mongoose.Types.ObjectId(),
          title: 'Module 1',
          state: 'published',
          lessons: qIds.map((qId, idx) => ({
            _id: new mongoose.Types.ObjectId(),
            title: `Quiz Lesson ${idx + 1}`,
            state: 'published',
            items: [
              {
                _id: qId,
                title: `Quiz ${idx + 1}`,
                type: 'quiz',
                state: 'published',
                quiz: {
                  totalMarks: quizMarksArr[idx],
                  questions: [
                    {
                      _id: new mongoose.Types.ObjectId(),
                      questionText: `Q${idx + 1}`,
                      questionType: 'mcq',
                      options: ['A', 'B'],
                      correctAnswerIndex: 0,
                      marks: quizMarksArr[idx]
                    }
                  ]
                }
              }
            ]
          }))
        }
      ],
      courseAssessments: [
        {
          _id: assId,
          title: 'Final Assessment',
          state: 'published',
          durationMinutes: 30,
          passThresholdPercent: 70,
          totalMarks: 50,
          questions: [
            {
              _id: new mongoose.Types.ObjectId(),
              questionText: 'Final Q',
              questionType: 'mcq',
              options: ['A', 'B'],
              correctAnswerIndex: 0,
              marks: 50
            }
          ]
        }
      ]
    });

    await Enrolment.insertMany(
      learnerIds.map((lid, idx) => ({
        learnerId: lid,
        learnerName: `Leaderboard Learner ${idx + 1}`,
        learnerEmail: `lb_${idx + 1}_${suffix}@example.com`,
        courseId: course._id,
        courseTitle: course.title,
        status: 'active'
      }))
    );

    const submitOfficialQuiz = async (learnerIdx, quizIdx, score, submittedAt) => {
      await QuizAttempt.create({
        courseId,
        quizId: qIds[quizIdx],
        quizTitle: `Quiz ${quizIdx + 1}`,
        learnerId: learnerIds[learnerIdx],
        learnerName: `Leaderboard Learner ${learnerIdx + 1}`,
        learnerEmail: `lb_${learnerIdx + 1}_${suffix}@example.com`,
        attemptNumber: 1,
        attemptType: 'OFFICIAL',
        isOfficial: true,
        isFirstAttempt: true,
        status: 'submitted',
        submittedAt,
        totalScore: score,
        maxScore: quizMarksArr[quizIdx],
        percentage: Math.round((score / quizMarksArr[quizIdx]) * 100),
        gradeResult: 'passed'
      });
    };

    const submitOfficialAssessment = async (learnerIdx, obtainedMarks, submittedAt) => {
      await AssessmentAttempt.create({
        learnerId: learnerIds[learnerIdx],
        learnerName: `Leaderboard Learner ${learnerIdx + 1}`,
        learnerEmail: `lb_${learnerIdx + 1}_${suffix}@example.com`,
        courseId,
        assessmentId: assId,
        attemptNumber: 1,
        attemptType: 'OFFICIAL',
        isOfficial: true,
        isFirstAttempt: true,
        startedAt: new Date(submittedAt.getTime() - 60000),
        expiresAt: new Date(submittedAt.getTime() + 600000),
        durationMinutes: 30,
        obtainedMarks,
        totalMarks: 50,
        percentage: Math.round((obtainedMarks / 50) * 100),
        resultStatus: obtainedMarks >= 35 ? 'PASS' : 'FAIL',
        submissionStatus: 'submitted',
        submittedAt
      });
    };

    // Scenario 1 & 15: No learner has attempted anything yet; enrolled learner L0 sees empty leaderboard and ineligible status
    const res1 = await callCtrl(quizController.getCourseLeaderboard, {
      params: { courseId: String(courseId) },
      query: { page: '1', limit: '10' },
      user: { id: String(learnerIds[0]), role: 'learner' }
    });
    assert(
      res1.statusCode === 200 &&
      res1.body.leaderboard.length === 0 &&
      res1.body.totalEligibleParticipants === 0 &&
      res1.body.totalCourseQuizzes === 5 &&
      res1.body.currentUserRank === null &&
      res1.body.currentLearnerStatus?.isEligible === false,
      '1 & 15. No attempts -> empty eligible leaderboard and currentUserRank is null'
    );

    const t0 = new Date(Date.now() - 100000);

    // Scenario 2, 3, 4: Person 1 (L0) attempts Q1 (8/10 = 80%) only; L1 enrolled with 0 attempts
    await submitOfficialQuiz(0, 0, 8, t0);
    const res2 = await calculateCourseLeaderboard({ courseId, currentLearnerId: learnerIds[1] });
    assert(
      res2.leaderboard.length === 1 &&
      res2.leaderboard[0].learnerId === String(learnerIds[0]) &&
      res2.leaderboard[0].quizzesAttempted === 1 &&
      res2.leaderboard[0].totalCourseQuizzes === 5 &&
      res2.leaderboard[0].quizPercentage === 80 &&
      res2.leaderboard[0].hasAttemptedAssessment === false &&
      res2.leaderboard[0].assessmentMarks === null &&
      res2.leaderboard[0].overallPerformance === 80 &&
      res2.currentUserRank === null &&
      res2.currentLearnerStatus.isEligible === false,
      '2, 3, 4. Quiz-only learner (1/5, 8/10 = 80%, Not attempted assessment) visible to unenrolled-attempt peer L1, L1 excluded'
    );

    // Scenario 5: L1 attempts ONLY the assessment (40/50 = 80%)
    await submitOfficialAssessment(1, 40, new Date(t0.getTime() + 1000));
    const res3 = await calculateCourseLeaderboard({ courseId, currentLearnerId: learnerIds[1] });
    assert(
      res3.leaderboard.length === 2 &&
      res3.leaderboard.some(r =>
        r.learnerId === String(learnerIds[1]) &&
        r.quizzesAttempted === 0 &&
        r.hasAttemptedQuiz === false &&
        r.hasAttemptedAssessment === true &&
        r.assessmentMarks === 40 &&
        r.assessmentPercentage === 80 &&
        r.overallPerformance === 80
      ),
      '5. Assessment-only learner appears with 0/5 quizzes, Not attempted quiz score, and 40/50 (80%) assessment score'
    );

    // Scenario 11 (Primary Criterion = Combined Obtained Marks): L1 (40 marks) beats L0 (8 marks) even though both are 80%
    assert(
      res3.leaderboard[0].learnerId === String(learnerIds[1]) &&
      res3.leaderboard[0].overallEarnedMarks === 40 &&
      res3.leaderboard[1].learnerId === String(learnerIds[0]) &&
      res3.leaderboard[1].overallEarnedMarks === 8,
      '11a. Combined obtained marks puts 40 marks above 8 marks when percentages are equal (80%)'
    );

    // Scenario 6 & 9 & 10: L2 (Person 3) attempts 3/5 quizzes (42/50 = 84%, 42 marks), no assessment.
    // Meanwhile L3 (Person 4) attempts all 5/5 quizzes (85/100) + assessment (40/50) -> combined 125/150 (125 marks, 83.33%).
    // Combined Obtained Marks ranking MUST put L3 (125 marks) ABOVE L2 (42 marks)!
    await submitOfficialQuiz(2, 0, 10, new Date(t0.getTime() + 2000));
    await submitOfficialQuiz(2, 1, 16, new Date(t0.getTime() + 3000));
    await submitOfficialQuiz(2, 2, 16, new Date(t0.getTime() + 4000));

    await submitOfficialQuiz(3, 0, 10, new Date(t0.getTime() + 5000));
    await submitOfficialQuiz(3, 1, 15, new Date(t0.getTime() + 6000));
    await submitOfficialQuiz(3, 2, 15, new Date(t0.getTime() + 7000));
    await submitOfficialQuiz(3, 3, 20, new Date(t0.getTime() + 8000));
    await submitOfficialQuiz(3, 4, 25, new Date(t0.getTime() + 9000));
    await submitOfficialAssessment(3, 40, new Date(t0.getTime() + 10000));

    const res4 = await calculateCourseLeaderboard({ courseId, currentLearnerId: learnerIds[2] });
    assert(
      res4.leaderboard.length === 4 &&
      res4.leaderboard[0].learnerId === String(learnerIds[3]) &&
      res4.leaderboard[0].quizzesAttempted === 5 &&
      res4.leaderboard[0].quizMarks === 85 &&
      res4.leaderboard[0].quizTotalPossibleMarks === 100 &&
      res4.leaderboard[0].assessmentMarks === 40 &&
      res4.leaderboard[0].overallEarnedMarks === 125 &&
      res4.leaderboard[0].overallPerformance === 83.33 &&
      res4.leaderboard[1].learnerId === String(learnerIds[2]) &&
      res4.leaderboard[1].quizzesAttempted === 3 &&
      res4.leaderboard[1].quizMarks === 42 &&
      res4.leaderboard[1].quizTotalPossibleMarks === 50 &&
      res4.leaderboard[1].quizPercentage === 84 &&
      res4.leaderboard[1].overallEarnedMarks === 42 &&
      res4.leaderboard[1].overallPerformance === 84,
      '6, 7, 9, 10. Combined Obtained Marks puts 125/150 (125 marks) ahead of 42/50 (42 marks), unattempted never penalized as 0'
    );

    // Scenario 8 & 12: L4 submits Q1 with ZERO marks (0/10 = 0%) -> still eligible! Total participants updates from 4 to 5!
    await submitOfficialQuiz(4, 0, 0, new Date(t0.getTime() + 11000));
    const res5 = await calculateCourseLeaderboard({ courseId, currentLearnerId: learnerIds[4] });
    assert(
      res5.totalEligibleParticipants === 5 &&
      res5.currentUserRank &&
      res5.currentUserRank.rank === 5 &&
      res5.currentUserRank.quizMarks === 0 &&
      res5.currentUserRank.overallPerformance === 0,
      '8 & 12. Genuine 0-mark submission qualifies (Rank #5 of 5) and updates participant counts dynamically'
    );

    // Scenario 14: L0 submits a RETAKE of Q1 with 10/10 -> official score (8/10) and participation (1/5) remain UNCHANGED
    await QuizAttempt.create({
      courseId,
      quizId: qIds[0],
      quizTitle: 'Quiz 1',
      learnerId: learnerIds[0],
      learnerName: 'Leaderboard Learner 1',
      learnerEmail: `lb_1_${suffix}@example.com`,
      attemptNumber: 2,
      attemptType: 'RETAKE',
      isOfficial: false,
      isFirstAttempt: false,
      status: 'submitted',
      submittedAt: new Date(t0.getTime() + 12000),
      totalScore: 10,
      maxScore: 10,
      percentage: 100,
      gradeResult: 'passed'
    });
    const res6 = await calculateCourseLeaderboard({ courseId, currentLearnerId: learnerIds[0] });
    assert(
      res6.currentUserRank.quizzesAttempted === 1 &&
      res6.currentUserRank.quizMarks === 8 &&
      res6.currentUserRank.quizTotalPossibleMarks === 10 &&
      res6.currentUserRank.overallPerformance === 80,
      '14. Retake with higher score (10/10) does NOT overwrite official score (8/10) or add extra quiz attempt'
    );

    // Scenario 13: L0 submits remaining quizzes Q2 (20/20) & Q3 (20/20) -> 48/50 (48 marks) -> L0 jumps above L2 (42 marks) to Rank #2 behind L3 (125 marks)!
    await submitOfficialQuiz(0, 1, 20, new Date(t0.getTime() + 13000));
    await submitOfficialQuiz(0, 2, 20, new Date(t0.getTime() + 14000));
    const res7 = await calculateCourseLeaderboard({ courseId, currentLearnerId: learnerIds[2] });
    assert(
      res7.leaderboard[0].learnerId === String(learnerIds[3]) &&
      res7.leaderboard[0].overallEarnedMarks === 125 &&
      res7.leaderboard[1].learnerId === String(learnerIds[0]) &&
      res7.leaderboard[1].overallEarnedMarks === 48 &&
      res7.currentUserRank.rank === 3,
      '13. Improving combined marks (8 -> 48) moves L0 above L2 (42) and L1 (40), behind L3 (125)'
    );

    // Scenario 16: Direct Combined Quiz + Assessment weighting verification
    // L4 had 0/10 quiz -> add 2nd quiz 10/10? Even cleaner: test L1 (0 quizzes, 40/50 ass = 80%) vs L3 (85/100 + 40/50 = 125/150 = 83.33%):
    // L3 (83.33%) outranks L1 (80%) because combined marks 125/150 > 40/50!
    // Also verify practice assessment RETAKE on L3 with 50/50 does NOT change L3's official 40/50 assessment score (125/150 = 83.33%)
    await AssessmentAttempt.create({
      learnerId: learnerIds[3],
      learnerName: 'Leaderboard Learner 4',
      learnerEmail: `lb_4_${suffix}@example.com`,
      courseId,
      assessmentId: assId,
      attemptNumber: 2,
      attemptType: 'RETAKE',
      isOfficial: false,
      isFirstAttempt: false,
      startedAt: new Date(t0.getTime() + 15000),
      expiresAt: new Date(t0.getTime() + 615000),
      durationMinutes: 30,
      obtainedMarks: 50,
      totalMarks: 50,
      percentage: 100,
      resultStatus: 'PASS',
      submissionStatus: 'submitted',
      submittedAt: new Date(t0.getTime() + 16000)
    });
    const res8 = await calculateCourseLeaderboard({ courseId, currentLearnerId: learnerIds[3] });
    assert(
      res8.currentUserRank.overallEarnedMarks === 125 &&
      res8.currentUserRank.overallPossibleMarks === 150 &&
      res8.currentUserRank.overallPerformance === 83.33 &&
      res8.currentUserRank.assessmentMarks === 40,
      '16. Combined Quiz + Assessment score (125/150 = 83.33%) unaffected by assessment practice retake (50/50)'
    );

    // Scenario 17: Admin role receives identical combined rankings through getCourseLeaderboard controller
    const adminRes = await callCtrl(quizController.getCourseLeaderboard, {
      params: { courseId: String(courseId) },
      query: { page: '1', limit: '10' },
      user: { id: 'admin', role: 'admin' }
    });
    assert(
      adminRes.statusCode === 200 &&
      adminRes.body.leaderboard.length === res8.leaderboard.length &&
      adminRes.body.leaderboard[0].rank === 1 &&
      adminRes.body.leaderboard[0].overallEarnedMarks === 125 &&
      adminRes.body.leaderboard[0].overallPerformance === 83.33,
      '17. Admin endpoint returns identical combined Quiz + Assessment ranks'
    );

    console.log(`\n================================================================`);
    console.log(`🎯 Result: ${passed}/${total} assertions passed`);
    console.log(`================================================================`);

    if (passed !== total) {
      process.exitCode = 1;
    }
  } finally {
    await AssessmentAttempt.deleteMany({ courseId });
    await QuizAttempt.deleteMany({ courseId });
    await Enrolment.deleteMany({ courseId });
    await Course.deleteOne({ _id: courseId });
    await Learner.deleteMany({ _id: { $in: learnerIds } });
    await mongoose.disconnect();
  }
}

run().catch((err) => {
  console.error('❌ Leaderboard Validation Error:', err);
  process.exit(1);
});
