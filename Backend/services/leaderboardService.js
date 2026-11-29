const Course = require('../model/Course');
const Enrolment = require('../model/Enrolment');
const Learner = require('../model/Learner');
const QuizAttempt = require('../model/QuizAttempt');
const AssessmentAttempt = require('../model/AssessmentAttempt');

const OFFICIAL_METHODOLOGY_TEXT =
  'Rankings use normalized percentage performance across the official first submitted attempts of quizzes and assessments you have attempted. Unattempted quizzes or assessments are excluded from your denominator, and practice retakes never alter official standings.';

const roundPercentage = (value) => {
  if (typeof value !== 'number' || Number.isNaN(value)) return 0;
  return Math.round(value * 10) / 10;
};

/**
 * Collects ONLY module/lesson quizzes inside a course (strictly excluding courseAssessments
 * and explicitly drafted/archived items).
 */
function findCourseQuizzesOnly(course) {
  const quizzes = [];
  const seenIds = new Set();
  if (!course) return quizzes;

  const isDraftOrArchived = (obj) => {
    const st = String(obj?.state || obj?.status || '').trim().toLowerCase();
    return st === 'draft' || st === 'archived';
  };

  for (let mIdx = 0; mIdx < (course.modules || []).length; mIdx++) {
    const mod = course.modules[mIdx];
    if (isDraftOrArchived(mod)) continue;

    for (let lIdx = 0; lIdx < (mod.lessons || []).length; lIdx++) {
      const les = mod.lessons[lIdx];
      if (isDraftOrArchived(les)) continue;

      const items = les.items || les.contentItems || [];
      for (let iIdx = 0; iIdx < items.length; iIdx++) {
        const it = items[iIdx];
        if (isDraftOrArchived(it)) continue;

        const rawType = String(it.type || '').trim().toLowerCase();
        const hasQuizData = it.quiz || (Array.isArray(it.questions) && it.questions.length > 0);
        const isQuiz = rawType === 'quiz' || rawType.includes('quiz') || hasQuizData;
        if (isQuiz && !seenIds.has(String(it._id))) {
          seenIds.add(String(it._id));
          const questions = it.quiz?.questions || it.questions || [];
          const qMarks = Number(it.quiz?.totalMarks) > 0
            ? Number(it.quiz.totalMarks)
            : questions.reduce((s, q) => s + (Number(q.marks) || 1), 0) || questions.length || 10;
          quizzes.push({
            id: it._id,
            title: it.title || les.title || 'Lesson Quiz',
            moduleTitle: mod.title || `Module ${mIdx + 1}`,
            lessonTitle: les.title || `Lesson ${lIdx + 1}`,
            totalMarks: qMarks
          });
        }
      }

      const lesType = String(les.type || '').trim().toLowerCase();
      if ((lesType === 'quiz' || lesType.includes('quiz')) && !seenIds.has(String(les._id))) {
        seenIds.add(String(les._id));
        quizzes.push({
          id: les._id,
          title: les.title || 'Lesson Quiz',
          moduleTitle: mod.title || `Module ${mIdx + 1}`,
          lessonTitle: les.title || `Lesson ${lIdx + 1}`,
          totalMarks: 10
        });
      }
    }
  }

  return quizzes;
}

/**
 * Single centralized service calculating the course leaderboard:
 * - Eligible learners: ONLY learners who have submitted at least one official quiz or assessment attempt.
 * - Normalized Performance % = (Earned marks across attempted components / Possible marks across attempted components) * 100.
 * - Unattempted components are excluded from both numerator and denominator.
 * - Tie-breakers:
 *   1. Higher Overall Performance %
 *   2. Higher Quizzes Attempted count (participation/completion)
 *   3. Higher Assessment Performance % (when attempted)
 *   4. Higher Total Earned Marks across attempted components
 *   5. Earliest Official Completion Timestamp
 *   6. Deterministic Display Name / Learner ID
 */
