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
