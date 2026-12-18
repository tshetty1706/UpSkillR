const Course = require('../model/Course');
const Enrolment = require('../model/Enrolment');
const QuizAttempt = require('../model/QuizAttempt');
const AssessmentAttempt = require('../model/AssessmentAttempt');
const mongoose = require('mongoose');

const VALID_RANGES = {
  '7D': 7,
  '30D': 30,
  '3M': 90,
  '6M': 180,
  '1Y': 365
};

async function buildEnrollmentTrend(courseIds, rawRange) {
  const rangeKey = VALID_RANGES[String(rawRange || '30D').toUpperCase()] ? String(rawRange || '30D').toUpperCase() : '30D';
  const now = new Date();
  const buckets = [];

  if (rangeKey === '7D' || rangeKey === '30D') {
    const days = rangeKey === '7D' ? 7 : 30;
    const endDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    const startDay = new Date(endDay.getFullYear(), endDay.getMonth(), endDay.getDate() - (days - 1), 0, 0, 0, 0);

    for (let i = 0; i < days; i++) {
      const bStart = new Date(startDay.getFullYear(), startDay.getMonth(), startDay.getDate() + i, 0, 0, 0, 0);
      const bEnd = new Date(startDay.getFullYear(), startDay.getMonth(), startDay.getDate() + i, 23, 59, 59, 999);
      buckets.push({
        start: bStart.getTime(),
        end: bEnd.getTime(),
        label: bStart.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
      });
    }
  } else if (rangeKey === '3M') {
    const weeks = 13;
    const endDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    const startDay = new Date(endDay.getFullYear(), endDay.getMonth(), endDay.getDate() - (weeks * 7 - 1), 0, 0, 0, 0);

    for (let i = 0; i < weeks; i++) {
      const bStart = new Date(startDay.getFullYear(), startDay.getMonth(), startDay.getDate() + i * 7, 0, 0, 0, 0);
      const bEnd = new Date(startDay.getFullYear(), startDay.getMonth(), startDay.getDate() + (i + 1) * 7 - 1, 23, 59, 59, 999);
      buckets.push({
        start: bStart.getTime(),
        end: bEnd.getTime(),
        label: bStart.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
      });
    }
  } else {
    const months = rangeKey === '6M' ? 6 : 12;
    for (let i = months - 1; i >= 0; i--) {
      const bStart = new Date(now.getFullYear(), now.getMonth() - i, 1, 0, 0, 0, 0);
      const bEnd = new Date(now.getFullYear(), now.getMonth() - i + 1, 0, 23, 59, 59, 999);
      buckets.push({
        start: bStart.getTime(),
        end: bEnd.getTime(),
        label: bStart.toLocaleDateString('en-US', { month: 'short', year: '2-digit' })
      });
    }
  }

  const periodStart = new Date(buckets[0].start);
  const periodEnd = new Date(buckets[buckets.length - 1].end);

  const recentEnrolments = await Enrolment.find({
    courseId: { $in: courseIds },
    enrolledAt: { $gte: periodStart, $lte: periodEnd }
  })
    .select('enrolledAt')
    .sort({ enrolledAt: 1 })
    .lean();

  const series = buckets.map((b) => {
    const count = recentEnrolments.filter((e) => {
      const t = new Date(e.enrolledAt).getTime();
      return t >= b.start && t <= b.end;
    }).length;
    return {
      label: b.label,
      count
    };
  });

  return { range: rangeKey, series };
}

function buildLearnerEngagement(enrolments) {
  const byLearner = new Map();
  for (const e of enrolments) {
    const lid = String(e.learnerId);
    const prev = byLearner.get(lid);
    const status = e.status || 'active';
    const progress = Number(e.progress || 0);
    // Priority: completed > in_progress > not_started > dropped
    const rank = status === 'completed' ? 4 : (status === 'active' && progress > 0) ? 3 : status === 'dropped' ? 1 : 2;
    if (!prev || rank > prev.rank) {
      byLearner.set(lid, { rank, status, progress });
    }
  }

  let activeLearners = 0;
  let inProgressLearners = 0;
  let notStartedLearners = 0;
  let completedLearners = 0;
  let stoppedLearners = 0;

  for (const item of byLearner.values()) {
    if (item.status === 'completed') {
      completedLearners += 1;
    } else if (item.status === 'dropped') {
      stoppedLearners += 1;
    } else if (item.progress > 0) {
      inProgressLearners += 1;
      activeLearners += 1;
    } else {
      notStartedLearners += 1;
    }
  }

  return {
    totalUniqueLearners: byLearner.size,
    totalEnrollments: enrolments.length,
    activeLearners,
    inProgressLearners,
    notStartedLearners,
    completedLearners,
    stoppedLearners
  };
}

