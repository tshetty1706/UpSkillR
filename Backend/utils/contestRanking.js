const {
  resolveServerTimeTakenSeconds,
  rankEntriesSequentially,
  paginateRankedEntries
} = require('./rankingUtils');

/**
 * Single source of truth for Weekly Contest ranking, server-side time-taken
 * validation, pagination slicing, and podium reward mapping.
 *
 * Ranking priority (strictly unique sequential ranks, no shared ranks):
 *   1. Eligible non-disqualified results before disqualified violations
 *   2. Obtained marks / totalScore (descending)
 *   3. Completion time / timeTakenSeconds (ascending)
 *   4. Backend submission timestamp / submittedAt (ascending)
 *   5. Deterministic result/learner ID fallback (ascending)
 */

function isContestEntryDisqualified(entry) {
  return Boolean(
    entry?.submittedDueToViolation || entry?.status === 'disqualified'
  );
}

function resolveContestTimeTakenSeconds(entry) {
  if (!entry) return 0;

  if (entry.startedAt && entry.submittedAt) {
    const startMs = new Date(entry.startedAt).getTime();
    const endMs = new Date(entry.submittedAt).getTime();
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs >= startMs) {
      return Math.max(0, Math.round((endMs - startMs) / 1000));
    }
  }

  return resolveServerTimeTakenSeconds(entry);
}

/**
 * Globally ranks all submitted contest results sequentially (1, 2, 3, 4...).
 * Shared ranks are never assigned.
 */
function rankContestResults(entries = []) {
  return rankEntriesSequentially(entries, (entry) => ({
    isDisqualified: isContestEntryDisqualified(entry),
    marks: isContestEntryDisqualified(entry) ? 0 : Math.max(0, Number(entry?.totalScore ?? entry?.marks ?? 0)),
    timeTakenSeconds: resolveContestTimeTakenSeconds(entry),
    fallbackId: String(entry?._id || entry?.learnerId?._id || entry?.learnerId || '')
  }));
}

/**
 * Determines podium reward points from a learner's final sequential rank (1, 2, 3).
 * Disqualified violation entries are never eligible for podium rewards.
 */
function getPodiumRewardForRank(rank, rewards, entry) {
  if (isContestEntryDisqualified(entry)) return 0;
  if (!rewards) return 0;
  if (rank === 1) return Math.max(0, Number(rewards.first ?? 20) || 0);
  if (rank === 2) return Math.max(0, Number(rewards.second ?? 10) || 0);
  if (rank === 3) return Math.max(0, Number(rewards.third ?? 5) || 0);
  return 0;
}

/**
 * Applies pagination AFTER global sequential ranking so a learner's rank stays constant across pages.
 */
function paginateRankedResults(rankedList = [], query = {}) {
  return paginateRankedEntries(rankedList, query);
}

module.exports = {
  isContestEntryDisqualified,
  resolveContestTimeTakenSeconds,
  rankContestResults,
  getPodiumRewardForRank,
  paginateRankedResults
};
