const WeeklyContest = require('../model/WeeklyContest');
const QuizAttempt = require('../model/QuizAttempt');

/**
 * Atomically transitions SCHEDULED -> LIVE and LIVE -> COMPLETED based on server UTC time.
 * Idempotent across restarts and concurrent requests.
 */
async function syncContestStatuses() {
  const now = new Date();
  await WeeklyContest.updateMany(
    { status: 'SCHEDULED', startTime: { $lte: now }, endTime: { $gt: now } },
    { $set: { status: 'LIVE' } }
  );
  await WeeklyContest.updateMany(
    { status: { $in: ['SCHEDULED', 'LIVE'] }, endTime: { $lte: now } },
    { $set: { status: 'COMPLETED' } }
  );
}

/**
 * GET /api/admin/contests
 */
exports.getContests = async (req, res) => {
  try {
    await syncContestStatuses();
    const { status } = req.query;
    const filter = {};
    if (status && ['DRAFT', 'SCHEDULED', 'LIVE', 'COMPLETED', 'CANCELLED'].includes(status.toUpperCase())) {
      filter.status = status.toUpperCase();
    }

    const [contests, allStatuses] = await Promise.all([
      WeeklyContest.find(filter).sort({ createdAt: -1 }).lean(),
      WeeklyContest.find({}).select('status').lean()
    ]);

    const stats = {
      total: allStatuses.length,
      scheduled: allStatuses.filter((c) => c.status === 'SCHEDULED').length,
      live: allStatuses.filter((c) => c.status === 'LIVE').length,
      completed: allStatuses.filter((c) => c.status === 'COMPLETED').length,
      drafts: allStatuses.filter((c) => c.status === 'DRAFT').length
    };

    return res.status(200).json({ success: true, stats, contests });
  } catch (error) {
    console.error('getContests error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load weekly contests.' });
  }
};

/**
 * POST /api/admin/contests
 */
exports.createContest = async (req, res) => {
  try {
    const {
      title,
      description,
      category = 'General',
      coverImage = '',
      questions = [],
      startTime,
      durationMinutes = 60,
      timezone = 'Asia/Kolkata',
      rewards = { first: 20, second: 10, third: 5 },
      status = 'DRAFT'
    } = req.body;

    if (!title || !title.trim() || !description || !description.trim()) {
      return res.status(400).json({ success: false, message: 'Contest title and description are required.' });
    }

    const targetStatus = status === 'SCHEDULED' ? 'SCHEDULED' : 'DRAFT';
    let parsedStart = startTime ? new Date(startTime) : null;
    let parsedEnd = null;
    const dur = Math.max(15, Number(durationMinutes) || 60);

    if (targetStatus === 'SCHEDULED') {
      if (!parsedStart || Number.isNaN(parsedStart.getTime())) {
        return res.status(400).json({ success: false, message: 'Valid start date and time are required to schedule.' });
      }
      if (parsedStart.getTime() <= Date.now()) {
        return res.status(400).json({ success: false, message: 'Start time must be in the future.' });
      }
      if (!Array.isArray(questions) || questions.length === 0) {
        return res.status(400).json({ success: false, message: 'At least one quiz question is required to schedule.' });
      }
      parsedEnd = new Date(parsedStart.getTime() + dur * 60 * 1000);
    } else if (parsedStart && !Number.isNaN(parsedStart.getTime())) {
      parsedEnd = new Date(parsedStart.getTime() + dur * 60 * 1000);
    }

    const normalizedQuestions = (Array.isArray(questions) ? questions : []).map((q) => ({
      ...q,
      marks: Number(q.marks) > 0 ? Number(q.marks) : 1
    }));

    const contest = await WeeklyContest.create({
      title: title.trim(),
      description: description.trim(),
      category: String(category || 'General').trim(),
      coverImage: String(coverImage || '').trim(),
      questions: normalizedQuestions,
      startTime: parsedStart,
      endTime: parsedEnd,
      durationMinutes: dur,
      timezone,
      status: targetStatus,
      rewards: {
        first: Number(rewards?.first ?? 20),
        second: Number(rewards?.second ?? 10),
        third: Number(rewards?.third ?? 5)
      }
    });

    return res.status(201).json({
      success: true,
      message: targetStatus === 'SCHEDULED' ? 'Contest scheduled successfully.' : 'Contest saved as draft.',
      contest
    });
  } catch (error) {
    console.error('createContest error:', error);
    return res.status(500).json({ success: false, message: 'Failed to create contest.' });
  }
};

/**
 * GET /api/admin/contests/:id
 */
