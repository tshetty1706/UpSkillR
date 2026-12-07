const crypto = require('crypto');
const Learner = require('../model/Learner');

const USERNAME_REGEX = /^[a-z0-9_]{3,20}$/;
const MIN_USERNAME_LENGTH = 3;
const MAX_USERNAME_LENGTH = 20;
const FALLBACK_BASE = 'learner';

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Normalizes a candidate username input (removes leading '@', trims whitespace, lowercases).
 */
const normalizeUsernameInput = (value) => {
  if (typeof value !== 'string') return '';
  return value.replace(/^@+/, '').trim().toLowerCase();
};

/**
 * Builds a clean [a-z0-9_] username base from the learner's provided full name.
 * Strips diacritics, spaces, and disallowed special characters while respecting the 20-char cap.
 */
const sanitizeUsernameBase = (fullName) => {
  const raw = typeof fullName === 'string' ? fullName : '';
  const ascii = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  let cleaned = ascii
    .replace(/[^a-z0-9_]+/g, '')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');

  if (!cleaned) {
    return { base: FALLBACK_BASE, usedFallback: true };
  }

  return {
    base: cleaned.slice(0, MAX_USERNAME_LENGTH).replace(/_+$/g, '') || FALLBACK_BASE,
    usedFallback: false
  };
};

/**
 * Joins a base and suffix safely so the resulting username is 3-20 chars and matches USERNAME_REGEX.
 */
const buildCandidateWithSuffix = (base, suffix) => {
  const cleanSuffix = String(suffix || '').toLowerCase().replace(/[^a-z0-9_]/g, '');
  const maxPrefixLen = Math.max(1, MAX_USERNAME_LENGTH - cleanSuffix.length);
  let prefix = String(base || FALLBACK_BASE).slice(0, maxPrefixLen).replace(/_+$/g, '');
  if (!prefix) {
    prefix = FALLBACK_BASE.slice(0, maxPrefixLen);
  }
  const combined = `${prefix}${cleanSuffix}`.slice(0, MAX_USERNAME_LENGTH);
  if (USERNAME_REGEX.test(combined)) {
    return combined;
  }
  return null;
};

const isUsernameDuplicateKeyError = (err) => {
  if (!err || err.code !== 11000) return false;
  if (err.keyPattern && err.keyPattern.username) return true;
  if (err.keyValue && Object.prototype.hasOwnProperty.call(err.keyValue, 'username')) return true;
  const msg = String(err.message || '');
  return msg.includes('username_1') || msg.includes('username');
};

/**
 * Dynamically generates a unique username matching /^[a-z0-9_]{3,20}$/ from a learner's name.
 *
 * Strategy:
 * 1. When base is already >= 3 chars and attempt === 0, try the bare base first (e.g., "aartisingh").
 * 2. Otherwise query existing usernames sharing the base prefix in one query and pick the first
 *    unused variation with padded digits (e.g., "aartisingh01", "aartisingh02", ...).
 * 3. On concurrent retry (attempt > 0) or exhausted numeric slots, pick a short random suffix
 *    so parallel signups never contend on the same candidate.
 */
