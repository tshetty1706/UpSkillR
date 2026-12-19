/**
 * Shared client-side helpers for InstructorApplication.teachingExperience.sampleVideoLinks.
 * Mirrors Backend/utils/sampleVideoLinks.js.
 */

export const MIN_SAMPLE_VIDEO_LINKS = 1;
export const MAX_SAMPLE_VIDEO_LINKS = 10;
export const MAX_SAMPLE_VIDEO_URL_LENGTH = 500;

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

export const isAllowedSampleVideoHost = (rawUrl) => {
  const parsed = parseHttpUrl(String(rawUrl || '').trim());
  if (!parsed) return false;
  return ALLOWED_SAMPLE_VIDEO_HOSTS.has(stripSubdomainPrefix(parsed.hostname));
};

/**
 * Canonical comparison key so duplicates such as
 * youtu.be/ID vs youtube.com/watch?v=ID are detected accurately.
 */
export const normalizeSampleVideoLinkKey = (rawUrl) => {
  const trimmed = String(rawUrl || '').trim();
  const parsed = parseHttpUrl(trimmed);
  if (!parsed) return trimmed.toLowerCase();

  const host = stripSubdomainPrefix(parsed.hostname);
  const path = parsed.pathname.replace(/\/+$/, '');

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

  if (host === 'vimeo.com') {
    const vMatch = path.match(/\/(\d+)(?:$|\/)/);
    if (vMatch && vMatch[1]) return `vimeo:${vMatch[1]}`;
  }

  if (host === 'drive.google.com') {
    const fileMatch = path.match(/\/file\/d\/([^/?#]+)/i);
    if (fileMatch && fileMatch[1]) return `gdrive:${fileMatch[1]}`;
    const idParam = parsed.searchParams.get('id');
    if (idParam) return `gdrive:${idParam}`;
  }

  return `${host}${path.toLowerCase()}${parsed.search}`.replace(/\/+$/, '');
};

export const getSampleVideoHostLabel = (rawUrl) => {
  const parsed = parseHttpUrl(String(rawUrl || '').trim());
  if (!parsed) return 'Video';
  const host = stripSubdomainPrefix(parsed.hostname);
  if (host === 'youtube.com' || host === 'youtu.be') return 'YouTube';
  if (host === 'vimeo.com') return 'Vimeo';
  if (host === 'drive.google.com') return 'Google Drive';
  return host;
};

/**
 * Resolves saved sample video links with backward compatibility for legacy sampleVideoUrl.
 */
export const resolveSampleVideoLinks = (teachingExperience) => {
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
 * Validates the form's sampleVideoLinks array.
 * - Row 0 cannot be empty when required.
 * - Extra empty rows are ignored on save.
 * - Every non-empty row must be a valid http(s) URL <= 500 chars on an allowed host.
 * - Duplicate canonical links are rejected.
 * - Total non-empty links must be between 1 and 10.
 */
export const validateSampleVideoLinksClient = (links) => {
  const rows = Array.isArray(links) ? links : [];
  const rowErrors = {};
  const summaryErrors = [];
  const validLinks = [];
  const seenKeys = new Map();
  let firstInvalidIndex = -1;

  const setError = (index, msg) => {
    if (!rowErrors[index]) {
      rowErrors[index] = msg;
      summaryErrors.push(msg);
      if (firstInvalidIndex === -1) {
        firstInvalidIndex = index;
      }
    }
  };

  if (rows.length === 0) {
    setError(0, 'Please add at least 1 valid sample video link.');
    return { ok: false, validLinks: [], rowErrors, summaryErrors, firstInvalidIndex: 0 };
  }

  const firstTrimmed = typeof rows[0] === 'string' ? rows[0].trim() : '';
  if (!firstTrimmed) {
    setError(0, 'Please enter at least 1 sample video link.');
  }

  let nonEmptyCount = 0;

  rows.forEach((raw, idx) => {
    const val = typeof raw === 'string' ? raw.trim() : '';
    if (!val) return;
    nonEmptyCount += 1;

    if (nonEmptyCount > MAX_SAMPLE_VIDEO_LINKS) {
      setError(idx, `Maximum ${MAX_SAMPLE_VIDEO_LINKS} sample video links allowed.`);
      return;
    }

    if (val.length > MAX_SAMPLE_VIDEO_URL_LENGTH) {
      setError(idx, `URL must be ${MAX_SAMPLE_VIDEO_URL_LENGTH} characters or fewer.`);
      return;
    }

    const parsed = parseHttpUrl(val);
    if (!parsed) {
      setError(idx, 'Enter a valid URL starting with http:// or https://.');
      return;
    }

    if (!ALLOWED_SAMPLE_VIDEO_HOSTS.has(stripSubdomainPrefix(parsed.hostname))) {
      setError(idx, 'Only YouTube, Vimeo, or Google Drive links are allowed.');
      return;
    }

    const canonicalKey = normalizeSampleVideoLinkKey(val);
    if (seenKeys.has(canonicalKey)) {
      const matchIdx = seenKeys.get(canonicalKey);
      setError(idx, `Duplicate link (same as video #${matchIdx + 1}).`);
      return;
    }

    seenKeys.set(canonicalKey, idx);
    validLinks.push(val);
  });

  if (nonEmptyCount < MIN_SAMPLE_VIDEO_LINKS && firstInvalidIndex === -1) {
    setError(0, 'Please add at least 1 valid sample video link.');
  }

  return {
    ok: summaryErrors.length === 0 && validLinks.length >= MIN_SAMPLE_VIDEO_LINKS,
    validLinks,
    rowErrors,
    summaryErrors,
    firstInvalidIndex
  };
};