/**
 * Fetches both QuizAttempt and AssessmentAttempt records for the specified courses
 * and normalizes them into a unified analytics shape.
 */
async function fetchUnifiedAnalyticsAttempts(courseIds) {
  const [quizRows, assessmentRows] = await Promise.all([
    QuizAttempt.find({
      courseId: { $in: courseIds },
      status: { $in: ['submitted', 'graded', 'pending_review'] }
    })
      .select('courseId learnerId quizId quizTitle status gradeResult totalScore maxScore percentage timeTakenSeconds submittedAt createdAt')
      .sort({ submittedAt: 1 })
      .lean(),
    AssessmentAttempt.find({
      courseId: { $in: courseIds },
      submissionStatus: { $in: ['submitted', 'timed_out'] }
    })
      .select('courseId learnerId assessmentId assessmentTitle obtainedMarks totalMarks percentage resultStatus submissionStatus timeTakenSeconds submittedAt createdAt')
      .sort({ submittedAt: 1 })
      .lean()
  ]);

  const normalizedQuizzes = quizRows.map((q) => ({
    ...q,
    assessmentId: q.quizId,
    assessmentTitle: q.quizTitle || 'Quiz',
    assessmentType: 'quiz'
  }));

  const normalizedAssessments = assessmentRows.map((a) => ({
    ...a,
    assessmentId: a.assessmentId,
    assessmentTitle: a.assessmentTitle || 'Assessment',
    assessmentType: 'assessment',
    totalScore: a.obtainedMarks ?? 0,
    maxScore: a.totalMarks ?? 0,
    status: 'graded',
    gradeResult: a.resultStatus === 'PASS' ? 'passed' : a.resultStatus === 'FAIL' ? 'failed' : 'pending'
  }));

  return [...normalizedQuizzes, ...normalizedAssessments].sort(
    (a, b) => new Date(a.submittedAt || 0) - new Date(b.submittedAt || 0)
  );
}

/**
 * Helper to format date string YYYY-MM-DD to readable date like "Sep 15"
 */