exports.getContestDetails = async (req, res) => {
  try {
    await syncContestStatuses();
    const contest = await WeeklyContest.findById(req.params.id).lean();
    if (!contest) {
      return res.status(404).json({ success: false, message: 'Contest not found.' });
    }

    const attempts = await QuizAttempt.find({ quizId: String(contest._id) })
      .populate('learnerId', 'fullName email')
      .sort({ totalScore: -1, submittedAt: 1 })
      .lean();

    const leaderboard = attempts.map((a, idx) => ({
      rank: idx + 1,
      learnerName: a.learnerId?.fullName || 'Learner',
      score: a.totalScore ?? 0,
      percentage: a.percentage ?? 0,
      submittedAt: a.submittedAt,
      status: a.status
    }));

    return res.status(200).json({
      success: true,
      contest,
      leaderboard,
      summary: {
        totalParticipants: attempts.length,
        submittedAttempts: attempts.filter((a) => a.status !== 'in_progress').length
      }
    });
  } catch (error) {
    console.error('getContestDetails error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load contest details.' });
  }
};

/**
 * POST /api/admin/contests/:id/cancel
 */
exports.cancelContest = async (req, res) => {
  try {
    const contest = await WeeklyContest.findOneAndUpdate(
      { _id: req.params.id, status: { $in: ['DRAFT', 'SCHEDULED'] } },
      { $set: { status: 'CANCELLED' } },
      { new: true }
    ).lean();

    if (!contest) {
      return res.status(400).json({ success: false, message: 'Only Draft or Scheduled contests can be cancelled.' });
    }
    return res.status(200).json({ success: true, message: 'Contest cancelled.', contest });
  } catch (error) {
    console.error('cancelContest error:', error);
    return res.status(500).json({ success: false, message: 'Failed to cancel contest.' });
  }
};

/**
 * PATCH /api/admin/contests/:id
 * Updates a DRAFT or SCHEDULED contest.
 */
exports.updateContest = async (req, res) => {
  try {
    await syncContestStatuses();
    const contest = await WeeklyContest.findById(req.params.id);
    if (!contest) {
      return res.status(404).json({ success: false, message: 'Contest not found.' });
    }
    if (!['DRAFT', 'SCHEDULED'].includes(contest.status)) {
      return res.status(400).json({ success: false, message: `Cannot edit a ${contest.status} contest.` });
    }

    const {
      title,
      description,
      category,
      questions,
      startTime,
      durationMinutes,
      rewards,
      status
    } = req.body;

    if (title !== undefined) contest.title = String(title).trim();
    if (description !== undefined) contest.description = String(description).trim();
    if (category !== undefined) contest.category = String(category).trim() || 'General';
    if (Array.isArray(questions)) {
      contest.questions = questions.map((q) => ({
        ...q,
        marks: Number(q.marks) > 0 ? Number(q.marks) : 1
      }));
    }
    if (rewards) {
      contest.rewards = {
        first: Number(rewards.first ?? contest.rewards.first),
        second: Number(rewards.second ?? contest.rewards.second),
        third: Number(rewards.third ?? contest.rewards.third)
      };
    }

    const dur = Math.max(15, Number(durationMinutes ?? contest.durationMinutes) || 60);
    contest.durationMinutes = dur;

    if (startTime) {
      const parsedStart = new Date(startTime);
      if (Number.isNaN(parsedStart.getTime())) {
        return res.status(400).json({ success: false, message: 'Invalid start time.' });
      }
      contest.startTime = parsedStart;
      contest.endTime = new Date(parsedStart.getTime() + dur * 60 * 1000);
    }

    if (status && ['DRAFT', 'SCHEDULED'].includes(status)) {
      if (status === 'SCHEDULED') {
        if (!contest.startTime || contest.startTime.getTime() <= Date.now()) {
          return res.status(400).json({ success: false, message: 'Start time must be in the future to schedule.' });
        }
        if (!contest.questions || contest.questions.length === 0) {
          return res.status(400).json({ success: false, message: 'At least one question is required to schedule.' });
        }
      }
      contest.status = status;
    }

    await contest.save();
    return res.status(200).json({ success: true, message: 'Contest updated successfully.', contest });
  } catch (error) {
    console.error('updateContest error:', error);
    return res.status(500).json({ success: false, message: 'Failed to update contest.' });
  }
};

/**
 * DELETE /api/admin/contests/:id
 * Deletes a DRAFT, SCHEDULED, or CANCELLED contest. Blocks LIVE and COMPLETED contests.
 */
