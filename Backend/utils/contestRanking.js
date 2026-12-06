/**
 * Single source of truth for Weekly Contest ranking, server-side time-taken
 * validation, pagination slicing, and podium reward mapping.
 *
 * Ranking priority:
 *   1. Eligible non-disqualified results before disqualified violations
 *   2. Obtained marks / totalScore (descending)
 *   3. Completion time / timeTakenSeconds (ascending)
 *   4. Competition ranking (1, 1, 3) when both marks and time taken are equal
 */

function isContestEntryDisqualified(entry) {
  return Boolean(
    entry?.submittedDueToViolation || entry?.status === 'disqualified'
  );
}

/**
 * Computes validated completion duration exclusively from server-side timestamps
 * (`startedAt` and `submittedAt`). Falls back to persisted non-negative `timeTakenSeconds`
 * only if timestamps are missing. Never trusts unvalidated client duration values.
 */
function resolveContestTimeTakenSeconds(entry) {
  if (!entry) return 0;

  if (entry.startedAt && entry.submittedAt) {
    const startMs = new Date(entry.startedAt).getTime();
    const endMs = new Date(entry.submittedAt).getTime();
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs >= startMs) {
      return Math.max(0, Math.round((endMs - startMs) / 1000));
    }
  }

  const stored = Number(entry.timeTakenSeconds);
  if (Number.isFinite(stored) && stored >= 0) {
    return Math.round(stored);
  }
  return 0;
}

/**
 * Sorts all submitted contest results globally and assigns standard competition ranks (1, 1, 3).
 * Both equal marks AND equal timeTakenSeconds receive identical rank; next distinct entry skips
 * to its 1-based position index (e.g., 1, 2, 3, 3, 5).
 */
function rankContestResults(entries = []) {
  if (!Array.isArray(entries) || entries.length === 0) {
    return [];
  }

  const normalized = entries.map((entry) => {
    const isDisqualified = isContestEntryDisqualified(entry);
    const totalScore = isDisqualified
      ? 0
      : Math.max(0, Number(entry.totalScore ?? entry.marks ?? 0));
    const timeTakenSeconds = resolveContestTimeTakenSeconds(entry);
    const submittedMs = entry.submittedAt ? new Date(entry.submittedAt).getTime() : Number.MAX_SAFE_INTEGER;
    const stableId = String(entry._id || entry.learnerId || '');

    return {
      ...entry,
      isDisqualified,
      totalScore,
      timeTakenSeconds,
      _submittedMs: Number.isNaN(submittedMs) ? Number.MAX_SAFE_INTEGER : submittedMs,
      _stableId: stableId
    };
  });

  normalized.sort((a, b) => {
    if (a.isDisqualified !== b.isDisqualified) {
      return a.isDisqualified ? 1 : -1;
    }
    if (b.totalScore !== a.totalScore) {
      return b.totalScore - a.totalScore;
    }
    if (a.timeTakenSeconds !== b.timeTakenSeconds) {
      return a.timeTakenSeconds - b.timeTakenSeconds;
    }
    if (a._submittedMs !== b._submittedMs) {
      return a._submittedMs - b._submittedMs;
    }
    return a._stableId.localeCompare(b._stableId);
  });

  let prevScore = null;
  let prevTime = null;
  let prevDisqualified = null;
  let prevRank = 1;

  return normalized.map((item, idx) => {
    let rank = 1;
    if (idx > 0) {
      const sameTier =
        item.isDisqualified === prevDisqualified &&
        item.totalScore === prevScore &&
        item.timeTakenSeconds === prevTime;

      rank = sameTier ? prevRank : idx + 1;
    }

    prevScore = item.totalScore;
    prevTime = item.timeTakenSeconds;
    prevDisqualified = item.isDisqualified;
    prevRank = rank;

    const cleanItem = { ...item };
    delete cleanItem._submittedMs;
    delete cleanItem._stableId;
    delete cleanItem.isDisqualified;

    return {
      ...cleanItem,
      rank,
      finalRank: rank
    };
  });
}

/**
 * Determines podium reward points from a learner's finalized competition rank.
 * Disqualified or 0-score submissions are strictly ineligible for rewards.
 */
function getPodiumRewardForRank(rank, rewards, entry) {
  if (!entry || isContestEntryDisqualified(entry)) return 0;
  const score = Number(entry.totalScore ?? entry.marks ?? 0);
  if (!Number.isFinite(score) || score <= 0) return 0;

  if (rank === 1) return Math.max(0, Number(rewards?.first ?? 0));
  if (rank === 2) return Math.max(0, Number(rewards?.second ?? 0));
  if (rank === 3) return Math.max(0, Number(rewards?.third ?? 0));
  return 0;
}

/**
 * Applies pagination AFTER global competition ranks have already been calculated.
 */
function paginateRankedResults(rankedList = [], { page, limit } = {}) {
  const totalRecords = rankedList.length;
  const hasPage = page !== undefined && page !== null && String(page).trim() !== '';
  const hasLimit = limit !== undefined && limit !== null && String(limit).trim() !== '';

  if (!hasPage && !hasLimit) {
    return {
      items: rankedList,
      pagination: {
        currentPage: 1,
        pageSize: totalRecords || 1,
        totalRecords,
        totalPages: 1
      }
    };
  }

  const pageSize = Math.min(200, Math.max(1, parseInt(limit, 10) || 20));
  const totalPages = Math.max(1, Math.ceil(totalRecords / pageSize));
  const currentPage = Math.min(totalPages, Math.max(1, parseInt(page, 10) || 1));
  const start = (currentPage - 1) * pageSize;

  return {
    items: rankedList.slice(start, start + pageSize),
    pagination: {
      currentPage,
      pageSize,
      totalRecords,
      totalPages
    }
  };
}

module.exports = {
  isContestEntryDisqualified,
  resolveContestTimeTakenSeconds,
  rankContestResults,
  getPodiumRewardForRank,
  paginateRankedResults
};