const formatDateLabel = (dateObj) => {
  if (!dateObj) return '';
  const d = new Date(dateObj);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

/**
 * Controller: Get Instructor Analytics
 * Supports overall "all" courses view or specific course view
 */
exports.getInstructorAnalytics = async (req, res) => {
  try {
    const instructorId = req.user.id;

    // 1. Fetch all courses owned by logged in instructor (exclude heavy Markdown bodies & notes)
    const courses = await Course.find({ instructorId })
      .select('title category status state rating reviewCount overviewViews updatedAt createdAt modules._id modules.title modules.state modules.lessons._id modules.lessons.title modules.lessons.items._id modules.lessons.items.title modules.lessons.items.type courseAssessments._id courseAssessments.title courseAssessments.state')
      .sort({ updatedAt: -1 })
      .lean();
    const courseIds = courses.map((c) => c._id);

    const selectedCourseId = req.query.courseId;
    const range = req.query.range || '30D';
    const isAllCourses = !selectedCourseId || selectedCourseId === 'all';

    // Map course IDs to titles for quick lookup
    const courseTitleMap = {};
    courses.forEach((c) => {
      courseTitleMap[c._id.toString()] = c.title;
    });

    if (isAllCourses) {
      // ─── ALL COURSES ANALYTICS ───

      // 1. Summary Cards
      const totalCourses = courses.length;
      const publishedCourses = courses.filter((c) => (c.status || c.state) === 'published').length;
      const completedCourses = courses.filter((c) => (c.status || c.state) === 'completed').length;
      const draftCourses = courses.filter((c) => (c.status || c.state || 'draft') === 'draft').length;

      // Unique learners across all instructor's courses
      const distinctLearnerIds = await Enrolment.distinct('learnerId', {
        courseId: { $in: courseIds }
      });
      const totalLearners = distinctLearnerIds.length;

      // Count total assessments and quizzes created across all courses
      let assessmentCount = 0;
      let quizCount = 0;
      const quizItemIds = new Set();

      courses.forEach((course) => {
        // Course assessments array
        assessmentCount += (course.courseAssessments || []).length;
        // Quizzes inside module lessons
        (course.modules || []).forEach((m) => {
          (m.lessons || []).forEach((l) => {
            (l.items || []).forEach((item) => {
              if (item.type === 'quiz' || item.type === 'Quiz') {
                quizCount += 1;
                if (item._id) quizItemIds.add(item._id.toString());
              }
            });
          });
        });
      });

      const totalAssessments = assessmentCount + quizCount;

      // Total submissions across quizzes (quiz_attempts) and assessments (assessment_attempts)
      const submissions = await fetchUnifiedAnalyticsAttempts(courseIds);

      const totalSubmissions = submissions.length;

      let assessmentSubmissionsCount = 0;
      let quizSubmissionsCount = 0;

      submissions.forEach((s) => {
        const aId = s.assessmentId ? s.assessmentId.toString() : '';
        const titleLower = (s.assessmentTitle || '').toLowerCase();
        const typeLower = (s.type || s.assessmentType || '').toLowerCase();

        if (typeLower === 'quiz' || quizItemIds.has(aId) || titleLower.includes('quiz')) {
          quizSubmissionsCount += 1;
        } else {
          assessmentSubmissionsCount += 1;
        }
      });

      // Overall average score calculation across graded submissions
      const gradedSubmissions = submissions.filter(
        (s) => s.status === 'graded' || (s.gradeResult && s.gradeResult !== 'pending')
      );

      let overallAverageScore = 0;
      if (gradedSubmissions.length > 0) {
        const totalPctSum = gradedSubmissions.reduce((sum, s) => {
          const pct = typeof s.percentage === 'number' && s.percentage >= 0
            ? s.percentage
            : (s.maxScore > 0 ? (s.totalScore / s.maxScore) * 100 : 0);
          return sum + pct;
        }, 0);
        overallAverageScore = Math.round(totalPctSum / gradedSubmissions.length);
      }

      // 2. Submissions Over Time Chart Data
      const submissionsByDate = {};
      submissions.forEach((s) => {
        const label = formatDateLabel(s.submittedAt);
        if (label) {
          submissionsByDate[label] = (submissionsByDate[label] || 0) + 1;
        }
      });

      const submissionsOverTime = Object.keys(submissionsByDate).map((date) => ({
        date,
        submissions: submissionsByDate[date]
      }));

      // 3. Assessment Performance Breakdown (Passed / Failed / Not Graded)
      let passedCount = 0;
      let failedCount = 0;
      let notGradedCount = 0;

      submissions.forEach((s) => {
        if (s.gradeResult === 'passed') {
          passedCount += 1;
        } else if (s.gradeResult === 'failed') {
          failedCount += 1;
        } else {
          notGradedCount += 1;
        }
      });

      const assessmentPerformance = [
        { name: 'Passed', value: passedCount, color: 'var(--color-success, #16A34A)' },
        { name: 'Failed', value: failedCount, color: 'var(--color-error, #DC2626)' },
        { name: 'Not Graded', value: notGradedCount, color: 'var(--color-warning, #D97706)' }
      ];

      // 4. Average Score Over Time Chart Data
      const scoresByDate = {};
      submissions.forEach((s) => {
        if (s.status === 'graded' || (s.gradeResult && s.gradeResult !== 'pending')) {
          const label = formatDateLabel(s.submittedAt);
          if (label) {
            const pct = typeof s.percentage === 'number' && s.percentage >= 0
              ? s.percentage
              : (s.maxScore > 0 ? (s.totalScore / s.maxScore) * 100 : 0);
            if (!scoresByDate[label]) {
              scoresByDate[label] = { sum: 0, count: 0 };
            }
            scoresByDate[label].sum += pct;
            scoresByDate[label].count += 1;
          }
        }
      });

      const averageScoreOverTime = Object.keys(scoresByDate).map((date) => ({
        date,
        averageScore: Math.round(scoresByDate[date].sum / scoresByDate[date].count)
      }));

      // 5. Recent Submissions Table Data (Top 10)
      const recentSubmissionsList = [...submissions]
        .sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt))
        .slice(0, 10)
        .map((s) => ({
          id: s._id,
          learnerName: s.learnerName || 'Learner',
          assessmentTitle: s.assessmentTitle || 'Assessment',
          courseTitle: courseTitleMap[s.courseId?.toString()] || 'Course',
          submittedAt: s.submittedAt,
          score: s.status === 'graded'
            ? `${s.totalScore}/${s.maxScore} (${Math.round(s.percentage || 0)}%)`
            : 'Pending',
          status: s.status === 'graded' ? 'Graded' : 'Not Graded',
          gradeResult: s.gradeResult || 'pending'
        }));

      const [enrollmentTrend, allEnrolments] = await Promise.all([
        buildEnrollmentTrend(courseIds, range),
        Enrolment.find({ courseId: { $in: courseIds } })
          .select('courseId learnerId status progress')
          .lean()
      ]);
      const totalEnrollments = allEnrolments.length;
      const courseCompletions = allEnrolments.filter((e) => e.status === 'completed').length;
      const learnerEngagement = buildLearnerEngagement(allEnrolments);

      const courseStatsMap = new Map();
      for (const e of allEnrolments) {
        const cid = String(e.courseId);
        const cur = courseStatsMap.get(cid) || { total: 0, completed: 0 };
        cur.total += 1;
        if (e.status === 'completed') cur.completed += 1;
        courseStatsMap.set(cid, cur);
      }
      const topCourses = courses
        .map((c) => {
          const st = courseStatsMap.get(String(c._id)) || { total: 0, completed: 0 };
          return {
            _id: c._id,
            title: c.title,
            thumbnail: c.thumbnail || '',
            enrollmentCount: st.total,
            completedCount: st.completed,
            completionRate: st.total > 0 ? Math.round((st.completed / st.total) * 100) : 0
          };
        })
        .sort((a, b) => b.enrollmentCount - a.enrollmentCount)
        .slice(0, 5);

      return res.status(200).json({
        success: true,
        viewMode: 'all',
        summaryCards: {
          totalCourses,
          publishedCourses,
          completedCourses,
          draftCourses,
          totalEnrollments,
          courseCompletions,
          totalLearners,
          totalAssessments,
          assessmentCount,
          quizCount,
          totalSubmissions,
          assessmentSubmissionsCount,
          quizSubmissionsCount,
          overallAverageScore
        },
        enrollmentTrend,
        learnerEngagement,
        topCourses,
        charts: {
          submissionsOverTime,
          assessmentPerformance,
          averageScoreOverTime
        },
        recentSubmissions: recentSubmissionsList
      });
    }

    // ─── SPECIFIC COURSE ANALYTICS ───

    if (!mongoose.Types.ObjectId.isValid(selectedCourseId)) {
      return res.status(400).json({ success: false, message: 'Invalid course ID format.' });
    }

    const course = courses.find((c) => c._id.toString() === selectedCourseId.toString());
    if (!course) {
      return res.status(404).json({ success: false, message: 'Course not found or access denied.' });
    }

    // 1. Course Overview Stats
    let lessonsCount = 0;
    const allLessons = [];
    (course.modules || []).forEach((m) => {
      (m.lessons || []).forEach((l) => {
        lessonsCount += 1;
        const lItems = Array.isArray(l.items) && l.items.length > 0
          ? l.items
          : (Array.isArray(l.contentItems) && l.contentItems.length > 0 ? l.contentItems : []);
        allLessons.push({
          lessonId: l._id,
          title: l.title,
          order: l.order || allLessons.length + 1,
          itemIds: lItems.map((it) => String(it._id))
        });
      });
    });

    let resourcesCount = (course.notes || []).length;
    (course.modules || []).forEach((m) => {
      resourcesCount += (m.notes || []).length;
      (m.lessons || []).forEach((l) => {
        resourcesCount += (l.notes || []).length;
      });
    });

    let assessmentsCount = (course.courseAssessments || []).length;
    (course.modules || []).forEach((m) => {
      (m.lessons || []).forEach((l) => {
        (l.items || []).forEach((item) => {
          if (item.type === 'quiz' || item.type === 'Quiz') {
            assessmentsCount += 1;
          }
        });
      });
    });

    const courseEnrolments = await Enrolment.find({ courseId: course._id });
    const learnersCount = courseEnrolments.length;

    // 2. Course Progress Breakdown (Not Started, In Progress, Completed)
    let notStartedCount = 0;
    let inProgressCount = 0;
    let completedCount = 0;

    courseEnrolments.forEach((e) => {
      const pct = e.progressPercentage || 0;
      if (pct === 0) {
        notStartedCount += 1;
      } else if (pct >= 100 || e.status === 'completed') {
        completedCount += 1;
      } else {
        inProgressCount += 1;
      }
    });

    const courseProgressData = [
      { category: 'Not Started', count: notStartedCount },
      { category: 'In Progress', count: inProgressCount },
      { category: 'Completed', count: completedCount }
    ];

    // 3. Lesson Analytics (derived from active Enrolment.completedLessons)
    const enrolmentCompletedSets = courseEnrolments.map(
      (e) => new Set((e.completedLessons || []).map((id) => String(id)))
    );

    const lessonAnalyticsData = allLessons.map((l) => {
      const lessonIdStr = String(l.lessonId);
      let completedCountForLesson = 0;

      for (const completedSet of enrolmentCompletedSets) {
        const isDone = l.itemIds.length > 0
          ? (completedSet.has(lessonIdStr) || l.itemIds.every((itemId) => completedSet.has(itemId)))
          : completedSet.has(lessonIdStr);
        if (isDone) {
          completedCountForLesson += 1;
        }
      }

      const completionPercent = learnersCount > 0
        ? Math.round((completedCountForLesson / learnersCount) * 100)
        : 0;

      return {
        lessonId: l.lessonId,
        title: l.title,
        order: l.order,
        completionPercent,
        completedLearnersCount: completedCountForLesson,
        totalLearners: learnersCount
      };
    });

    // 4. Resource Analytics Status
    // Note: Backend does not log views/downloads on note objects, so return available: false
    const resourceAnalyticsData = {
      available: false,
      message: 'Resource usage analytics are not available yet.'
    };

    // 5. Assessment & Quiz Analytics (consolidated from quiz_attempts + assessment_attempts)
    const courseSubmissions = await fetchUnifiedAnalyticsAttempts([course._id]);

    // Build assessment stats grouped by assessmentId or assessmentTitle
    const assessmentMap = {};
    (course.courseAssessments || []).forEach((a) => {
      assessmentMap[a._id.toString()] = {
        title: a.title,
        submissionsCount: 0,
        scoresSum: 0,
        gradedCount: 0,
        passedCount: 0,
        failedCount: 0,
        notGradedCount: 0
      };
    });

    courseSubmissions.forEach((s) => {
      const key = s.assessmentId ? s.assessmentId.toString() : s.assessmentTitle;
      if (!assessmentMap[key]) {
        assessmentMap[key] = {
          title: s.assessmentTitle || 'Assessment',
          submissionsCount: 0,
          scoresSum: 0,
          gradedCount: 0,
          passedCount: 0,
          failedCount: 0,
          notGradedCount: 0
        };
      }

      const item = assessmentMap[key];
      item.submissionsCount += 1;

      if (s.status === 'graded' || (s.gradeResult && s.gradeResult !== 'pending')) {
        item.gradedCount += 1;
        const pct = typeof s.percentage === 'number' && s.percentage >= 0
          ? s.percentage
          : (s.maxScore > 0 ? (s.totalScore / s.maxScore) * 100 : 0);
        item.scoresSum += pct;

        if (s.gradeResult === 'passed') item.passedCount += 1;
        else if (s.gradeResult === 'failed') item.failedCount += 1;
      } else {
        item.notGradedCount += 1;
      }
    });

    const assessmentAnalyticsData = Object.values(assessmentMap).map((a) => {
      const avgScore = a.gradedCount > 0 ? Math.round(a.scoresSum / a.gradedCount) : 0;
      const passRate = a.gradedCount > 0 ? Math.round((a.passedCount / a.gradedCount) * 100) : 0;
      const failRate = a.gradedCount > 0 ? Math.round((a.failedCount / a.gradedCount) * 100) : 0;

      return {
        title: a.title,
        submissionsCount: a.submissionsCount,
        averageScore: avgScore,
        passRate,
        failRate,
        notGradedCount: a.notGradedCount
      };
    });

    // 6. Question Performance
    // Extract question answer records from courseSubmissions.answers array
    const questionStatsMap = {};
    let totalRecordedAnswers = 0;

    courseSubmissions.forEach((sub) => {
      (sub.answers || []).forEach((ans) => {
        totalRecordedAnswers += 1;
        const key = ans.questionId ? ans.questionId.toString() : ans.questionText;
        if (!questionStatsMap[key]) {
          questionStatsMap[key] = {
            questionId: ans.questionId,
            questionText: ans.questionText || 'Question',
            correctCount: 0,
            incorrectCount: 0,
            skippedCount: 0,
            totalAttempts: 0
          };
        }

        const qItem = questionStatsMap[key];
        qItem.totalAttempts += 1;
        if (ans.studentAnswer === undefined || ans.studentAnswer === null || ans.studentAnswer === '') {
          qItem.skippedCount += 1;
        } else if (ans.isCorrect) {
          qItem.correctCount += 1;
        } else {
          qItem.incorrectCount += 1;
        }
      });
    });

    let questionPerformanceData = {
      available: false,
      message: 'Question performance data is not available yet.',
      questions: []
    };

    if (totalRecordedAnswers > 0) {
      const questionsList = Object.values(questionStatsMap).map((q) => {
        const total = q.totalAttempts || 1;
        return {
          questionId: q.questionId,
          questionText: q.questionText,
          correctPercent: Math.round((q.correctCount / total) * 100),
          incorrectPercent: Math.round((q.incorrectCount / total) * 100),
          skippedPercent: Math.round((q.skippedCount / total) * 100)
        };
      });

      questionPerformanceData = {
        available: true,
        message: null,
        questions: questionsList
      };
    }

    // 7. Recent Submissions Table Data for this course
    const recentSubmissionsList = courseSubmissions
      .sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt))
      .slice(0, 10)
      .map((s) => ({
        id: s._id,
        learnerName: s.learnerName || 'Learner',
        assessmentTitle: s.assessmentTitle || 'Assessment',
        courseTitle: course.title,
        submittedAt: s.submittedAt,
        score: s.status === 'graded'
          ? `${s.totalScore}/${s.maxScore} (${Math.round(s.percentage || 0)}%)`
          : 'Pending',
        status: s.status === 'graded' ? 'Graded' : 'Not Graded',
        gradeResult: s.gradeResult || 'pending'
      }));

    // 8. Learners Needing Attention
    // Enroled learners with failed submissions or progress < 25%
    const failedSubmissionLearnerIds = new Set(
      courseSubmissions.filter((s) => s.gradeResult === 'failed').map((s) => s.learnerId?.toString())
    );

    const learnersNeedingAttention = courseEnrolments
      .filter((e) => failedSubmissionLearnerIds.has(e.learnerId?.toString()) || (e.progressPercentage || 0) < 25)
      .slice(0, 5)
      .map((e) => ({
        learnerId: e.learnerId,
        learnerName: e.learnerName || 'Learner',
        learnerEmail: e.learnerEmail,
        progressPercentage: e.progressPercentage || 0,
        reason: failedSubmissionLearnerIds.has(e.learnerId?.toString())
          ? 'Failed assessment attempt'
          : 'Low course progress (<25%)'
      }));

    const [enrollmentTrend] = await Promise.all([
      buildEnrollmentTrend([course._id], range)
    ]);
    const courseEnrolmentsList = courseEnrolments;
    const courseAttempts = courseSubmissions;
    const totalEnrollments = courseEnrolmentsList.length;
    const courseCompletions = courseEnrolmentsList.filter((e) => e.status === 'completed').length;
    const modulesList = course.modules || [];
    const totalModules = modulesList.length;
    const publishedModules = modulesList.filter((m) => m.state === 'published').length;
    const draftModules = totalModules - publishedModules;
    const assessmentsList = course.courseAssessments || [];
    const totalCourseAssessments = assessmentsList.length;
    const publishedAssessments = assessmentsList.filter((a) => a.state === 'published').length;
    const draftAssessments = totalCourseAssessments - publishedAssessments;
    const learnerEngagement = buildLearnerEngagement(courseEnrolmentsList);

    const moduleCompletion = (course.modules || []).map((mod, idx) => {
      const lessonIds = (mod.lessons || []).map((l) => String(l._id || l.id || '')).filter(Boolean);
      if (lessonIds.length === 0 || totalEnrollments === 0) {
        return {
          moduleId: mod._id || `mod-${idx}`,
          title: mod.title || `Module ${idx + 1}`,
          completedCount: 0,
          totalEnrolled: totalEnrollments,
          completionRate: 0
        };
      }
      const completedCount = courseEnrolmentsList.filter((e) => {
        const doneSet = new Set((e.completedLessons || []).map(String));
        return lessonIds.every((lid) => doneSet.has(lid));
      }).length;
      return {
        moduleId: mod._id || `mod-${idx}`,
        title: mod.title || `Module ${idx + 1}`,
        completedCount,
        totalEnrolled: totalEnrollments,
        completionRate: Math.round((completedCount / totalEnrollments) * 100)
      };
    });

    const eligibleLearnerIds = new Set(
      courseEnrolmentsList
        .filter((e) => e.status !== 'dropped')
        .map((e) => String(e.learnerId))
    );
    const totalEligibleLearners = eligibleLearnerIds.size;

    const publishedQuizIds = new Set();
    (course.modules || []).forEach((m) => {
      if (m.state !== 'published') return;
      (m.lessons || []).forEach((l) => {
        if (l.state !== 'published') return;
        (l.items || []).forEach((item) => {
          if ((item.type === 'quiz' || item.type === 'Quiz') && item.state === 'published') {
            const qid = String(item._id || item.id || '');
            if (qid) publishedQuizIds.add(qid);
          }
        });
      });
    });
    const publishedAssessmentIds = new Set(
      (course.courseAssessments || [])
        .filter((a) => a.state === 'published')
        .map((a) => String(a._id || a.id || ''))
        .filter(Boolean)
    );

    const quizAttempts = courseAttempts.filter(
      (a) => a.assessmentType === 'quiz' && publishedQuizIds.has(String(a.assessmentId || ''))
    );
    const assessmentAttempts = courseAttempts.filter(
      (a) => a.assessmentType === 'assessment' && publishedAssessmentIds.has(String(a.assessmentId || ''))
    );
    const uniqueQuizLearners = new Set(
      quizAttempts
        .map((a) => String(a.learnerId))
        .filter((id) => eligibleLearnerIds.has(id))
    ).size;
    const uniqueAssessmentLearners = new Set(
      assessmentAttempts
        .map((a) => String(a.learnerId))
        .filter((id) => eligibleLearnerIds.has(id))
    ).size;
    const courseQuizCount = publishedQuizIds.size;
    const courseAssessmentCount = publishedAssessmentIds.size;

    const participation = {
      quiz: {
        totalCount: courseQuizCount,
        attemptedLearners: uniqueQuizLearners,
        notAttemptedLearners: Math.max(0, totalEligibleLearners - uniqueQuizLearners),
        participationRate: totalEligibleLearners > 0 ? Math.round((uniqueQuizLearners / totalEligibleLearners) * 100) : 0,
        totalSubmissions: quizAttempts.length
      },
      assessment: {
        totalCount: courseAssessmentCount,
        attemptedLearners: uniqueAssessmentLearners,
        notAttemptedLearners: Math.max(0, totalEligibleLearners - uniqueAssessmentLearners),
        participationRate: totalEligibleLearners > 0 ? Math.round((uniqueAssessmentLearners / totalEligibleLearners) * 100) : 0,
        totalSubmissions: assessmentAttempts.length
      }
    };

    return res.status(200).json({
      success: true,
      viewMode: 'course',
      courseOverview: {
        id: course._id,
        title: course.title,
        status: course.status,
        totalEnrollments,
        courseCompletions,
        totalModules,
        publishedModules,
        draftModules,
        totalAssessments: totalCourseAssessments,
        publishedAssessments,
        draftAssessments,
        lessonsCount,
        resourcesCount,
        assessmentsCount,
        learnersCount
      },
      enrollmentTrend,
      learnerEngagement,
      moduleCompletion,
      participation,
      charts: {
        courseProgress: courseProgressData,
        lessonAnalytics: lessonAnalyticsData,
        resourceAnalytics: resourceAnalyticsData,
        assessmentAnalytics: assessmentAnalyticsData,
        questionPerformance: questionPerformanceData
      },
      recentSubmissions: recentSubmissionsList,
      learnersNeedingAttention
    });
  } catch (error) {
    console.error('Get Instructor Analytics Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while fetching instructor analytics.'
    });
  }
};