async function calculateCourseLeaderboard({
  courseId,
  currentLearnerId = null,
  page = 1,
  limit = 10
}) {
  const course = await Course.findById(courseId).lean();
  if (!course) {
    const err = new Error('Course not found.');
    err.status = 404;
    throw err;
  }

  const courseQuizzes = findCourseQuizzesOnly(course);
  const quizMetaMap = new Map(courseQuizzes.map(q => [String(q.id), q]));
  const quizIdsSet = new Set(quizMetaMap.keys());
  const totalCourseQuizzes = courseQuizzes.length;

  const publishedAssessments = (course.courseAssessments || []).filter(a => a.state === 'published');
  const assessmentMetaMap = new Map(
    publishedAssessments.map((a) => {
      const qs = Array.isArray(a.questions) ? a.questions : [];
      const aTotal = qs.length > 0
        ? qs.reduce((sum, q) => sum + (Number(q.marks) > 0 ? Number(q.marks) : 1), 0)
        : (Number(a.totalMarks) > 0 ? Number(a.totalMarks) : 0);
      return [String(a._id), { ...a, totalMarks: aTotal }];
    })
  );
  const assessmentIdsSet = new Set(assessmentMetaMap.keys());
  const totalCourseAssessments = publishedAssessments.length;

  // Fetch all enrolled learners + anyone with submitted attempts in this course
  const enrolments = await Enrolment.find({ courseId: course._id }).select('learnerId').lean();
  const enrolledLearnerIdsSet = new Set(enrolments.map(e => String(e.learnerId)));

  const currentUserIdStr = currentLearnerId ? String(currentLearnerId) : null;
  const isCurrentUserEnrolled = Boolean(currentUserIdStr && enrolledLearnerIdsSet.has(currentUserIdStr));

  // 1. Official Quiz Marks: 1st submitted official attempt per unique module/lesson quiz from quiz_attempts
  const quizSubmissions = await QuizAttempt.find({
    courseId: course._id,
    status: { $in: ['submitted', 'graded'] }
  })
    .sort({ isOfficial: -1, attemptNumber: 1, submittedAt: 1, createdAt: 1 })
    .lean();

  const learnerFirstQuizMap = new Map();
  const attemptParticipantIdsSet = new Set();

  for (const sub of quizSubmissions) {
    const lid = String(sub.learnerId);
    const qid = String(sub.quizId);

    // Exclude milestone courseAssessments and unmapped quizzes
    if (assessmentIdsSet.has(qid) || !quizIdsSet.has(qid)) {
      continue;
    }

    // Explicitly skip retakes so they never substitute or inflate official participation
    if (sub.attemptType === 'RETAKE' && !sub.isOfficial) {
      continue;
    }

    if (!learnerFirstQuizMap.has(lid)) {
      learnerFirstQuizMap.set(lid, new Map());
    }
    const qMap = learnerFirstQuizMap.get(lid);

    if (!qMap.has(qid)) {
      qMap.set(qid, sub);
      attemptParticipantIdsSet.add(lid);
    } else {
      const existing = qMap.get(qid);
      const existingIsOff = Boolean(existing.isOfficial || existing.attemptType === 'OFFICIAL');
      const currIsOff = Boolean(sub.isOfficial || sub.attemptType === 'OFFICIAL');
      if (currIsOff && !existingIsOff) {
        qMap.set(qid, sub);
      }
    }
  }

  // 2. Official Assessment Marks: single official submitted attempt per course assessment from assessment_attempts
  const officialAssessments = await AssessmentAttempt.find({
    courseId: course._id,
    submissionStatus: { $in: ['submitted', 'timed_out'] },
    $or: [{ isOfficial: true }, { attemptType: 'OFFICIAL' }]
  })
    .sort({ isOfficial: -1, attemptNumber: 1, submittedAt: 1 })
    .lean();

  const learnerOfficialAssessmentMap = new Map();
  for (const off of officialAssessments) {
    const lid = String(off.learnerId);
    const aid = String(off.assessmentId);
    if (!assessmentIdsSet.has(aid)) continue;

    if (!learnerOfficialAssessmentMap.has(lid)) {
      learnerOfficialAssessmentMap.set(lid, new Map());
    }
    const aMap = learnerOfficialAssessmentMap.get(lid);
    if (!aMap.has(aid)) {
      aMap.set(aid, off);
      attemptParticipantIdsSet.add(lid);
    }
  }

  // Public display info only for learners with valid attempts (exclude deleted accounts & non-learners)
  const candidateParticipantIds = Array.from(attemptParticipantIdsSet);
  const learners = candidateParticipantIds.length > 0
    ? await Learner.find({ _id: { $in: candidateParticipantIds } })
        .select('_id fullName name avatar profilePicture')
        .lean()
    : [];
  const learnerMap = new Map(learners.map(l => [String(l._id), l]));

  // 3. Build eligible leaderboard entries (must have >= 1 official quiz or assessment submission)
  const leaderboardList = [];

  for (const lid of candidateParticipantIds) {
    const learner = learnerMap.get(lid);
    if (!learner) continue;

    const displayName = learner.fullName || learner.name || 'Learner';
    const avatar = learner.avatar || learner.profilePicture || '';
    const isCurrentUser = Boolean(currentUserIdStr && lid === currentUserIdStr);

    let quizMarks = 0;
    let quizTotalPossibleMarks = 0;
    let quizzesAttempted = 0;
    let lastSubmittedAt = null;

    const qMap = learnerFirstQuizMap.get(lid);
    if (qMap && qMap.size > 0) {
      for (const [qid, attempt] of qMap.entries()) {
        const meta = quizMetaMap.get(qid);
        const earned = Math.max(0, Number(attempt.totalScore) || 0);
        const maxPossible = Number(attempt.maxScore) > 0
          ? Number(attempt.maxScore)
          : (Number(meta?.totalMarks) || 0);

        quizMarks += earned;
        quizTotalPossibleMarks += maxPossible;
        quizzesAttempted += 1;

        if (attempt.submittedAt) {
          const dt = new Date(attempt.submittedAt);
          if (!lastSubmittedAt || dt > new Date(lastSubmittedAt)) {
            lastSubmittedAt = attempt.submittedAt;
          }
        }
      }
    }

    let assessmentEarnedMarks = 0;
    let assessmentTotalPossibleMarks = 0;
    let assessmentsAttempted = 0;

    const aMap = learnerOfficialAssessmentMap.get(lid);
    if (aMap && aMap.size > 0) {
      for (const [aid, off] of aMap.entries()) {
        const meta = assessmentMetaMap.get(aid);
        const earned = Math.max(0, Number(off.obtainedMarks) || 0);
        const maxPossible = Number(off.totalMarks) > 0
          ? Number(off.totalMarks)
          : (Number(meta?.totalMarks) || 0);

        assessmentEarnedMarks += earned;
        assessmentTotalPossibleMarks += maxPossible;
        assessmentsAttempted += 1;

        if (off.submittedAt) {
          const dt = new Date(off.submittedAt);
          if (!lastSubmittedAt || dt > new Date(lastSubmittedAt)) {
            lastSubmittedAt = off.submittedAt;
          }
        }
      }
    }

    // Double-check eligibility guard
    if (quizzesAttempted === 0 && assessmentsAttempted === 0) {
      continue;
    }

    const hasAttemptedQuiz = quizzesAttempted > 0;
    const hasAttemptedAssessment = assessmentsAttempted > 0;

    const quizPercentageExact = hasAttemptedQuiz && quizTotalPossibleMarks > 0
      ? (quizMarks / quizTotalPossibleMarks) * 100
      : (hasAttemptedQuiz ? 0 : null);
    const quizPercentage = quizPercentageExact !== null ? roundPercentage(quizPercentageExact) : null;

    const assessmentPercentageExact = hasAttemptedAssessment && assessmentTotalPossibleMarks > 0
      ? (assessmentEarnedMarks / assessmentTotalPossibleMarks) * 100
      : (hasAttemptedAssessment ? 0 : null);
    const assessmentPercentage = assessmentPercentageExact !== null
      ? roundPercentage(assessmentPercentageExact)
      : null;

    // Normalized Overall Performance across ONLY attempted components
    const overallEarnedMarks = quizMarks + (hasAttemptedAssessment ? assessmentEarnedMarks : 0);
    const overallPossibleMarks = quizTotalPossibleMarks + (hasAttemptedAssessment ? assessmentTotalPossibleMarks : 0);
    const overallPerformanceExact = overallPossibleMarks > 0
      ? (overallEarnedMarks / overallPossibleMarks) * 100
      : 0;
    const overallPerformance = roundPercentage(overallPerformanceExact);

    leaderboardList.push({
      learnerId: lid,
      displayName,
      avatar,
      hasAttemptedQuiz,
      quizzesAttempted,
      totalCourseQuizzes,
      quizMarks,
      quizTotalPossibleMarks,
      quizPercentage,
      hasAttemptedAssessment,
      assessmentsAttempted,
      totalCourseAssessments,
      assessmentMarks: hasAttemptedAssessment ? assessmentEarnedMarks : null,
      assessmentTotalPossibleMarks: hasAttemptedAssessment ? assessmentTotalPossibleMarks : 0,
      assessmentPercentage,
      totalMarks: overallEarnedMarks,
      overallEarnedMarks,
      overallPossibleMarks,
      overallPerformance,
      _overallExact: overallPerformanceExact,
      _assessmentPctExact: hasAttemptedAssessment ? assessmentPercentageExact : -1,
      lastSubmittedAt,
      isCurrentUser
    });
  }

  // 4. Fair & Deterministic Global Ranking:
  //    Rule 1: Highest Normalized Overall Performance % (DESC)
  //    Rule 2: Most Quizzes Attempted (DESC)
  //    Rule 3: Highest Assessment Performance % where applicable (DESC)
  //    Rule 4: Highest Total Earned Marks across attempted components (DESC)
  //    Rule 5: Earliest Official Completion Timestamp (ASC)
  //    Rule 6: Display Name (ASC) + Learner ID (ASC)
  leaderboardList.sort((a, b) => {
    const perfDiff = b._overallExact - a._overallExact;
    if (Math.abs(perfDiff) > 1e-9) {
      return perfDiff;
    }

    if (b.quizzesAttempted !== a.quizzesAttempted) {
      return b.quizzesAttempted - a.quizzesAttempted;
    }

    const assessDiff = b._assessmentPctExact - a._assessmentPctExact;
    if (Math.abs(assessDiff) > 1e-9) {
      return assessDiff;
    }

    if (b.overallEarnedMarks !== a.overallEarnedMarks) {
      return b.overallEarnedMarks - a.overallEarnedMarks;
    }

    if (a.lastSubmittedAt && b.lastSubmittedAt) {
      const timeDiff = new Date(a.lastSubmittedAt).getTime() - new Date(b.lastSubmittedAt).getTime();
      if (timeDiff !== 0) return timeDiff;
    } else if (a.lastSubmittedAt && !b.lastSubmittedAt) {
      return -1;
    } else if (!a.lastSubmittedAt && b.lastSubmittedAt) {
      return 1;
    }

    const nameDiff = a.displayName.localeCompare(b.displayName);
    if (nameDiff !== 0) return nameDiff;
    return a.learnerId.localeCompare(b.learnerId);
  });

  // Assign dense/sequential positions & clean internal sort keys
  leaderboardList.forEach((entry, idx) => {
    entry.rank = idx + 1;
    delete entry._overallExact;
    delete entry._assessmentPctExact;
  });

  // 5. Server-side pagination over ELIGIBLE learners only
  const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 50);
  const totalEligibleParticipants = leaderboardList.length;
  const totalEnrolled = enrolledLearnerIdsSet.size;
  const totalPages = Math.max(1, Math.ceil(totalEligibleParticipants / safeLimit));
  const safePage = Math.min(Math.max(parseInt(page, 10) || 1, 1), totalPages);
  const startIdx = (safePage - 1) * safeLimit;
  const paginatedRows = leaderboardList.slice(startIdx, startIdx + safeLimit);

  const currentUserEntry = leaderboardList.find(e => e.isCurrentUser) || null;
  const currentUserPage = currentUserEntry ? Math.ceil(currentUserEntry.rank / safeLimit) : 1;

  return {
    courseTitle: course.title,
    totalEnrolled,
    totalLearners: totalEligibleParticipants,
    totalEligibleParticipants,
    totalAttemptedParticipants: totalEligibleParticipants,
    totalCourseQuizzes,
    totalCourseAssessments,
    methodology: OFFICIAL_METHODOLOGY_TEXT,
    assessmentStatus: 'active',
    pagination: {
      currentPage: safePage,
      limit: safeLimit,
      totalLearners: totalEligibleParticipants,
      totalPages,
      hasPrevPage: safePage > 1,
      hasNextPage: safePage < totalPages
    },
    leaderboard: paginatedRows,
    currentLearnerStatus: {
      isEnrolled: isCurrentUserEnrolled,
      isEligible: Boolean(currentUserEntry),
      totalEligibleParticipants
    },
    currentUserRank: currentUserEntry ? {
      rank: currentUserEntry.rank,
      page: currentUserPage,
      totalLearners: totalEligibleParticipants,
      totalEligibleParticipants,
      displayName: currentUserEntry.displayName,
      hasAttemptedQuiz: currentUserEntry.hasAttemptedQuiz,
      quizzesAttempted: currentUserEntry.quizzesAttempted,
      totalCourseQuizzes,
      quizMarks: currentUserEntry.quizMarks,
      quizTotalPossibleMarks: currentUserEntry.quizTotalPossibleMarks,
      quizPercentage: currentUserEntry.quizPercentage,
      hasAttemptedAssessment: currentUserEntry.hasAttemptedAssessment,
      assessmentsAttempted: currentUserEntry.assessmentsAttempted,
      totalCourseAssessments,
      assessmentMarks: currentUserEntry.assessmentMarks,
      assessmentTotalPossibleMarks: currentUserEntry.assessmentTotalPossibleMarks,
      assessmentPercentage: currentUserEntry.assessmentPercentage,
      totalMarks: currentUserEntry.totalMarks,
      overallEarnedMarks: currentUserEntry.overallEarnedMarks,
      overallPossibleMarks: currentUserEntry.overallPossibleMarks,
      overallPerformance: currentUserEntry.overallPerformance
    } : null
  };
}

module.exports = {
  OFFICIAL_METHODOLOGY_TEXT,
  findCourseQuizzesOnly,
  calculateCourseLeaderboard
};
