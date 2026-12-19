const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const DEFAULT_TOKEN_TTL_SECONDS = 3 * 60 * 60; // 3 hours (within 2-4h guideline)
const MAX_WEBHOOK_AGE_SECONDS = 5 * 60; // 5 minutes replay window

let lastMissingKeysWarnAt = 0;
let lastMissingWebhookWarnAt = 0;

const parsePositiveInt = (val, fallback) => {
  const n = parseInt(String(val ?? ''), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

const getVideoTokenTtlSeconds = () => {
  return parsePositiveInt(process.env.MUX_TOKEN_TTL_SECONDS, DEFAULT_TOKEN_TTL_SECONDS);
};

const getCloudinaryConfig = () => {
  if (process.env.CLOUDINARY_URL) {
    const regex = /^cloudinary:\/\/([^:]+):([^@]+)@([^/]+)/;
    const match = process.env.CLOUDINARY_URL.match(regex);
    if (match) {
      return {
        apiKey: match[1],
        apiSecret: match[2],
        cloudName: match[3]
      };
    }
  }
  return {
    apiKey: process.env.CLOUDINARY_API_KEY || '',
    apiSecret: process.env.CLOUDINARY_API_SECRET || '',
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || ''
  };
};

const isMuxSigningConfigured = () => {
  return Boolean(
    process.env.MUX_SIGNING_KEY_ID &&
    process.env.MUX_SIGNING_KEY_ID.trim() &&
    process.env.MUX_SIGNING_PRIVATE_KEY &&
    process.env.MUX_SIGNING_PRIVATE_KEY.trim()
  );
};

const isMuxWebhookConfigured = () => {
  return Boolean(process.env.MUX_WEBHOOK_SECRET && process.env.MUX_WEBHOOK_SECRET.trim());
};

const logMissingMuxSigningKeys = (context = 'runtime', force = false) => {
  const now = Date.now();
  if (!force && now - lastMissingKeysWarnAt < 60 * 1000) return;
  lastMissingKeysWarnAt = now;
  const missing = [];
  if (!process.env.MUX_SIGNING_KEY_ID || !process.env.MUX_SIGNING_KEY_ID.trim()) {
    missing.push('MUX_SIGNING_KEY_ID');
  }
  if (!process.env.MUX_SIGNING_PRIVATE_KEY || !process.env.MUX_SIGNING_PRIVATE_KEY.trim()) {
    missing.push('MUX_SIGNING_PRIVATE_KEY');
  }
  if (missing.length > 0) {
    console.warn(
      `[VIDEO SECURITY WARNING] (${context}) Missing Mux signing env var(s): ${missing.join(', ')}. ` +
      'New Mux uploads and /playback-token requests will fail closed until these are configured. ' +
      'Unmigrated public videos continue playing temporarily until keys are added and migration runs.'
    );
  }
};

const logMissingMuxWebhookSecret = (context = 'webhook', force = false) => {
  const now = Date.now();
  if (!force && now - lastMissingWebhookWarnAt < 60 * 1000) return;
  lastMissingWebhookWarnAt = now;
  if (!isMuxWebhookConfigured()) {
    console.warn(
      `[VIDEO SECURITY WARNING] (${context}) MUX_WEBHOOK_SECRET is missing. ` +
      'All incoming POST /api/media/mux-webhook requests are being rejected (fail closed).'
    );
  }
};

const decodeMuxPrivateKey = () => {
  const raw = (process.env.MUX_SIGNING_PRIVATE_KEY || '').trim();
  if (!raw) {
    throw new Error('MUX_SIGNING_PRIVATE_KEY is not configured.');
  }
  if (raw.includes('-----BEGIN')) {
    return raw.replace(/\\n/g, '\n');
  }
  const decoded = Buffer.from(raw, 'base64').toString('utf8');
  if (!decoded.includes('-----BEGIN')) {
    throw new Error('MUX_SIGNING_PRIVATE_KEY must be a valid base64-encoded PEM private key.');
  }
  return decoded;
};

/**
 * Generates a short-lived RS256 JWT signed with the Mux Signing Key.
 * Never logs tokens or private key contents.
 *
 * @param {string} playbackId - Mux playback ID (sub claim)
 * @param {object} [options]
 * @param {'v'|'t'|'s'|'g'} [options.aud='v'] - 'v' video, 't' thumbnail, 's' storyboard, 'g' gif
 * @param {number} [options.expiresInSeconds] - Override token TTL in seconds
 * @param {object} [options.extraClaims] - Optional extra claims (e.g. time, width for aud='t')
 */
const generateMuxPlaybackToken = (playbackId, options = {}) => {
  const { aud = 'v', expiresInSeconds, extraClaims = {} } = options;
  if (!playbackId || typeof playbackId !== 'string' || !playbackId.trim()) {
    throw new Error('Valid playbackId is required to sign a Mux token.');
  }
  if (!isMuxSigningConfigured()) {
    logMissingMuxSigningKeys('generateMuxPlaybackToken');
    const err = new Error('Video signing keys are not configured on the server.');
    err.status = 503;
    err.code = 'MUX_SIGNING_KEY_MISSING';
    throw err;
  }

  const keyId = process.env.MUX_SIGNING_KEY_ID.trim();
  const privateKey = decodeMuxPrivateKey();
  const ttl = parsePositiveInt(expiresInSeconds, getVideoTokenTtlSeconds());
  const nowSec = Math.floor(Date.now() / 1000);
  const exp = nowSec + ttl;

  const payload = {
    sub: playbackId.trim(),
    aud,
    exp,
    ...extraClaims
  };

  const token = jwt.sign(payload, privateKey, {
    algorithm: 'RS256',
    keyid: keyId,
    noTimestamp: true
  });

  return {
    token,
    expiresAt: new Date(exp * 1000).toISOString(),
    expiresInSeconds: ttl
  };
};

/**
 * Builds signed short-lived Mux stream, MP4 fallback, and thumbnail URLs.
 * Uses separate aud='v' token for video streams and aud='t' token for thumbnails.
 */
const buildSignedMuxUrls = (playbackId, options = {}) => {
  const { expiresInSeconds, thumbnailTime = 2, thumbnailWidth } = options;
  const cleanId = String(playbackId || '').trim();
  if (!cleanId) {
    return null;
  }

  const videoSig = generateMuxPlaybackToken(cleanId, { aud: 'v', expiresInSeconds });

  const thumbExtra = {};
  const thumbParams = [];
  if (thumbnailTime !== undefined && thumbnailTime !== null) {
    const tNum = Number(thumbnailTime);
    if (Number.isFinite(tNum) && tNum >= 0) {
      thumbExtra.time = tNum;
      thumbParams.push(`time=${tNum}`);
    }
  }
  if (thumbnailWidth !== undefined && thumbnailWidth !== null) {
    const wNum = Number(thumbnailWidth);
    if (Number.isFinite(wNum) && wNum > 0) {
      thumbExtra.width = Math.round(wNum);
      thumbParams.push(`width=${Math.round(wNum)}`);
    }
  }

  const thumbSig = generateMuxPlaybackToken(cleanId, {
    aud: 't',
    expiresInSeconds,
    extraClaims: thumbExtra
  });

  const thumbQuery = [`token=${encodeURIComponent(thumbSig.token)}`, ...thumbParams].join('&');

  return {
    playbackId: cleanId,
    playbackPolicy: 'signed',
    playbackToken: videoSig.token,
    thumbnailToken: thumbSig.token,
    hlsUrl: `https://stream.mux.com/${cleanId}.m3u8?token=${encodeURIComponent(videoSig.token)}`,
    mp4Url: `https://stream.mux.com/${cleanId}/capped-1080p.mp4?token=${encodeURIComponent(videoSig.token)}`,
    thumbnailUrl: `https://image.mux.com/${cleanId}/thumbnail.jpg?${thumbQuery}`,
    expiresAt: videoSig.expiresAt,
    expiresInSeconds: videoSig.expiresInSeconds
  };
};

/**
 * Generates an expiring signed URL for a Mux storyboard (aud='s').
 */
const buildSignedMuxStoryboardUrl = (playbackId, options = {}) => {
  const cleanId = String(playbackId || '').trim();
  if (!cleanId) return '';
  const sig = generateMuxPlaybackToken(cleanId, { aud: 's', expiresInSeconds: options.expiresInSeconds });
  return `https://image.mux.com/${cleanId}/storyboard.vtt?token=${encodeURIComponent(sig.token)}`;
};

/**
 * Checks whether a Mux playback ID looks like a mock/placeholder value.
 */
const isMockPlaybackId = (playbackId) => {
  const pb = String(playbackId || '').trim();
  if (!pb) return true;
  return (
    pb.startsWith('mock_') ||
    pb.startsWith('mux_mock_') ||
    pb.startsWith('stream_') ||
    pb.startsWith('asset_') ||
    pb.startsWith('upload_') ||
    pb === 'abc123vid'
  );
};

/**
 * Extracts Cloudinary public_id, format, and deliveryType from a Cloudinary video URL or stored metadata.
 */
const parseCloudinaryVideoInfo = (urlOrPublicId, explicitDeliveryType = '') => {
  const raw = String(urlOrPublicId || '').trim();
  if (!raw) return { publicId: '', format: 'mp4', deliveryType: explicitDeliveryType || 'upload' };

  if (/(^https?:\/\/)?([^/]+\.)?cloudinary\.com\//i.test(raw)) {
    const cleanUrl = raw.split(/[?#]/)[0];
    const match = cleanUrl.match(/\/(?:video|image|raw)\/(upload|authenticated|private)\/(?:s--[^/]+--\/)?(?:[^/]*,[^/]*\/)*(?:v\d+\/)?(.+)$/i);
    if (match) {
      const detectedType = match[1].toLowerCase();
      let remainder = match[2];
      // Strip leading transformation segments if any (e.g. w_720,q_auto/)
      const segs = remainder.split('/').filter(Boolean);
      let firstIdx = 0;
      while (
        firstIdx < segs.length - 1 &&
        (/^[a-z]{1,3}_[^/]+(,|$)/.test(segs[firstIdx]) || segs[firstIdx].includes(','))
      ) {
        firstIdx += 1;
      }
      const fullPath = segs.slice(firstIdx).join('/');
      const extMatch = fullPath.match(/\.([a-zA-Z0-9]+)$/);
      const format = extMatch ? extMatch[1].toLowerCase() : 'mp4';
      const publicId = extMatch ? fullPath.slice(0, -extMatch[0].length) : fullPath;
      return {
        publicId,
        format,
        deliveryType: explicitDeliveryType || detectedType
      };
    }
    return { publicId: '', format: 'mp4', deliveryType: explicitDeliveryType || 'upload' };
  }

  // Bare public_id
  const extMatch = raw.match(/\.(mp4|mov|webm|mkv|m4v|avi)$/i);
  return {
    publicId: extMatch ? raw.slice(0, -extMatch[0].length) : raw,
    format: extMatch ? extMatch[1].toLowerCase() : 'mp4',
    deliveryType: explicitDeliveryType || 'authenticated'
  };
};

/**
 * Generates an expiring signed Cloudinary download/stream URL for a video.
 * Works for both 'authenticated' and legacy 'upload' delivery types on all Cloudinary plans.
 * Never logs the signed URL or API secret.
 */
const buildSignedCloudinaryVideoUrl = (urlOrPublicId, options = {}) => {
  const { deliveryType = '', expiresInSeconds, format: explicitFormat } = options;
  const cfg = getCloudinaryConfig();
  if (!cfg.cloudName || !cfg.apiKey || !cfg.apiSecret) {
    const err = new Error('Cloudinary credentials are not configured on the server.');
    err.status = 503;
    err.code = 'CLOUDINARY_CONFIG_MISSING';
    throw err;
  }

  const parsed = parseCloudinaryVideoInfo(urlOrPublicId, deliveryType);
  if (!parsed.publicId) {
    return null;
  }

  const ttl = parsePositiveInt(expiresInSeconds, getVideoTokenTtlSeconds());
  const nowSec = Math.floor(Date.now() / 1000);
  const expiresAtSec = nowSec + ttl;
  const effectiveType = ['authenticated', 'private', 'upload'].includes(parsed.deliveryType)
    ? parsed.deliveryType
    : 'authenticated';
  const format = (explicitFormat || parsed.format || 'mp4').toLowerCase();

  // Parameters sorted alphabetically per Cloudinary API signing spec
  const paramsToSign = [
    `expires_at=${expiresAtSec}`,
    `format=${format}`,
    `public_id=${parsed.publicId}`,
    `timestamp=${nowSec}`,
    `type=${effectiveType}`
  ].join('&');

  const signature = crypto
    .createHash('sha1')
    .update(`${paramsToSign}${cfg.apiSecret}`)
    .digest('hex');

  const query = [
    `api_key=${encodeURIComponent(cfg.apiKey)}`,
    `expires_at=${expiresAtSec}`,
    `format=${encodeURIComponent(format)}`,
    `public_id=${encodeURIComponent(parsed.publicId)}`,
    `signature=${signature}`,
    `timestamp=${nowSec}`,
    `type=${encodeURIComponent(effectiveType)}`
  ].join('&');

  return {
    url: `https://api.cloudinary.com/v1_1/${cfg.cloudName}/video/download?${query}`,
    deliveryType: effectiveType,
    expiresAt: new Date(expiresAtSec * 1000).toISOString(),
    expiresInSeconds: ttl
  };
};

/**
 * Generates an authenticated backend streaming route URL for local fallback videos.
 */
const buildProtectedLocalVideoUrl = (courseId, itemId, backendBase = '') => {
  const base = String(backendBase || process.env.BACKEND_URL || '').replace(/\/+$/, '');
  const path = `/api/courses/${encodeURIComponent(String(courseId))}/videos/${encodeURIComponent(String(itemId))}/stream`;
  return base ? `${base}${path}` : path;
};

/**
 * Verifies a Mux webhook signature header (Mux-Signature: t=...,v1=...).
 * Fails closed if secret is missing or signature/timestamp is invalid.
 */
const verifyMuxWebhookSignature = (rawBody, signatureHeader, secret = process.env.MUX_WEBHOOK_SECRET, toleranceSeconds = MAX_WEBHOOK_AGE_SECONDS) => {
  if (!secret || !String(secret).trim()) {
    logMissingMuxWebhookSecret('verifyMuxWebhookSignature');
    return { valid: false, reason: 'secret_missing' };
  }
  if (!signatureHeader || typeof signatureHeader !== 'string') {
    return { valid: false, reason: 'signature_missing' };
  }
  if (rawBody === undefined || rawBody === null) {
    return { valid: false, reason: 'body_missing' };
  }

  const parts = signatureHeader.split(',').map((p) => p.trim()).filter(Boolean);
  let timestamp = '';
  const signatures = [];

  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key === 't') timestamp = val;
    if (key === 'v1' && val) signatures.push(val);
  }

  if (!timestamp || !/^\d+$/.test(timestamp) || signatures.length === 0) {
    return { valid: false, reason: 'header_malformed' };
  }

  const tsNum = parseInt(timestamp, 10);
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - tsNum) > toleranceSeconds) {
    return { valid: false, reason: 'timestamp_out_of_range' };
  }

  const rawString = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody);
  const expectedHex = crypto
    .createHmac('sha256', String(secret).trim())
    .update(`${timestamp}.${rawString}`)
    .digest('hex');

  const expectedBuf = Buffer.from(expectedHex, 'hex');
  for (const sig of signatures) {
    if (!/^[a-fA-F0-9]+$/.test(sig)) continue;
    const actualBuf = Buffer.from(sig, 'hex');
    if (actualBuf.length === expectedBuf.length && crypto.timingSafeEqual(actualBuf, expectedBuf)) {
      return { valid: true };
    }
  }

  return { valid: false, reason: 'signature_mismatch' };
};