exports.deleteContest = async (req, res) => {
  try {
    await syncContestStatuses();
    const deleted = await WeeklyContest.findOneAndDelete({
      _id: req.params.id,
      status: { $in: ['DRAFT', 'SCHEDULED', 'CANCELLED'] }
    });
    if (!deleted) {
      return res.status(400).json({
        success: false,
        message: 'Contest not found or cannot be deleted (Live and Completed contests are preserved).'
      });
    }
    return res.status(200).json({ success: true, message: 'Contest deleted successfully.' });
  } catch (error) {
    console.error('deleteContest error:', error);
    return res.status(500).json({ success: false, message: 'Failed to delete contest.' });
  }
};

/**
 * GET /api/learners/weekly-challenge
 * Returns the active LIVE contest or nearest upcoming SCHEDULED contest (without exposing questions/answers).
 */
exports.getLearnerWeeklyChallenge = async (req, res) => {
  try {
    await syncContestStatuses();

    let contest = await WeeklyContest.findOne({ status: 'LIVE' })
      .sort({ startTime: 1 })
      .lean();

    if (!contest) {
      contest = await WeeklyContest.findOne({ status: 'SCHEDULED' })
        .sort({ startTime: 1 })
        .lean();
    }

    if (!contest) {
      return res.status(200).json({
        success: true,
        contest: null,
        serverTime: new Date().toISOString()
      });
    }

    const totalMarks = (contest.questions || []).reduce(
      (sum, q) => sum + (Number(q.marks) > 0 ? Number(q.marks) : 1),
      0
    );

    let myRank = null;
    if (req.user?.id) {
      const gradedAttempts = await QuizAttempt.find({
        quizId: String(contest._id),
        status: { $ne: 'in_progress' }
      })
        .select('learnerId')
        .sort({ totalScore: -1, submittedAt: 1 })
        .lean();
      const idx = gradedAttempts.findIndex((a) => String(a.learnerId) === String(req.user.id));
      if (idx !== -1) myRank = idx + 1;
    }

    return res.status(200).json({
      success: true,
      serverTime: new Date().toISOString(),
      contest: {
        _id: contest._id,
        title: contest.title,
        description: contest.description,
        category: contest.category,
        coverImage: contest.coverImage || '',
        status: contest.status,
        startTime: contest.startTime,
        endTime: contest.endTime,
        durationMinutes: contest.durationMinutes,
        timezone: contest.timezone || 'Asia/Kolkata',
        rewards: contest.rewards,
        questionCount: (contest.questions || []).length,
        totalMarks,
        myRank
      }
    });
  } catch (error) {
    console.error('getLearnerWeeklyChallenge error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load weekly challenge.' });
  }
};

/**
 * POST /api/learners/weekly-challenges/:contestId/start
 * Starts or resumes an official contest attempt if the contest is LIVE.
 */
exports.startContestAttempt = async (req, res) => {
  try {
    await syncContestStatuses();
    const contest = await WeeklyContest.findById(req.params.contestId).lean();
    if (!contest) {
      return res.status(404).json({ success: false, message: 'Contest not found.' });
    }
    if (contest.status !== 'LIVE') {
      return res.status(403).json({
        success: false,
        message: contest.status === 'SCHEDULED'
          ? 'This contest has not started yet.'
          : 'This contest is no longer active.'
      });
    }

    const learnerId = req.user.id;
    const contestIdStr = String(contest._id);
    const totalMarks = (contest.questions || []).reduce(
      (sum, q) => sum + (Number(q.marks) > 0 ? Number(q.marks) : 1),
      0
    );

    let attempt = await QuizAttempt.findOne({ quizId: contestIdStr, learnerId });
    if (attempt && attempt.status !== 'in_progress') {
      return res.status(403).json({
        success: false,
        alreadySubmitted: true,
        attempt,
        message: attempt.submittedDueToViolation
          ? 'Your contest attempt was locked due to an examination violation.'
          : 'You have already submitted this contest.'
      });
    }

    if (!attempt) {
      attempt = await QuizAttempt.create({
        courseId: contest._id,
        quizId: contestIdStr,
        learnerId,
        learnerName: req.user.fullName || 'Learner',
        learnerEmail: req.user.email || 'learner@upskillr.local',
        attemptNumber: 1,
        attemptType: 'OFFICIAL',
        isFirstAttempt: true,
        isOfficial: true,
        status: 'in_progress',
        maxScore: totalMarks,
        startedAt: new Date()
      });
    }

    const safeQuestions = (contest.questions || []).map((q) => ({
      _id: q._id,
      questionText: q.questionText,
      options: q.options,
      marks: Number(q.marks) > 0 ? Number(q.marks) : 1
    }));

    return res.status(200).json({
      success: true,
      serverTime: new Date().toISOString(),
      attemptId: attempt._id,
      copyWarnings: attempt.copyWarnings || 0,
      contest: {
        _id: contest._id,
        title: contest.title,
        category: contest.category,
        endTime: contest.endTime,
        durationMinutes: contest.durationMinutes,
        totalMarks
      },
      questions: safeQuestions
    });
  } catch (error) {
    console.error('startContestAttempt error:', error);
    return res.status(500).json({ success: false, message: 'Failed to start contest.' });
  }
};