const generateUniqueLearnerUsername = async (fullName, options = {}) => {
  const {
    excludeLearnerId = null,
    attempt = 0,
    LearnerModel = Learner
  } = options;

  const { base, usedFallback } = sanitizeUsernameBase(fullName);

  const buildFilter = (usernameQuery) => {
    const filter = { username: usernameQuery };
    if (excludeLearnerId) {
      filter._id = { $ne: excludeLearnerId };
    }
    return filter;
  };

  // Candidate 0: exact clean base (only when >= 3 chars, not a non-Latin empty fallback, and not a race retry)
  if (attempt === 0 && !usedFallback && base.length >= MIN_USERNAME_LENGTH && USERNAME_REGEX.test(base)) {
    const taken = await LearnerModel.exists(buildFilter(base));
    if (!taken) {
      return base;
    }
  }

  // Query all taken usernames sharing a safe prefix (up to first 14 chars so shorter truncated bases are still caught)
  const searchPrefix = base.slice(0, Math.min(base.length, 14));
  const prefixDocs = await LearnerModel.find(
    buildFilter(new RegExp(`^${escapeRegex(searchPrefix)}`))
  )
    .select('username')
    .lean();

  const takenSet = new Set(
    prefixDocs
      .map((d) => (typeof d.username === 'string' ? d.username.toLowerCase() : ''))
      .filter(Boolean)
  );

  // Also try bare fallback base (e.g. "learner") only if not already tried and attempt === 0
  if (attempt === 0 && !usedFallback && base.length >= MIN_USERNAME_LENGTH && USERNAME_REGEX.test(base) && !takenSet.has(base)) {
    return base;
  }

  // On initial pass (attempt === 0), sequentially try readable 2-digit suffixes 01..99
  if (attempt === 0) {
    for (let num = 1; num <= 99; num += 1) {
      const suffix = String(num).padStart(2, '0');
      const candidate = buildCandidateWithSuffix(base, suffix);
      if (candidate && !takenSet.has(candidate)) {
        const exists = await LearnerModel.exists(buildFilter(candidate));
        if (!exists) return candidate;
        takenSet.add(candidate);
      }
    }
  }

  // High-collision or concurrent-retry fallback: randomized numeric/hex suffixes
  for (let i = 0; i < 40; i += 1) {
    const entropy = i < 20
      ? String(crypto.randomInt(10, 9999)).padStart(2, '0')
      : crypto.randomBytes(3).toString('hex');
    const candidate = buildCandidateWithSuffix(base, entropy);
    if (candidate && !takenSet.has(candidate)) {
      const exists = await LearnerModel.exists(buildFilter(candidate));
      if (!exists) return candidate;
      takenSet.add(candidate);
    }
  }

  // Ultimate deterministic-length fallback
  const fallback = buildCandidateWithSuffix(FALLBACK_BASE, crypto.randomBytes(4).toString('hex'));
  if (!fallback) {
    throw new Error('Failed to generate a valid unique learner username.');
  }
  return fallback;
};

/**
 * Creates a Learner document with an auto-generated unique username, automatically retrying
 * with a fresh suffix if a concurrent registration wins the same username (MongoDB E11000).
 */
const createLearnerWithUniqueUsername = async (buildLearnerPayload, fullName, LearnerModel = Learner) => {
  const maxAttempts = 8;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const username = await generateUniqueLearnerUsername(fullName, { attempt, LearnerModel });
    const payload = typeof buildLearnerPayload === 'function'
      ? buildLearnerPayload(username)
      : { ...buildLearnerPayload, username };

    try {
      const doc = await LearnerModel.create(payload);
      return doc;
    } catch (err) {
      if (isUsernameDuplicateKeyError(err) && attempt < maxAttempts - 1) {
        continue;
      }
      throw err;
    }
  }

  throw new Error('Exhausted attempts while generating a unique learner username.');
};

/**
 * Idempotently assigns unique auto-generated usernames to existing Learner records whose
 * username field is missing, null, or blank. Never overwrites existing valid usernames.
 */
const backfillMissingLearnerUsernames = async (LearnerModel = Learner) => {
  const missingFilter = {
    $or: [
      { username: { $exists: false } },
      { username: null },
      { username: '' },
      { username: /^\s*$/ }
    ]
  };

  const learnersMissingUsername = await LearnerModel.find(missingFilter)
    .select('_id fullName email username')
    .sort({ createdAt: 1 })
    .lean();

  let updatedCount = 0;
  let skippedCount = 0;

  for (const learnerDoc of learnersMissingUsername) {
    let assigned = false;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const candidate = await generateUniqueLearnerUsername(
        learnerDoc.fullName || learnerDoc.email?.split('@')[0] || FALLBACK_BASE,
        { excludeLearnerId: learnerDoc._id, attempt, LearnerModel }
      );

      try {
        const res = await LearnerModel.updateOne(
          { _id: learnerDoc._id, ...missingFilter },
          { $set: { username: candidate } }
        );
        if (res.modifiedCount > 0) {
          updatedCount += 1;
        } else {
          skippedCount += 1;
        }
        assigned = true;
        break;
      } catch (err) {
        if (isUsernameDuplicateKeyError(err)) {
          continue;
        }
        throw err;
      }
    }
    if (!assigned) {
      skippedCount += 1;
    }
  }

  return {
    scanned: learnersMissingUsername.length,
    updated: updatedCount,
    skipped: skippedCount
  };
};

module.exports = {
  USERNAME_REGEX,
  normalizeUsernameInput,
  sanitizeUsernameBase,
  generateUniqueLearnerUsername,
  createLearnerWithUniqueUsername,
  backfillMissingLearnerUsernames,
  isUsernameDuplicateKeyError
};
