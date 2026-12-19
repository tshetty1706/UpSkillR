/**
 * Shared validation, normalization, and backward-compatibility helpers
 * for InstructorApplication.teachingExperience.sampleVideoLinks.
 */

const MIN_SAMPLE_VIDEO_LINKS = 1;
const MAX_SAMPLE_VIDEO_LINKS = 10;
const MAX_SAMPLE_VIDEO_URL_LENGTH = 500;
const ALLOWED_SAMPLE_VIDEO_HOSTS = new Set([
  'youtube.com',
  'youtu.be',
  'vimeo.com',
  'drive.google.com'
]);

const stripSubdomainPrefix = (hostname) => {
  return String(hostname || '')
    .toLowerCase()
    .replace(/^(www|m|music)\./, '');
};

const parseHttpUrl = (raw) => {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed;
  } catch (_) {
    return null;
  }
};

const isAllowedSampleVideoHost = (parsedUrl) => {
  if (!parsedUrl) return false;
  const host = stripSubdomainPrefix(parsedUrl.hostname);
  return ALLOWED_SAMPLE_VIDEO_HOSTS.has(host);
};

/**
 * Returns a canonical comparison key so duplicates like
 * youtu.be/ID vs youtube.com/watch?v=ID are detected accurately.
 */
const normalizeSampleVideoLinkKey = (rawUrl) => {
  const trimmed = String(rawUrl || '').trim();
  const parsed = parseHttpUrl(trimmed);
  if (!parsed) return trimmed.toLowerCase();

  const host = stripSubdomainPrefix(parsed.hostname);
  const path = parsed.pathname.replace(/\/+$/, '');

  // YouTube canonical video ID extraction
  if (host === 'youtu.be') {
    const id = path.replace(/^\/+/, '').split('/')[0];
    if (id) return `youtube:${id}`;
  }
  if (host === 'youtube.com') {
    const v = parsed.searchParams.get('v');
    if (v) return `youtube:${v}`;
    const embedMatch = path.match(/^\/(?:embed|shorts|live)\/([^/?#]+)/i);
    if (embedMatch && embedMatch[1]) return `youtube:${embedMatch[1]}`;
  }

  // Vimeo canonical ID extraction
  if (host === 'vimeo.com') {
    const vMatch = path.match(/\/(\d+)(?:$|\/)/);
    if (vMatch && vMatch[1]) return `vimeo:${vMatch[1]}`;
  }

  // Google Drive canonical file ID extraction
  if (host === 'drive.google.com') {
    const fileMatch = path.match(/\/file\/d\/([^/?#]+)/i);
    if (fileMatch && fileMatch[1]) return `gdrive:${fileMatch[1]}`;
    const idParam = parsed.searchParams.get('id');
    if (idParam) return `gdrive:${idParam}`;
  }

  return `${host}${path.toLowerCase()}${parsed.search}`.replace(/\/+$/, '');
};

const getSampleVideoHostLabel = (rawUrl) => {
  const parsed = parseHttpUrl(String(rawUrl || '').trim());
  if (!parsed) return 'Video';
  const host = stripSubdomainPrefix(parsed.hostname);
  if (host === 'youtube.com' || host === 'youtu.be') return 'YouTube';
  if (host === 'vimeo.com') return 'Vimeo';
  if (host === 'drive.google.com') return 'Google Drive';
  return host;
};

/**
 * Backward-compatible reader:
 * Returns sampleVideoLinks if populated; otherwise wraps legacy sampleVideoUrl as a 1-item array.
 */
const resolveEffectiveSampleVideoLinks = (teachingExperience) => {
  if (!teachingExperience || typeof teachingExperience !== 'object') return [];
  if (Array.isArray(teachingExperience.sampleVideoLinks)) {
    const cleaned = teachingExperience.sampleVideoLinks
      .filter((v) => typeof v === 'string')
      .map((v) => v.trim())
      .filter(Boolean);
    if (cleaned.length > 0) return cleaned;
  }
  const legacy = typeof teachingExperience.sampleVideoUrl === 'string'
    ? teachingExperience.sampleVideoUrl.trim()
    : '';
  return legacy ? [legacy] : [];
};

/**
 * Validates sampleVideoLinks strictly on the server.
 *
 * @param {any} rawInput
 * @param {object} [options]
 * @param {boolean} [options.allowEmpty=false] - True for drafts/auto-save; false for final submit
 * @param {boolean} [options.allowPartialDraft=false] - True if drafts may store in-progress URLs without rejecting them
 * @returns {{ ok: boolean, links: string[], errors: string[], itemErrors: Record<number,string>, message: string }}
 */
const validateSampleVideoLinks = (rawInput, { allowEmpty = false } = {}) => {
  const itemErrors = {};
  const errors = [];

  if (rawInput === undefined || rawInput === null) {
    if (allowEmpty) return { ok: true, links: [], errors: [], itemErrors, message: '' };
    const msg = 'Please add at least 1 valid sample video link before submitting.';
    return { ok: false, links: [], errors: [msg], itemErrors: { 0: msg }, message: msg };
  }

  if (!Array.isArray(rawInput)) {
    const msg = 'sampleVideoLinks must be an array of URL strings.';
    return { ok: false, links: [], errors: [msg], itemErrors, message: msg };
  }

  // Reject any non-string element immediately (prevents injection)
  for (let i = 0; i < rawInput.length; i += 1) {
    if (typeof rawInput[i] !== 'string') {
      const msg = `Sample video entry #${i + 1} must be a string URL.`;
      return { ok: false, links: [], errors: [msg], itemErrors: { [i]: msg }, message: msg };
    }
  }

  const trimmedAll = rawInput.map((v) => v.trim());
  const nonEmptyEntries = trimmedAll
    .map((val, idx) => ({ val, idx }))
    .filter((entry) => entry.val.length > 0);

  if (nonEmptyEntries.length > MAX_SAMPLE_VIDEO_LINKS) {
    const msg = `You can add at most ${MAX_SAMPLE_VIDEO_LINKS} sample video links.`;
    return { ok: false, links: [], errors: [msg], itemErrors, message: msg };
  }

  if (nonEmptyEntries.length < MIN_SAMPLE_VIDEO_LINKS) {
    if (allowEmpty) {
      return { ok: true, links: [], errors: [], itemErrors, message: '' };
    }
    const msg = 'Please add at least 1 valid sample video link before submitting.';
    return { ok: false, links: [], errors: [msg], itemErrors: { 0: msg }, message: msg };
  }

  const seenKeys = new Map();
  const validLinks = [];

  for (const { val, idx } of nonEmptyEntries) {
    if (val.length > MAX_SAMPLE_VIDEO_URL_LENGTH) {
      const msg = `Sample video link #${idx + 1} exceeds the maximum length of ${MAX_SAMPLE_VIDEO_URL_LENGTH} characters.`;
      itemErrors[idx] = msg;
      errors.push(msg);
      continue;
    }

    const parsed = parseHttpUrl(val);
    if (!parsed) {
      const msg = `Sample video link #${idx + 1} must be a valid http:// or https:// URL.`;
      itemErrors[idx] = msg;
      errors.push(msg);
      continue;
    }

    if (!isAllowedSampleVideoHost(parsed)) {
      const msg = `Sample video link #${idx + 1} must be hosted on YouTube, Vimeo, or Google Drive.`;
      itemErrors[idx] = msg;
      errors.push(msg);
      continue;
    }

    const canonicalKey = normalizeSampleVideoLinkKey(val);
    if (seenKeys.has(canonicalKey)) {
      const msg = `Duplicate link detected (matches video #${seenKeys.get(canonicalKey) + 1}).`;
      itemErrors[idx] = msg;
      errors.push(msg);
      continue;
    }

    seenKeys.set(canonicalKey, idx);
    validLinks.push(val);
  }

  if (errors.length > 0) {
    return {
      ok: false,
      links: [],
      errors,
      itemErrors,
      message: errors[0]
    };
  }

  return {
    ok: true,
    links: validLinks,
    errors: [],
    itemErrors: {},
    message: ''
  };
};

module.exports = {
  MIN_SAMPLE_VIDEO_LINKS,
  MAX_SAMPLE_VIDEO_LINKS,
  MAX_SAMPLE_VIDEO_URL_LENGTH,
  normalizeSampleVideoLinkKey,
  getSampleVideoHostLabel,
  resolveEffectiveSampleVideoLinks,
  validateSampleVideoLinks
};
