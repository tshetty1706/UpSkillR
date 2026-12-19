/**
 * Shared response serializers enforcing strict field allow-lists.
 * Prevents internal DB fields, secrets, OTP/deletion metadata, and duplicate aliases
 * from ever reaching API responses.
 */

const INTERNAL_STRIP_KEYS = [
  '__v',
  'password',
  'googleId',
  'githubId',
  'verificationOtp',
  'otpExpiresAt',
  'otpPurpose',
  'otpAttempts',
  'otpChallengeId',
  'otpResendCooldownUntil',
  'resetPasswordOtp',
  'resetPasswordExpires',
  'resetPasswordAttempts',
  'resetPasswordCooldown',
  'deleteAccountOtp',
  'deleteAccountOtpExpires',
  'deleteAccountOtpAttempts',
  'deleteAccountOtpCooldown',
  'deleteAccountOtpPurpose',
  'deleteAccountAuthToken',
  'deleteAccountAuthExpires',
  'deleteAccountAuthUsed',
  'deletionStatus',
  'passwordChangedAt',
  'activityLog',
  'emailNotifications'
];

/**
 * Safety-net helper for Mongoose schema toJSON transforms.
 */
function stripInternalSchemaFields(_doc, ret) {
  if (!ret || typeof ret !== 'object') return ret;
  for (const key of INTERNAL_STRIP_KEYS) {
    if (key in ret) delete ret[key];
  }
  return ret;
}

/**
 * Strict allow-list serializer for session/auth endpoints (/me, login, OTP verify, OAuth).
 * Excludes heavy profile arrays (education, experience, badges) and all internal/secret fields.
 * Never includes a "token" field.
 */
function toSessionUser(user, extra = {}) {
  if (!user) return null;
  const src = user.toObject ? user.toObject() : user;
  const id = String(extra.id ?? src.id ?? src._id ?? '');
  const role = String(extra.role ?? src.role ?? '').toLowerCase();
  const fullName = src.fullName || src.name || (role === 'admin' ? 'Administrator' : '');
  const username = src.username || '';
  const displayName = fullName || username || (role === 'admin' ? 'Administrator' : 'User');

  if (role === 'admin') {
    return {
      id: 'admin',
      role: 'admin',
      fullName: fullName || 'Administrator',
      displayName: displayName || 'Administrator',
      username: username || process.env.ADMIN_USERNAME || 'UpskillrAdmin',
      email: src.email || '',
      isVerified: true
    };
  }

  const base = {
    id,
    _id: id,
    role,
    fullName,
    displayName,
    username,
    email: src.email || '',
    avatar: src.avatar || '',
    isVerified: Boolean(src.isVerified)
  };

  if (src.authProvider) {
    base.authProvider = src.authProvider;
  }

  if (role === 'learner') {
    base.points = Number(extra.points ?? src.points ?? 0);
    base.currentStreak = Number(extra.currentStreak ?? src.currentStreak ?? 0);
    base.longestStreak = Number(extra.longestStreak ?? src.longestStreak ?? 0);
    if (src.createdAt) base.createdAt = src.createdAt;
  } else if (role === 'instructor') {
    base.applicationStatus = extra.applicationStatus ?? src.applicationStatus ?? 'not_started';
    base.accountStatus = extra.accountStatus ?? src.accountStatus ?? 'active';
    if (extra.pauseReason || src.pauseReason) {
      base.pauseReason = extra.pauseReason ?? src.pauseReason;
    }
    if (extra.changesRequestedReason || src.changesRequestedReason) {
      base.changesRequestedReason = extra.changesRequestedReason ?? src.changesRequestedReason;
    }
    if (extra.rejectionReason || src.rejectionReason) {
      base.rejectionReason = extra.rejectionReason ?? src.rejectionReason;
    }
    if (src.designation) {
      base.designation = src.designation;
    }
  }

  return base;
}

/**
 * Strict allow-list serializer for a Course Leaderboard row.
 * Removes learnerId, duplicate aliases, and internal ranking/timing metadata.
 */
