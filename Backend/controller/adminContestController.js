const WeeklyContest = require('../model/WeeklyContest');
const ContestResult = require('../model/ContestResult');
const PointTransaction = require('../model/PointTransaction');
const { syncLearnerPoints } = require('../services/pointsService');
const {
  resolveContestTimeTakenSeconds,
  rankContestResults,
  getPodiumRewardForRank,
  paginateRankedResults
} = require('../utils/contestRanking');
const { appCache } = require('../utils/memoryCache');

/**
 * Recomputes and stores competition `finalRank` (1, 1, 3) and server-validated
 * `timeTakenSeconds` across all non-in-progress ContestResult entries of a contest.
 */
async function syncContestRankings(contestId) {
  const results = await ContestResult.find({
    contestId,
    status: { $ne: 'in_progress' }
  })
    .select('_id finalRank learnerId totalScore status submittedDueToViolation timeTakenSeconds startedAt submittedAt')
    .lean();

  if (results.length === 0) return [];

  const ranked = rankContestResults(results);
  const bulkOps = [];

  for (const doc of ranked) {
    const prev = results.find((r) => String(r._id) === String(doc._id));
    if (
      !prev ||
      prev.finalRank !== doc.finalRank ||
      prev.timeTakenSeconds !== doc.timeTakenSeconds
    ) {
      bulkOps.push({
        updateOne: {
          filter: { _id: doc._id },
          update: {
            $set: {
              finalRank: doc.finalRank,
              timeTakenSeconds: doc.timeTakenSeconds
            }
          }
        }
      });
    }
  }

  if (bulkOps.length > 0) {
    await ContestResult.bulkWrite(bulkOps, { ordered: false });
  }

  return ranked;
}

/**
 * Allocates contest podium rewards idempotently from finalized ContestResult competition ranks
 * (1, 1, 3) once a contest transitions to COMPLETED.
 */
async function finalizeCompletedContestsAndRewards() {
  const pendingContests = await WeeklyContest.find({
    status: 'COMPLETED',
    rewardsProcessed: { $ne: true }
  })
    .select('_id title rewards')
    .lean();

  for (const contest of pendingContests) {
    // Atomic claim so concurrent calls cannot double-award points
    const claimed = await WeeklyContest.findOneAndUpdate(
      { _id: contest._id, status: 'COMPLETED', rewardsProcessed: { $ne: true } },
      { $set: { rewardsProcessed: true } },
      { new: true }
    ).lean();

    if (!claimed) continue;

    try {
      const ranked = await syncContestRankings(contest._id);
      const referenceId = `contest_${String(contest._id)}`;

      for (const entry of ranked) {
        const bonusPoints = getPodiumRewardForRank(entry.finalRank, contest.rewards, entry);
        if (bonusPoints <= 0) continue;

        try {
          await PointTransaction.create({
            learnerId: entry.learnerId,
            userId: entry.learnerId,
            points: bonusPoints,
            type: 'CONTEST_REWARD',
            activityType: 'contest_reward',
            referenceId,
            description: `Weekly Contest Rank #${entry.finalRank} reward: ${contest.title}`
          });
          await ContestResult.updateOne(
            { _id: entry._id },
            { $set: { rewardPointsAwarded: bonusPoints } }
          );
          await syncLearnerPoints(entry.learnerId);
        } catch (txErr) {
          if (txErr.code !== 11000) {
            console.warn('[CONTEST REWARD WARNING]', txErr.message);
          }
        }
      }
    } catch (err) {
      await WeeklyContest.updateOne(
        { _id: contest._id },
        { $set: { rewardsProcessed: false } }
      ).catch(() => {});
      console.error('[CONTEST REWARD ERROR]', err);
    }
  }
}

/**
 * Atomically transitions SCHEDULED -> LIVE and LIVE -> COMPLETED based on server UTC time,
 * and finalizes ContestResult rankings + reward allocation for completed contests.
 */