/**
 * POST /api/learners/weekly-challenges/:contestId/copy-warning
 * Two-strike copy policy: 1st strike warns, 2nd strike submits with 0 marks.
 */
exports.recordContestCopyWarning = async (req, res) => {
  try {
    const learnerId = req.user.id;
    const contestIdStr = String(req.params.contestId);

    const attempt = await QuizAttempt.findOneAndUpdate(
      { quizId: contestIdStr, learnerId, status: 'in_progress' },
      { $inc: { copyWarnings: 1 } },
      { new: true }
    );

    if (!attempt) {
      return res.status(404).json({ success: false, message: 'Active contest attempt not found.' });
    }

    if (attempt.copyWarnings <= 1) {
      return res.status(200).json({
        success: true,
        warning: true,
        submitted: false,
        copyWarnings: attempt.copyWarnings,
        message:
          'Copying contest questions or content is not permitted. This is your first warning. If you attempt to copy again, your contest will automatically be submitted with zero marks.'
      });
    }

    const now = new Date();
    const locked = await QuizAttempt.findOneAndUpdate(
      { _id: attempt._id, status: 'in_progress' },
      {
        $set: {
          status: 'graded',
          totalScore: 0,
          percentage: 0,
          passed: false,
          submittedAt: now,
          submittedDueToViolation: true,
          violationReason: 'REPEATED_COPY_ATTEMPT',
          violationTimestamp: now
        }
      },
      { new: true }
    );

    return res.status(200).json({
      success: true,
      warning: false,
      submitted: true,
      violationReason: 'REPEATED_COPY_ATTEMPT',
      attempt: locked || attempt,
      message: 'Your contest was automatically submitted with zero marks after repeated copy attempts.'
    });
  } catch (error) {
    console.error('recordContestCopyWarning error:', error);
    return res.status(500).json({ success: false, message: 'Failed to record copy warning.' });
  }
};

/**
 * POST /api/learners/weekly-challenges/:contestId/submit
 * Atomic submission for normal completion or confirmed violation (TAB_SWITCH / FULLSCREEN_EXIT / PAGE_HIDDEN).
 */
exports.submitContestAttempt = async (req, res) => {
  try {
    await syncContestStatuses();
    const learnerId = req.user.id;
    const contestIdStr = String(req.params.contestId);
    const { answers = {}, violationReason = null } = req.body;
    const now = new Date();

    const contest = await WeeklyContest.findById(req.params.contestId).lean();
    if (!contest) {
      return res.status(404).json({ success: false, message: 'Contest not found.' });
    }

    const isViolation = ['TAB_SWITCH', 'FULLSCREEN_EXIT', 'PAGE_HIDDEN', 'REPEATED_COPY_ATTEMPT'].includes(violationReason);

    let totalScore = 0;
    const maxScore = (contest.questions || []).reduce(
      (sum, q) => sum + (Number(q.marks) > 0 ? Number(q.marks) : 1),
      0
    );

    if (!isViolation) {
      for (const q of contest.questions || []) {
        const selected = answers[String(q._id)];
        if (selected !== undefined && Number(selected) === Number(q.correctOptionIndex)) {
          totalScore += Number(q.marks) > 0 ? Number(q.marks) : 1;
        }
      }
    }

    const percentage = maxScore > 0 ? Math.round((totalScore / maxScore) * 100) : 0;

    const updated = await QuizAttempt.findOneAndUpdate(
      { quizId: contestIdStr, learnerId, status: 'in_progress' },
      {
        $set: {
          status: 'graded',
          totalScore: isViolation ? 0 : totalScore,
          maxScore,
          percentage: isViolation ? 0 : percentage,
          passed: !isViolation && percentage >= 50,
          submittedAt: now,
          submittedDueToViolation: isViolation,
          violationReason: isViolation ? violationReason : null,
          violationTimestamp: isViolation ? now : null
        }
      },
      { new: true }
    );

    if (!updated) {
      const existing = await QuizAttempt.findOne({ quizId: contestIdStr, learnerId });
      if (!existing) {
        return res.status(404).json({ success: false, message: 'Contest attempt not found.' });
      }
      return res.status(200).json({
        success: true,
        alreadySubmitted: true,
        attempt: existing
      });
    }

    return res.status(200).json({
      success: true,
      attempt: updated,
      message: isViolation
        ? 'Your contest was automatically submitted with zero marks due to an examination rule violation.'
        : 'Contest submitted successfully!'
    });
  } catch (error) {
    console.error('submitContestAttempt error:', error);
    return res.status(500).json({ success: false, message: 'Failed to submit contest.' });
  }
};