function toCourseLeaderboardRow(entry) {
  if (!entry) return null;
  const isCurrentUser = Boolean(entry.isCurrentUser);
  return {
    rank: entry.rank,
    displayName: entry.displayName,
    avatar: entry.avatar || '',
    hasAttemptedQuiz: Boolean(entry.hasAttemptedQuiz),
    quizMarks: entry.hasAttemptedQuiz ? (entry.quizMarks ?? 0) : 0,
    quizTotalPossibleMarks: entry.quizTotalPossibleMarks ?? 0,
    quizPercentage: entry.quizPercentage ?? null,
    hasAttemptedAssessment: Boolean(entry.hasAttemptedAssessment),
    assessmentMarks: entry.hasAttemptedAssessment ? (entry.assessmentMarks ?? null) : null,
    assessmentTotalPossibleMarks: entry.hasAttemptedAssessment ? (entry.assessmentTotalPossibleMarks ?? 0) : 0,
    assessmentPercentage: entry.assessmentPercentage ?? null,
    overallMarks: entry.overallEarnedMarks ?? entry.overallMarks ?? 0,
    overallTotalPossibleMarks: entry.overallPossibleMarks ?? entry.overallTotalPossibleMarks ?? 0,
    overallPercentage: entry.overallPerformance ?? entry.overallPercentage ?? 0,
    isCurrentUser
  };
}

/**
 * Strict allow-list serializer for the current user's standing summary card on the course leaderboard.
 */
function toCourseLeaderboardUserRank(entry, { page = 1, totalEligibleParticipants = 0 } = {}) {
  if (!entry) return null;
  return {
    rank: entry.rank,
    page,
    totalEligibleParticipants,
    displayName: entry.displayName,
    hasAttemptedQuiz: Boolean(entry.hasAttemptedQuiz),
    quizMarks: entry.hasAttemptedQuiz ? (entry.quizMarks ?? 0) : 0,
    quizTotalPossibleMarks: entry.quizTotalPossibleMarks ?? 0,
    quizPercentage: entry.quizPercentage ?? null,
    hasAttemptedAssessment: Boolean(entry.hasAttemptedAssessment),
    assessmentMarks: entry.hasAttemptedAssessment ? (entry.assessmentMarks ?? null) : null,
    assessmentTotalPossibleMarks: entry.hasAttemptedAssessment ? (entry.assessmentTotalPossibleMarks ?? 0) : 0,
    assessmentPercentage: entry.assessmentPercentage ?? null,
    overallMarks: entry.overallEarnedMarks ?? entry.overallMarks ?? 0,
    overallTotalPossibleMarks: entry.overallPossibleMarks ?? entry.overallTotalPossibleMarks ?? 0,
    overallPercentage: entry.overallPerformance ?? entry.overallPercentage ?? 0
  };
}

/**
 * Strict allow-list serializer for a Quiz Leaderboard row (no learnerId, no attemptId for others).
 */
function toQuizLeaderboardRow(entry) {
  if (!entry) return null;
  return {
    rank: entry.rank,
    name: entry.name,
    avatar: entry.avatar || '',
    score: entry.score ?? 0,
    maxScore: entry.maxScore ?? 0,
    percentage: entry.percentage ?? 0,
    correctCount: entry.correctCount ?? 0,
    incorrectCount: entry.incorrectCount ?? 0,
    timeTakenSeconds: entry.timeTakenSeconds ?? 0,
    isCurrentUser: Boolean(entry.isCurrentUser)
  };
}

/**
 * Strict allow-list serializer for an Assessment Leaderboard row.
 */
function toAssessmentLeaderboardRow(entry) {
  if (!entry) return null;
  return {
    rank: entry.rank,
    name: entry.name,
    avatar: entry.avatar || '',
    obtainedMarks: entry.obtainedMarks ?? 0,
    totalMarks: entry.totalMarks ?? 0,
    percentage: entry.percentage ?? 0,
    resultStatus: entry.resultStatus,
    timeTakenSeconds: entry.timeTakenSeconds ?? 0,
    isCurrentUser: Boolean(entry.isCurrentUser)
  };
}

/**
 * Strict allow-list serializer for a Weekly Contest Leaderboard row.
 * Hides violationReason on other users' rows.
 */
function toContestLeaderboardRow(entry, contestTitle = '') {
  if (!entry) return null;
  const isCurrentUser = Boolean(entry.isCurrentUser);
  const row = {
    rank: entry.rank,
    quizName: contestTitle || entry.quizName || '',
    username: entry.username || '-',
    studentName: entry.studentName || 'Learner',
    marks: entry.marks ?? 0,
    timeTakenSeconds: entry.timeTakenSeconds ?? 0,
    status: entry.status,
    submittedDueToViolation: Boolean(entry.submittedDueToViolation),
    isCurrentUser
  };
  if (isCurrentUser && entry.violationReason) {
    row.violationReason = entry.violationReason;
  }
  return row;
}

module.exports = {
  INTERNAL_STRIP_KEYS,
  stripInternalSchemaFields,
  toSessionUser,
  toCourseLeaderboardRow,
  toCourseLeaderboardUserRank,
  toQuizLeaderboardRow,
  toAssessmentLeaderboardRow,
  toContestLeaderboardRow
};
