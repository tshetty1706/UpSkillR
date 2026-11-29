const DELETED_QA_AUTHOR_PATTERN = /^\s*deleted\s*(?:learner|user|account)\s*$/i;
const DELETED_QA_NOTIF_PREFIX = /^\s*deleted\s+(?:learner|user|account)(?=\s+asked:)/i;

/**
 * Resolves the display author name strictly for Course Q&A contributions.
 * Replaces deleted-account labels (e.g. "Deleted Learner") or empty names with "Learner".
 */
export const getQaAuthorName = (entry) => {
  const raw = typeof entry === 'string' ? entry : entry?.userName;
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed || DELETED_QA_AUTHOR_PATTERN.test(trimmed)) {
    return 'Learner';
  }
  return trimmed;
};

/**
 * Resolves the avatar URL for Course Q&A authors, hiding any avatar for deleted accounts.
 */
export const getQaAuthorAvatar = (entry) => {
  if (!entry || typeof entry !== 'object') return '';
  const rawName = typeof entry.userName === 'string' ? entry.userName.trim() : '';
  if (DELETED_QA_AUTHOR_PATTERN.test(rawName)) {
    return '';
  }
  return entry.userAvatar || '';
};

/**
 * Normalizes Course Q&A notification text so legacy "Deleted Learner asked: ..."
 * entries render cleanly as "Learner asked: ...".
 */
export const formatQaNotificationMessage = (message) => {
  if (!message || typeof message !== 'string') return message || '';
  return message.replace(DELETED_QA_NOTIF_PREFIX, 'Learner');
};