/**
 * GET /api/learners/weekly-challenges/:contestId/leaderboard
 * Returns the complete eligible leaderboard for a contest (without exposing private emails).
 */
exports.getLearnerContestLeaderboard = async (req, res) => {
  try {
    const contest = await WeeklyContest.findById(req.params.contestId).select('title status').lean();
    if (!contest || ['DRAFT', 'CANCELLED'].includes(contest.status)) {
      return res.status(404).json({ success: false, message: 'Contest not found.' });
    }

    const attempts = await QuizAttempt.find({
      quizId: String(contest._id),
      status: { $ne: 'in_progress' }
    })
      .populate('learnerId', 'fullName username')
      .select('learnerId totalScore startedAt submittedAt')
      .sort({ totalScore: -1, submittedAt: 1 })
      .lean();

    const currentUserId = String(req.user?.id || '');
    const leaderboard = attempts.map((a, idx) => {
      const startMs = a.startedAt ? new Date(a.startedAt).getTime() : 0;
      const endMs = a.submittedAt ? new Date(a.submittedAt).getTime() : 0;
      const timeTakenSeconds = startMs && endMs && endMs >= startMs ? Math.round((endMs - startMs) / 1000) : 0;
      return {
        rank: idx + 1,
        quizName: contest.title,
        username: a.learnerId?.username || '-',
        studentName: a.learnerId?.fullName || 'Learner',
        marks: a.totalScore ?? 0,
        timeTakenSeconds,
        isCurrentUser: String(a.learnerId?._id || a.learnerId || '') === currentUserId
      };
    });

    return res.status(200).json({
      success: true,
      contestTitle: contest.title,
      leaderboard
    });
  } catch (error) {
    console.error('getLearnerContestLeaderboard error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load contest leaderboard.' });
  }
};

/**
 * GET /api/learners/contest-history
 * Returns only the authenticated learner's personal results from COMPLETED Weekly Contests, newest first.
 */
exports.getLearnerContestHistory = async (req, res) => {
  try {
    await syncContestStatuses();
    const learnerId = String(req.user.id);

    const completedContests = await WeeklyContest.find({ status: 'COMPLETED' })
      .select('title endTime')
      .sort({ endTime: -1 })
      .lean();

    if (completedContests.length === 0) {
      return res.status(200).json({ success: true, history: [] });
    }

    const contestIds = completedContests.map((c) => String(c._id));
    const allAttempts = await QuizAttempt.find({
      quizId: { $in: contestIds },
      status: { $ne: 'in_progress' }
    })
      .select('quizId learnerId totalScore maxScore startedAt submittedAt')
      .sort({ totalScore: -1, submittedAt: 1 })
      .lean();

    const attemptsByContest = new Map();
    for (const a of allAttempts) {
      if (!attemptsByContest.has(a.quizId)) attemptsByContest.set(a.quizId, []);
      attemptsByContest.get(a.quizId).push(a);
    }

    const history = [];
    for (const c of completedContests) {
      const list = attemptsByContest.get(String(c._id)) || [];
      const idx = list.findIndex((a) => String(a.learnerId) === learnerId);
      if (idx === -1) continue;

      const myAttempt = list[idx];
      const startMs = myAttempt.startedAt ? new Date(myAttempt.startedAt).getTime() : 0;
      const endMs = myAttempt.submittedAt ? new Date(myAttempt.submittedAt).getTime() : 0;
      const timeTakenSeconds = startMs && endMs && endMs >= startMs ? Math.round((endMs - startMs) / 1000) : 0;

      history.push({
        contestId: c._id,
        rank: idx + 1,
        contestName: c.title,
        marks: myAttempt.totalScore ?? 0,
        totalMarks: myAttempt.maxScore ?? 0,
        timeTakenSeconds,
        completedAt: c.endTime
      });
    }

    return res.status(200).json({ success: true, history });
  } catch (error) {
    console.error('getLearnerContestHistory error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load contest history.' });
  }
};