async function syncContestStatuses({ force = false } = {}) {
  const syncKey = 'contest:sync-statuses';
  if (!force && appCache.get(syncKey)) {
    return;
  }
  appCache.set(syncKey, true, 15000);

  const now = new Date();
  await Promise.all([
    WeeklyContest.updateMany(
      { status: 'SCHEDULED', startTime: { $lte: now }, endTime: { $gt: now } },
      { $set: { status: 'LIVE' } }
    ),
    WeeklyContest.updateMany(
      { status: { $in: ['SCHEDULED', 'LIVE'] }, endTime: { $lte: now } },
      { $set: { status: 'COMPLETED' } }
    )
  ]);
  await finalizeCompletedContestsAndRewards();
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

    const [contests, statusAgg] = await Promise.all([
      WeeklyContest.find(filter).select('-questions.correctOptionIndex').sort({ createdAt: -1 }).lean(),
      WeeklyContest.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }])
    ]);

    const statusCountMap = new Map(statusAgg.map((r) => [r._id, r.count]));
    const total = statusAgg.reduce((sum, r) => sum + r.count, 0);
    const stats = {
      total,
      scheduled: statusCountMap.get('SCHEDULED') || 0,
      live: statusCountMap.get('LIVE') || 0,
      completed: statusCountMap.get('COMPLETED') || 0,
      drafts: statusCountMap.get('DRAFT') || 0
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
 * Reads contest leaderboard strictly from ContestResult using unified global sequential ranking
 * (marks DESC -> time taken ASC -> submittedAt ASC -> fallback ID ASC) before pagination.
 */
exports.getContestDetails = async (req, res) => {
  try {
    await syncContestStatuses();
    const contest = await WeeklyContest.findById(req.params.id).lean();
    if (!contest) {
      return res.status(404).json({ success: false, message: 'Contest not found.' });
    }

    const results = await ContestResult.find({ contestId: contest._id })
      .select('-answers')
      .populate('learnerId', 'fullName email')
      .lean();

    const submittedRows = results.filter((r) => r.status !== 'in_progress');
    const inProgressRows = results.filter((r) => r.status === 'in_progress');

    const rankedSubmitted = rankContestResults(submittedRows).map((r) => ({
      _id: r._id,
      rank: r.rank,
      learnerName: r.learnerId?.fullName || r.learnerName || 'Learner',
      score: r.totalScore ?? 0,
      maxScore: r.maxScore ?? 0,
      percentage: r.percentage ?? 0,
      timeTakenSeconds: r.timeTakenSeconds,
      submittedAt: r.submittedAt,
      status: r.status,
      submittedDueToViolation: Boolean(r.submittedDueToViolation),
      violationReason: r.violationReason || null,
      rewardPointsAwarded: r.rewardPointsAwarded ?? 0
    }));

    const unrankedInProgress = inProgressRows.map((r) => ({
      _id: r._id,
      rank: null,
      learnerName: r.learnerId?.fullName || r.learnerName || 'Learner',
      score: r.totalScore ?? 0,
      maxScore: r.maxScore ?? 0,
      percentage: r.percentage ?? 0,
      timeTakenSeconds: 0,
      submittedAt: null,
      status: r.status,
      submittedDueToViolation: false,
      violationReason: null,
      rewardPointsAwarded: 0
    }));

    const allLeaderboardRows = [...rankedSubmitted, ...unrankedInProgress];
    const { items: leaderboard, pagination } = paginateRankedResults(allLeaderboardRows, req.query);

    return res.status(200).json({
      success: true,
      contest,
      leaderboard,
      pagination,
      summary: {
        totalParticipants: results.length,
        submittedAttempts: submittedRows.length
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

async function buildLearnerWeeklyChallengePayload(learnerId = null) {
  await syncContestStatuses();
  const now = new Date();

  let contest = await WeeklyContest.findOne({
    status: 'LIVE',
    $or: [{ endTime: null }, { endTime: { $gt: now } }]
  })
    .select('title description category coverImage status startTime endTime durationMinutes timezone rewards questions.marks')
    .sort({ startTime: 1 })
    .lean();

  if (!contest) {
    contest = await WeeklyContest.findOne({
      status: 'SCHEDULED',
      $or: [{ endTime: null }, { endTime: { $gt: now } }]
    })
      .select('title description category coverImage status startTime endTime durationMinutes timezone rewards questions.marks')
      .sort({ startTime: 1 })
      .lean();
  }

  if (!contest) {
    return {
      contest: null,
      serverTime: new Date().toISOString()
    };
  }

  const totalMarks = (contest.questions || []).reduce(
    (sum, q) => sum + (Number(q.marks) > 0 ? Number(q.marks) : 1),
    0
  );

  let myRank = null;
  if (learnerId) {
    const submittedResults = await ContestResult.find({
      contestId: contest._id,
      status: { $ne: 'in_progress' }
    })
      .select('learnerId totalScore status submittedDueToViolation timeTakenSeconds startedAt submittedAt')
      .lean();
    const ranked = rankContestResults(submittedResults);
    const mine = ranked.find((r) => String(r.learnerId) === String(learnerId));
    if (mine) myRank = mine.rank;
  }

  const resolvedEndTime = contest.endTime
    || (contest.startTime && contest.durationMinutes
      ? new Date(new Date(contest.startTime).getTime() + Number(contest.durationMinutes) * 60000)
      : null);

  return {
    serverTime: new Date().toISOString(),
    contest: {
      _id: contest._id,
      title: contest.title,
      description: contest.description,
      category: contest.category,
      coverImage: contest.coverImage || '',
      status: contest.status,
      startTime: contest.startTime,
      endTime: resolvedEndTime,
      durationMinutes: contest.durationMinutes,
      timezone: contest.timezone || 'Asia/Kolkata',
      rewards: contest.rewards,
      questionCount: (contest.questions || []).length,
      totalMarks,
      myRank
    }
  };
}
exports.buildLearnerWeeklyChallengePayload = buildLearnerWeeklyChallengePayload;

/**
 * GET /api/learners/weekly-challenge
 */
exports.getLearnerWeeklyChallenge = async (req, res) => {
  try {
    const payload = await buildLearnerWeeklyChallengePayload(req.user?.id || null);
    return res.status(200).json({
      success: true,
      ...payload
    });
  } catch (error) {
    console.error('getLearnerWeeklyChallenge error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load weekly challenge.' });
  }
};

/**
 * POST /api/learners/weekly-challenges/:contestId/start
 * Starts or resumes a contest attempt stored strictly in `ContestResult`.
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
    const totalMarks = (contest.questions || []).reduce(
      (sum, q) => sum + (Number(q.marks) > 0 ? Number(q.marks) : 1),
      0
    );

    let resultDoc = await ContestResult.findOne({ contestId: contest._id, learnerId });
    if (resultDoc && resultDoc.status !== 'in_progress') {
      return res.status(403).json({
        success: false,
        alreadySubmitted: true,
        result: resultDoc,
        attempt: resultDoc,
        message: resultDoc.submittedDueToViolation
          ? 'Your contest attempt was locked due to an examination violation.'
          : 'You have already submitted this contest.'
      });
    }

    if (!resultDoc) {
      try {
        resultDoc = await ContestResult.create({
          contestId: contest._id,
          contestQuizId: contest._id,
          contestTitle: contest.title,
          learnerId,
          learnerName: req.user.fullName || 'Learner',
          learnerEmail: req.user.email || '',
          status: 'in_progress',
          maxScore: totalMarks,
          startedAt: new Date()
        });
      } catch (dupErr) {
        if (dupErr.code !== 11000) throw dupErr;
        resultDoc = await ContestResult.findOne({ contestId: contest._id, learnerId });
        if (resultDoc && resultDoc.status !== 'in_progress') {
          return res.status(403).json({
            success: false,
            alreadySubmitted: true,
            result: resultDoc,
            attempt: resultDoc,
            message: resultDoc.submittedDueToViolation
              ? 'Your contest attempt was locked due to an examination violation.'
              : 'You have already submitted this contest.'
          });
        }
      }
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
      resultId: resultDoc._id,
      attemptId: resultDoc._id,
      copyWarnings: resultDoc.copyWarnings || 0,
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
 * Two-strike copy policy updated atomically on ContestResult.
 */
exports.recordContestCopyWarning = async (req, res) => {
  try {
    const learnerId = req.user.id;
    const contestId = req.params.contestId;

    const resultDoc = await ContestResult.findOneAndUpdate(
      { contestId, learnerId, status: 'in_progress' },
      { $inc: { copyWarnings: 1 } },
      { new: true }
    );

    if (!resultDoc) {
      return res.status(404).json({ success: false, message: 'Active contest attempt not found.' });
    }

    if (resultDoc.copyWarnings <= 1) {
      return res.status(200).json({
        success: true,
        warning: true,
        submitted: false,
        copyWarnings: resultDoc.copyWarnings,
        message:
          'Copying contest questions or content is not permitted. This is your first warning. If you attempt to copy again, your contest will automatically be submitted with zero marks.'
      });
    }

    const now = new Date();
    const timeTakenSeconds = resolveContestTimeTakenSeconds({
      startedAt: resultDoc.startedAt,
      submittedAt: now
    });

    const locked = await ContestResult.findOneAndUpdate(
      { _id: resultDoc._id, status: 'in_progress' },
      {
        $set: {
          status: 'disqualified',
          totalScore: 0,
          percentage: 0,
          passed: false,
          submittedAt: now,
          timeTakenSeconds,
          submittedDueToViolation: true,
          violationReason: 'REPEATED_COPY_ATTEMPT',
          violationTimestamp: now
        }
      },
      { new: true }
    );

    await syncContestRankings(contestId);

    const finalDoc = locked || resultDoc;
    return res.status(200).json({
      success: true,
      warning: false,
      submitted: true,
      violationReason: 'REPEATED_COPY_ATTEMPT',
      result: finalDoc,
      attempt: finalDoc,
      message: 'Your contest was automatically submitted with zero marks after repeated copy attempts.'
    });
  } catch (error) {
    console.error('recordContestCopyWarning error:', error);
    return res.status(500).json({ success: false, message: 'Failed to record copy warning.' });
  }
};

/**
 * POST /api/learners/weekly-challenges/:contestId/submit
 * Atomic submission stored strictly in ContestResult for normal completion or confirmed violation.
 */
exports.submitContestAttempt = async (req, res) => {
  try {
    await syncContestStatuses();
    const learnerId = req.user.id;
    const contestId = req.params.contestId;
    const { answers = {}, violationReason = null } = req.body;
    const now = new Date();

    const contest = await WeeklyContest.findById(contestId).lean();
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

    const existingActive = await ContestResult.findOne({
      contestId: contest._id,
      learnerId,
      status: 'in_progress'
    })
      .select('startedAt')
      .lean();

    const timeTakenSeconds = existingActive
      ? resolveContestTimeTakenSeconds({
          startedAt: existingActive.startedAt,
          submittedAt: now
        })
      : 0;

    const updated = await ContestResult.findOneAndUpdate(
      { contestId: contest._id, learnerId, status: 'in_progress' },
      {
        $set: {
          status: isViolation ? 'disqualified' : 'graded',
          totalScore: isViolation ? 0 : totalScore,
          maxScore,
          percentage: isViolation ? 0 : percentage,
          passed: !isViolation && percentage >= 50,
          submittedAt: now,
          timeTakenSeconds,
          answers: isViolation ? {} : answers,
          submittedDueToViolation: isViolation,
          violationReason: isViolation ? violationReason : null,
          violationTimestamp: isViolation ? now : null
        }
      },
      { new: true }
    );

    if (!updated) {
      const existing = await ContestResult.findOne({ contestId: contest._id, learnerId });
      if (!existing) {
        return res.status(404).json({ success: false, message: 'Contest attempt not found.' });
      }
      return res.status(200).json({
        success: true,
        alreadySubmitted: true,
        result: existing,
        attempt: existing
      });
    }

    const ranked = await syncContestRankings(contest._id);
    const rankedSelf = ranked.find((r) => String(r._id) === String(updated._id));
    const responseDoc = updated.toObject ? updated.toObject() : { ...updated };
    if (rankedSelf?.finalRank) responseDoc.finalRank = rankedSelf.finalRank;

    return res.status(200).json({
      success: true,
      result: responseDoc,
      attempt: responseDoc,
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
 * Computes global sequential ranks across all submitted ContestResult entries
 * (marks DESC -> time taken ASC -> submittedAt ASC -> fallback ID ASC) before pagination.
 */
exports.getLearnerContestLeaderboard = async (req, res) => {
  try {
    await syncContestStatuses();
    const contest = await WeeklyContest.findById(req.params.contestId).select('title status').lean();
    if (!contest || ['DRAFT', 'CANCELLED'].includes(contest.status)) {
      return res.status(404).json({ success: false, message: 'Contest not found.' });
    }

    const results = await ContestResult.find({
      contestId: contest._id,
      status: { $ne: 'in_progress' }
    })
      .populate('learnerId', 'fullName username')
      .select('learnerId learnerName totalScore timeTakenSeconds startedAt submittedAt status submittedDueToViolation violationReason')
      .lean();

    const rankedAll = rankContestResults(results);
    const { items: pageRows, pagination } = paginateRankedResults(rankedAll, req.query);

    const { toContestLeaderboardRow } = require('../utils/serializers');
    const currentUserId = String(req.user?.id || '');
    const leaderboard = pageRows.map((r) => toContestLeaderboardRow({
      rank: r.rank,
      quizName: contest.title,
      username: r.learnerId?.username || '-',
      studentName: r.learnerId?.fullName || r.learnerName || 'Learner',
      marks: r.totalScore ?? 0,
      timeTakenSeconds: r.timeTakenSeconds,
      status: r.status,
      submittedDueToViolation: Boolean(r.submittedDueToViolation),
      violationReason: r.violationReason || null,
      isCurrentUser: String(r.learnerId?._id || r.learnerId || '') === currentUserId
    }, contest.title));

    return res.status(200).json({
      success: true,
      contestTitle: contest.title,
      leaderboard,
      pagination
    });
  } catch (error) {
    console.error('getLearnerContestLeaderboard error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load contest leaderboard.' });
  }
};

/**
 * GET /api/learners/contest-history
 * Fetches only the authenticated learner's finalized ContestResult records for COMPLETED contests,
 * preserves competition ranks computed across all contest participants, sorts newest first,
 * and supports optional pagination without altering global ranks.
 */
exports.getLearnerContestHistory = async (req, res) => {
  try {
    await syncContestStatuses();
    const learnerId = req.user.id;

    const completedContests = await WeeklyContest.find({ status: 'COMPLETED' })
      .select('title endTime')
      .sort({ endTime: -1 })
      .lean();

    if (completedContests.length === 0) {
      return res.status(200).json({
        success: true,
        history: [],
        pagination: { currentPage: 1, pageSize: 10, totalRecords: 0, totalPages: 1 }
      });
    }

    const contestMap = new Map(completedContests.map((c) => [String(c._id), c]));
    const completedContestIds = completedContests.map((c) => c._id);

    // Fetch strictly the authenticated learner's finalized ContestResult rows
    const myFinalizedResults = await ContestResult.find({
      learnerId,
      contestId: { $in: completedContestIds },
      status: { $in: ['submitted', 'graded', 'disqualified'] }
    })
      .select('contestId learnerId totalScore maxScore timeTakenSeconds startedAt submittedAt finalRank status')
      .lean();

    if (myFinalizedResults.length === 0) {
      return res.status(200).json({
        success: true,
        history: [],
        pagination: { currentPage: 1, pageSize: 10, totalRecords: 0, totalPages: 1 }
      });
    }

    const participatedContestIds = myFinalizedResults.map((r) => r.contestId);

    // Fetch all eligible finalized results only for the contests this learner joined
    // so competition ranking always reflects all participants across the contest.
    const allParticipantsForMyContests = await ContestResult.find({
      contestId: { $in: participatedContestIds },
      status: { $in: ['submitted', 'graded', 'disqualified'] }
    })
      .select('contestId learnerId totalScore maxScore timeTakenSeconds startedAt submittedAt status submittedDueToViolation')
      .lean();

    const byContest = new Map();
    for (const r of allParticipantsForMyContests) {
      const cid = String(r.contestId);
      if (!byContest.has(cid)) byContest.set(cid, []);
      byContest.get(cid).push(r);
    }

    const history = [];
    for (const c of completedContests) {
      const entries = byContest.get(String(c._id));
      if (!entries || entries.length === 0) continue;

      const ranked = rankContestResults(entries);
      const mine = ranked.find((r) => String(r.learnerId) === String(learnerId));
      if (!mine) continue;

      history.push({
        contestId: c._id,
        rank: mine.rank,
        contestName: c.title,
        marks: mine.totalScore ?? 0,
        totalMarks: mine.maxScore ?? 0,
        timeTakenSeconds: mine.timeTakenSeconds,
        completedAt: c.endTime || mine.submittedAt
      });
    }

    history.sort(
      (a, b) => new Date(b.completedAt || 0).getTime() - new Date(a.completedAt || 0).getTime()
    );

    const { items: paginatedHistory, pagination } = paginateRankedResults(history, req.query);

    return res.status(200).json({
      success: true,
      history: paginatedHistory,
      pagination
    });
  } catch (error) {
    console.error('getLearnerContestHistory error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load contest history.' });
  }
};

exports.syncContestStatuses = syncContestStatuses;
exports.syncContestRankings = syncContestRankings;
exports.finalizeCompletedContestsAndRewards = finalizeCompletedContestsAndRewards;
