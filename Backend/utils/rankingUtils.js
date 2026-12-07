/**
 * Centralized Global Ranking & Tie-Breaker Utility for UpSkillR
 * Applies uniformly across:
 *   - Course Quizzes (QuizAttempt)
 *   - Course Assessments & Course Aggregate Leaderboards (AssessmentAttempt + QuizAttempt)
 *   - Weekly Challenge Contests (ContestResult)
 *
 * Strict Sequential Ordering Priority (no shared ranks):
 *   1. Eligible non-disqualified entries before disqualified violation entries
 *   2. Marks / Score (descending — higher marks rank first)
 *   3. Time Taken (ascending — lower duration in seconds ranks first)
 *   4. Backend Submission Timestamp (ascending — earliest submittedAt ranks first)
 *   5. Deterministic Fallback ID (ascending code-point order on _id / attemptId / learnerId)
 */

/**
 * Resolves validated server-side completion duration in seconds without trusting client values.
 * Uses persisted validated duration when > 0, or derives from server-recorded startedAt & submittedAt.
 */
function resolveServerTimeTakenSeconds(entry) {
  if (!entry) return 0;

  const stored = Number(entry.timeTakenSeconds);
  if (Number.isFinite(stored) && stored > 0) {
    return Math.round(stored);
  }

  if (entry.startedAt && entry.submittedAt) {
    const startMs = new Date(entry.startedAt).getTime();
    const endMs = new Date(entry.submittedAt).getTime();
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs) {
      return Math.max(0, Math.round((endMs - startMs) / 1000));
    }
  }

  if (Number.isFinite(stored) && stored >= 0) {
    return Math.round(stored);
  }

  return 0;
}

/**
 * Resolves backend-recorded submission timestamp in epoch ms without fabricating current dates
 * for historical records lacking `submittedAt`. Falls back deterministically to server audit fields.
 */
function resolveSubmittedTimestampMs(entry) {
  if (!entry) return Number.MAX_SAFE_INTEGER;

  const candidates = [
    entry.submittedAt,
    entry.violationTimestamp,
    entry.updatedAt,
    entry.createdAt
  ];

  for (const raw of candidates) {
    if (!raw) continue;
    const ms = new Date(raw).getTime();
    if (Number.isFinite(ms)) {
      return ms;
    }
  }

  return Number.MAX_SAFE_INTEGER;
}

function resolveDeterministicFallbackId(entry) {
  if (!entry) return '';
  return String(entry._id || entry.attemptId || entry.learnerId || entry.id || '');
}

/**
 * Deterministic comparator enforcing:
 *   isDisqualified ASC -> marks DESC -> timeTakenSeconds ASC -> submittedAtMs ASC -> fallbackId ASC
 */
function compareNormalizedRankEntries(a, b) {
  if (Boolean(a.isDisqualified) !== Boolean(b.isDisqualified)) {
    return a.isDisqualified ? 1 : -1;
  }

  const marksDiff = b.marks - a.marks;
  if (Math.abs(marksDiff) > 1e-9) {
    return marksDiff;
  }

  if (a.timeTakenSeconds !== b.timeTakenSeconds) {
    return a.timeTakenSeconds - b.timeTakenSeconds;
  }

  if (a.submittedAtMs !== b.submittedAtMs) {
    return a.submittedAtMs - b.submittedAtMs;
  }

  if (a.fallbackId !== b.fallbackId) {
    return a.fallbackId < b.fallbackId ? -1 : 1;
  }

  const learnerA = String(a.learnerId || '');
  const learnerB = String(b.learnerId || '');
  if (learnerA !== learnerB) {
    return learnerA < learnerB ? -1 : 1;
  }

  return 0;
}

/**
 * Globally sorts entries using the universal tie-breaker rule and assigns strictly
 * unique sequential ranks (1, 2, 3, 4, ...). Shared ranks are never assigned.
 */
function rankEntriesSequentially(entries = [], normalizeEntry = null) {
  if (!Array.isArray(entries) || entries.length === 0) {
    return [];
  }

  const normalized = entries.map((entry) => {
    const custom = typeof normalizeEntry === 'function' ? normalizeEntry(entry) : {};
    const isDisqualified = Boolean(
      custom.isDisqualified !== undefined
        ? custom.isDisqualified
        : (entry?.submittedDueToViolation || entry?.status === 'disqualified')
    );

    const rawMarks = custom.marks !== undefined
      ? custom.marks
      : (entry?.totalScore ?? entry?.obtainedMarks ?? entry?.marks ?? 0);
    const marks = isDisqualified ? 0 : Math.max(0, Number(rawMarks) || 0);

    const timeTakenSeconds = custom.timeTakenSeconds !== undefined
      ? Math.max(0, Number(custom.timeTakenSeconds) || 0)
      : resolveServerTimeTakenSeconds(entry);

    const submittedAtMs = custom.submittedAtMs !== undefined
      ? custom.submittedAtMs
      : resolveSubmittedTimestampMs(entry);

    const fallbackId = custom.fallbackId !== undefined
      ? String(custom.fallbackId || '')
      : resolveDeterministicFallbackId(entry);

    const learnerId = custom.learnerId !== undefined
      ? String(custom.learnerId || '')
      : String(entry?.learnerId?._id || entry?.learnerId || '');

    return {
      original: entry,
      isDisqualified,
      marks,
      timeTakenSeconds,
      submittedAtMs,
      fallbackId,
      learnerId
    };
  });

  normalized.sort(compareNormalizedRankEntries);

  return normalized.map((item, idx) => {
    const rank = idx + 1;
    const base = item.original && typeof item.original === 'object' ? { ...item.original } : {};
    return {
      ...base,
      rank,
      finalRank: rank,
      timeTakenSeconds: item.timeTakenSeconds
    };
  });
}

/**
 * Slices an already globally ranked list for pagination without altering any entry's global rank.
 */
function paginateRankedEntries(rankedList = [], query = {}) {
  const totalRecords = rankedList.length;
  const hasExplicitLimit = query.limit !== undefined && query.limit !== null && String(query.limit).trim() !== '';

  if (!hasExplicitLimit) {
    return {
      items: rankedList,
      pagination: {
        currentPage: 1,
        pageSize: totalRecords || 10,
        limit: totalRecords || 10,
        totalRecords,
        totalLearners: totalRecords,
        totalPages: 1,
        hasPrevPage: false,
        hasNextPage: false
      }
    };
  }

  const pageSize = Math.min(Math.max(parseInt(query.limit, 10) || 10, 1), 100);
  const totalPages = Math.max(1, Math.ceil(totalRecords / pageSize));
  const currentPage = Math.min(Math.max(parseInt(query.page, 10) || 1, 1), totalPages);
  const start = (currentPage - 1) * pageSize;

  return {
    items: rankedList.slice(start, start + pageSize),
    pagination: {
      currentPage,
      pageSize,
      limit: pageSize,
      totalRecords,
      totalLearners: totalRecords,
      totalPages,
      hasPrevPage: currentPage > 1,
      hasNextPage: currentPage < totalPages
    }
  };
}

module.exports = {
  resolveServerTimeTakenSeconds,
  resolveSubmittedTimestampMs,
  resolveDeterministicFallbackId,
  compareNormalizedRankEntries,
  rankEntriesSequentially,
  paginateRankedEntries
};
