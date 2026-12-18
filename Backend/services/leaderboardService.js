const Course = require('../model/Course');
const Enrolment = require('../model/Enrolment');
const Learner = require('../model/Learner');
const QuizAttempt = require('../model/QuizAttempt');
const AssessmentAttempt = require('../model/AssessmentAttempt');
const {
  resolveServerTimeTakenSeconds,
  resolveSubmittedTimestampMs,
  rankEntriesSequentially,
  paginateRankedEntries
} = require('../utils/rankingUtils');

const OFFICIAL_METHODOLOGY_TEXT =
  'Course rankings are based on combined official marks obtained across all attempted quizzes and assessments (Quiz Marks + Assessment Marks). Practice retakes never alter official scores, unattempted components are excluded, and equal total marks break by lower total time taken, then earliest submission.';

const roundPercentage = (value) => {
  if (typeof value !== 'number' || Number.isNaN(value)) return 0;
  return Math.round(value * 100) / 100;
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
 * - Primary ranking criterion: Higher Combined Official Marks Obtained (Quiz Marks + Assessment Marks).
 * - Unattempted components contribute 0 marks and are excluded from overallPossibleMarks denominator.
 * - Tie-breakers:
 *   1. Higher Combined Obtained Marks (overallEarnedMarks DESC)
 *   2. Lower Total Time Taken in seconds (totalTimeTakenSeconds ASC)
 *   3. Earliest Authoritative Submission Timestamp (_submittedMs ASC)
 *   4. Deterministic Learner ID Fallback (learnerId ASC)
 */
async function calculateCourseLeaderboard({
  courseId,
  currentLearnerId = null,
  page = 1,
  limit = 10
}) {
  const course = await Course.findById(courseId)
    .select('title status state modules._id modules.title modules.state modules.status modules.lessons._id modules.lessons.title modules.lessons.type modules.lessons.state modules.lessons.status modules.lessons.items._id modules.lessons.items.title modules.lessons.items.type modules.lessons.items.state modules.lessons.items.status modules.lessons.items.quiz.totalMarks modules.lessons.items.quiz.questions.marks modules.lessons.items.questions.marks modules.lessons.contentItems._id modules.lessons.contentItems.title modules.lessons.contentItems.type modules.lessons.contentItems.state modules.lessons.contentItems.status modules.lessons.contentItems.quiz.totalMarks modules.lessons.contentItems.quiz.questions.marks courseAssessments._id courseAssessments.title courseAssessments.state courseAssessments.status courseAssessments.effective_visible courseAssessments.totalMarks courseAssessments.questions.marks')
    .lean();
  if (!course) {
    const err = new Error('Course not found.');
    err.status = 404;
    throw err;
  }

  const courseQuizzes = findCourseQuizzesOnly(course);
  const quizMetaMap = new Map(courseQuizzes.map(q => [String(q.id), q]));
  const quizIdsSet = new Set(quizMetaMap.keys());
  const totalCourseQuizzes = courseQuizzes.length;

  const publishedAssessments = (course.courseAssessments || []).filter((a) => {
    if (!a) return false;
    const st = String(a.state || a.status || '').trim().toLowerCase();
    return st === 'published' || st === 'completed' || a.effective_visible === true;
  });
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
    .select('learnerId quizId attemptType isOfficial attemptNumber totalScore maxScore timeTakenSeconds startedAt submittedAt violationTimestamp updatedAt createdAt')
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
    submissionStatus: { $in: ['submitted', 'timed_out', 'graded'] }
  })
    .select('learnerId assessmentId attemptType isOfficial attemptNumber obtainedMarks totalMarks timeTakenSeconds startedAt submittedAt violationTimestamp updatedAt createdAt')
    .sort({ isOfficial: -1, attemptNumber: 1, submittedAt: 1, createdAt: 1 })
    .lean();

  const learnerOfficialAssessmentMap = new Map();
  for (const off of officialAssessments) {
    const lid = String(off.learnerId);
    const aid = String(off.assessmentId);
    if (!assessmentIdsSet.has(aid)) continue;

    // Practice retakes must never overwrite official first-attempt scores
    if (off.attemptType === 'RETAKE' && !off.isOfficial) {
      continue;
    }

    if (!learnerOfficialAssessmentMap.has(lid)) {
      learnerOfficialAssessmentMap.set(lid, new Map());
    }
    const aMap = learnerOfficialAssessmentMap.get(lid);
    if (!aMap.has(aid)) {
      aMap.set(aid, off);
      attemptParticipantIdsSet.add(lid);
    } else {
      const existing = aMap.get(aid);
      const existingIsOff = Boolean(existing.isOfficial || existing.attemptType === 'OFFICIAL');
      const currIsOff = Boolean(off.isOfficial || off.attemptType === 'OFFICIAL');
      if (currIsOff && !existingIsOff) {
        aMap.set(aid, off);
      }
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
    let totalTimeTakenSeconds = 0;
    let lastSubmittedAt = null;
    let earliestSubmittedMs = Number.MAX_SAFE_INTEGER;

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
        totalTimeTakenSeconds += resolveServerTimeTakenSeconds(attempt);

        const subMs = resolveSubmittedTimestampMs(attempt);
        if (subMs < earliestSubmittedMs) {
          earliestSubmittedMs = subMs;
        }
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
        totalTimeTakenSeconds += resolveServerTimeTakenSeconds(off);

        const subMs = resolveSubmittedTimestampMs(off);
        if (subMs < earliestSubmittedMs) {
          earliestSubmittedMs = subMs;
        }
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
      combinedMarks: overallEarnedMarks,
      combinedEarnedMarks: overallEarnedMarks,
      combinedMaxMarks: overallPossibleMarks,
      combinedTotalPossibleMarks: overallPossibleMarks,
      combinedPercentage: overallPerformance,
      overallEarnedMarks,
      overallPossibleMarks,
      overallPerformance,
      totalTimeTakenSeconds,
      _submittedMs: lastSubmittedAt ? new Date(lastSubmittedAt).getTime() : earliestSubmittedMs,
      lastSubmittedAt,
      isCurrentUser
    });
  }

  // 4. Unified Deterministic Global Ranking:
  //    Combined Obtained Marks (DESC) -> Time Taken (ASC) -> Submission Timestamp (ASC) -> Learner ID Fallback (ASC)
  const rankedList = rankEntriesSequentially(leaderboardList, (entry) => ({
    marks: entry.overallEarnedMarks,
    timeTakenSeconds: entry.totalTimeTakenSeconds,
    submittedAtMs: entry._submittedMs,
    fallbackId: entry.learnerId,
    learnerId: entry.learnerId
  })).map((entry) => {
    const cleaned = { ...entry };
    delete cleaned._submittedMs;
    return cleaned;
  });

  // 5. Server-side pagination over ELIGIBLE learners AFTER global ranking
  const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 50);
  const { items: paginatedRows, pagination } = paginateRankedEntries(rankedList, {
    page,
    limit: safeLimit
  });
  const totalEligibleParticipants = rankedList.length;
  const totalEnrolled = enrolledLearnerIdsSet.size;

  const currentUserEntry = rankedList.find(e => e.isCurrentUser) || null;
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
    pagination,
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
      combinedMarks: currentUserEntry.overallEarnedMarks,
      combinedEarnedMarks: currentUserEntry.overallEarnedMarks,
      combinedMaxMarks: currentUserEntry.overallPossibleMarks,
      combinedTotalPossibleMarks: currentUserEntry.overallPossibleMarks,
      combinedPercentage: currentUserEntry.overallPerformance,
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
