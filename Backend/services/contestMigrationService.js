const WeeklyContest = require('../model/WeeklyContest');
const QuizAttempt = require('../model/QuizAttempt');
const ContestResult = require('../model/ContestResult');
const Course = require('../model/Course');
const { resolveContestTimeTakenSeconds, rankContestResults } = require('../utils/contestRanking');

const VALID_CONTEST_STATUSES = new Set(['in_progress', 'submitted', 'graded', 'disqualified']);

function computeTimeTakenSeconds(startedAt, submittedAt, existingSeconds = 0) {
  return resolveContestTimeTakenSeconds({ startedAt, submittedAt, timeTakenSeconds: existingSeconds });
}

/**
 * Safely and idempotently migrates legacy WeeklyContest attempts erroneously
 * stored in `quiz_attempts` (`QuizAttempt`) into `contest_results` (`ContestResult`).
 * Ordinary course/module quiz attempts are strictly left untouched.
 * Only deletes a migrated contest record from `QuizAttempt` AFTER verifying its fields in `ContestResult`.
 */
async function migrateContestAttemptsToContestResults() {
  const contests = await WeeklyContest.find({})
    .select('_id title')
    .lean();

  if (!Array.isArray(contests) || contests.length === 0) {
    return { scanned: 0, migrated: 0, skippedExisting: 0, removedFromQuizAttempt: 0 };
  }

  const contestMap = new Map(contests.map((c) => [String(c._id), c]));
  const contestIds = contests.map((c) => c._id);

  // Confirm none of those IDs collide with an ordinary Course document
  const matchingCourses = await Course.find({ _id: { $in: contestIds } })
    .select('_id')
    .lean();
  const realCourseIdSet = new Set(matchingCourses.map((c) => String(c._id)));

  const candidateAttempts = await QuizAttempt.find({
    $or: [
      { quizId: { $in: contestIds } },
      { courseId: { $in: contestIds } }
    ]
  }).lean();

  if (candidateAttempts.length === 0) {
    return { scanned: 0, migrated: 0, skippedExisting: 0, removedFromQuizAttempt: 0 };
  }

  let migrated = 0;
  let skippedExisting = 0;
  let removedFromQuizAttempt = 0;

  for (const doc of candidateAttempts) {
    // Only process records that belong strictly to a WeeklyContest (never ordinary courses)
    if (doc.courseId && realCourseIdSet.has(String(doc.courseId))) {
      continue;
    }

    const contest =
      contestMap.get(String(doc.quizId)) ||
      contestMap.get(String(doc.courseId));

    if (!contest || !doc.learnerId) {
      continue;
    }

    const isViolation = Boolean(doc.submittedDueToViolation);
    const normalizedStatus = isViolation
      ? 'disqualified'
      : VALID_CONTEST_STATUSES.has(doc.status)
        ? doc.status
        : 'graded';

    const expectedTimeTaken = computeTimeTakenSeconds(
      doc.startedAt,
      doc.submittedAt,
      doc.timeTakenSeconds
    );
    const expectedScore = isViolation ? 0 : Number(doc.totalScore ?? 0);
    const expectedMaxScore = Number(doc.maxScore ?? 0);
    const expectedPercentage = isViolation ? 0 : Number(doc.percentage ?? 0);

    let targetResult = await ContestResult.findOne({
      contestId: contest._id,
      learnerId: doc.learnerId
    }).lean();

    if (!targetResult) {
      const created = await ContestResult.create({
        contestId: contest._id,
        contestQuizId: contest._id,
        contestTitle: contest.title || doc.quizTitle || 'Weekly Contest',
        learnerId: doc.learnerId,
        learnerName: doc.learnerName || 'Learner',
        learnerEmail: doc.learnerEmail || '',
        startedAt: doc.startedAt || doc.createdAt || new Date(),
        submittedAt: doc.submittedAt || null,
        timeTakenSeconds: expectedTimeTaken,
        totalScore: expectedScore,
        maxScore: expectedMaxScore,
        percentage: expectedPercentage,
        passed: Boolean(!isViolation && expectedPercentage >= 50),
        status: normalizedStatus,
        submittedDueToViolation: isViolation,
        violationReason: isViolation ? (doc.violationReason || null) : null,
        copyWarnings: Number(doc.copyWarnings ?? 0),
        violationTimestamp: doc.violationTimestamp || null,
        answers: doc.answers || {},
        migratedFromQuizAttemptId: doc._id
      });
      targetResult = created.toObject ? created.toObject() : created;
      migrated += 1;
    } else {
      skippedExisting += 1;
    }

    // Strict verification in ContestResult before deleting from QuizAttempt
    const verified = await ContestResult.findOne({
      contestId: contest._id,
      learnerId: doc.learnerId
    }).lean();

    const isVerified =
      verified &&
      String(verified.contestId) === String(contest._id) &&
      String(verified.learnerId) === String(doc.learnerId) &&
      Number(verified.totalScore) === Number(targetResult.totalScore) &&
      Number(verified.maxScore) === Number(targetResult.maxScore) &&
      Boolean(verified.submittedDueToViolation) === Boolean(targetResult.submittedDueToViolation);

    if (isVerified) {
      const delRes = await QuizAttempt.deleteOne({ _id: doc._id });
      removedFromQuizAttempt += delRes.deletedCount || 0;
    }
  }

  // Recompute competition rankings on any contests that had migrated results
  const touchedContestIds = [...new Set(candidateAttempts.map((d) => String(d.quizId || d.courseId)))];
  for (const cid of touchedContestIds) {
    if (!contestMap.has(cid)) continue;
    const rows = await ContestResult.find({ contestId: cid, status: { $ne: 'in_progress' } }).lean();
    const ranked = rankContestResults(rows);
    if (ranked.length > 0) {
      await ContestResult.bulkWrite(
        ranked.map((r) => ({
          updateOne: {
            filter: { _id: r._id },
            update: { $set: { finalRank: r.finalRank, timeTakenSeconds: r.timeTakenSeconds } }
          }
        })),
        { ordered: false }
      );
    }
  }

  return {
    scanned: candidateAttempts.length,
    migrated,
    skippedExisting,
    removedFromQuizAttempt
  };
}

module.exports = {
  computeTimeTakenSeconds,
  migrateContestAttemptsToContestResults
};