/**
 * Redacts signed video URLs, tokens, and internal query secrets from logs/error strings.
 */
const redactVideoSecrets = (input) => {
  if (input === undefined || input === null) return '';
  let str = typeof input === 'string' ? input : (input.message || String(input));
  str = str.replace(/https?:\/\/stream\.mux\.com\/[^\s"'<>]+/gi, '[REDACTED_MUX_STREAM_URL]');
  str = str.replace(/https?:\/\/image\.mux\.com\/[^\s"'<>]+/gi, '[REDACTED_MUX_IMAGE_URL]');
  str = str.replace(/https?:\/\/res\.cloudinary\.com\/[^/]+\/video\/[^\s"'<>]+/gi, '[REDACTED_CLOUDINARY_VIDEO_URL]');
  str = str.replace(/https?:\/\/api\.cloudinary\.com\/v1_1\/[^/]+\/video\/download[^\s"'<>]*/gi, '[REDACTED_CLOUDINARY_SIGNED_URL]');
  str = str.replace(/([?&](?:token|signature|api_key)=)[^&\s"'<>]+/gi, '$1[REDACTED]');
  return str;
};

module.exports = {
  DEFAULT_TOKEN_TTL_SECONDS,
  getVideoTokenTtlSeconds,
  getCloudinaryConfig,
  isMuxSigningConfigured,
  isMuxWebhookConfigured,
  logMissingMuxSigningKeys,
  logMissingMuxWebhookSecret,
  generateMuxPlaybackToken,
  buildSignedMuxUrls,
  buildSignedMuxStoryboardUrl,
  isMockPlaybackId,
  parseCloudinaryVideoInfo,
  buildSignedCloudinaryVideoUrl,
  buildProtectedLocalVideoUrl,
  verifyMuxWebhookSignature,
  redactVideoSecrets
};
