const DELETED_QA_AUTHOR_PATTERN = /^\s*deleted\s*(?:learner|user|account)\s*$/i;
const DELETED_QA_NOTIF_PREFIX = /^\s*deleted\s+(?:learner|user|account)(?=\s+asked:)/i;

const isDeletedQaAuthorName = (name) => {
  if (!name || typeof name !== 'string') return false;
  return DELETED_QA_AUTHOR_PATTERN.test(name);
};

const formatQaNotificationMessage = (message) => {
  if (!message || typeof message !== 'string') return message || '';
  return message.replace(DELETED_QA_NOTIF_PREFIX, 'Learner');
};

const resolveAuthorEntry = (entry, activeLearnerMap) => {
  if (!entry || typeof entry !== 'object') return entry;
  const uid = entry.userId ? String(entry.userId) : '';
  const activeLearner = uid ? activeLearnerMap.get(uid) : null;
  const isDeleted = !uid || !activeLearner || isDeletedQaAuthorName(entry.userName);

  const cleaned = { ...entry };
  // Never expose another user's ID in Q&A responses (question _id is kept for replies)
  delete cleaned.userId;
  delete cleaned.instructorId;

  if (isDeleted) {
    return {
      ...cleaned,
      userName: 'Learner',
      userAvatar: ''
    };
  }

  return {
    ...cleaned,
    userName: activeLearner.fullName || activeLearner.name || entry.userName || 'Learner',
    userAvatar: activeLearner.avatar || activeLearner.profilePhoto || entry.userAvatar || ''
  };
};

/**
 * Normalizes Course Q&A questions (and any nested replies) for safe display:
 * - Active learner authors retain their real name & avatar.
 * - Deleted/anonymized learner authors ALWAYS display as "Learner" with no PII or userId.
 * Strictly scoped to Course Q&A; does not alter Course Reviews.
 */
async function sanitizeCourseQuestionsForDisplay(questions, LearnerModel) {
  if (!Array.isArray(questions) || questions.length === 0) return [];

  const candidateIds = new Set();
  for (const q of questions) {
    if (q?.userId) candidateIds.add(String(q.userId));
    if (Array.isArray(q?.replies)) {
      for (const r of q.replies) {
        if (r?.userId) candidateIds.add(String(r.userId));
      }
    }
  }

  let activeLearnerMap = new Map();
  if (LearnerModel && candidateIds.size > 0) {
    const activeLearners = await LearnerModel.find({
      _id: { $in: Array.from(candidateIds) }
    })
      .select('_id fullName name avatar profilePhoto')
      .lean();
    activeLearnerMap = new Map(activeLearners.map((l) => [String(l._id), l]));
  }

  return questions.map((rawQ) => {
    const qObj = rawQ && typeof rawQ.toObject === 'function' ? rawQ.toObject() : { ...rawQ };
    const formatted = resolveAuthorEntry(qObj, activeLearnerMap);

    if (Array.isArray(formatted.replies)) {
      formatted.replies = formatted.replies.map((rawReply) => {
        const replyObj = rawReply && typeof rawReply.toObject === 'function' ? rawReply.toObject() : { ...rawReply };
        if (String(replyObj.authorRole || '').toLowerCase() === 'instructor') {
          return replyObj;
        }
        return resolveAuthorEntry(replyObj, activeLearnerMap);
      });
    }

    return formatted;
  });
}

module.exports = {
  isDeletedQaAuthorName,
  formatQaNotificationMessage,
  sanitizeCourseQuestionsForDisplay
};
