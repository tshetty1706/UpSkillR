const crypto = require('crypto');
const net = require('net');
const { getCloudinaryConfig } = require('./videoSecurity');

const DEFAULT_SESSION_TTL_SECONDS = 15 * 60; // 15 minutes
const DEFAULT_RATE_LIMIT_PER_MIN = 300;
const DEFAULT_MAX_CONCURRENT = 40;
const DEFAULT_MAX_CONCURRENT_PER_USER = 6;
const MAX_SESSIONS = 5000;

const parsePositiveInt = (val, fallback) => {
  const n = parseInt(String(val ?? ''), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

const getSessionTtlSeconds = () => {
  return parsePositiveInt(process.env.VIDEO_PROXY_SESSION_TTL_SECONDS, DEFAULT_SESSION_TTL_SECONDS);
};

const getRateLimitPerMin = () => {
  return parsePositiveInt(process.env.VIDEO_PROXY_RATE_LIMIT_PER_MIN, DEFAULT_RATE_LIMIT_PER_MIN);
};

const getMaxConcurrent = () => {
  return parsePositiveInt(process.env.VIDEO_PROXY_MAX_CONCURRENT, DEFAULT_MAX_CONCURRENT);
};

const getMaxConcurrentPerUser = () => {
  return parsePositiveInt(process.env.VIDEO_PROXY_MAX_CONCURRENT_PER_USER, DEFAULT_MAX_CONCURRENT_PER_USER);
};

// Derive a 32-byte AES-256 key from VIDEO_PROXY_SECRET (or JWT_SECRET). Fails closed in production if missing.
const getProxyCipherKey = () => {
  const configured = (process.env.VIDEO_PROXY_SECRET || process.env.JWT_SECRET || '').trim();
  if (!configured) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('VIDEO_PROXY_SECRET or JWT_SECRET is required in production for video proxy encryption.');
    }
    return crypto.createHash('sha256').update('upskillr_jwt_secret_key_2026_super_secure:upskillr-video-proxy-v1').digest();
  }
  return crypto.createHash('sha256').update(`${configured}:upskillr-video-proxy-v1`).digest();
};

const sha256Short = (value) => {
  return crypto.createHash('sha256').update(String(value || '')).digest('hex').slice(0, 32);
};

/**
 * Encrypts an opaque payload using AES-256-GCM.
 */
const encryptOpaqueToken = (payloadObj) => {
  const key = getProxyCipherKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payloadObj), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([iv, authTag, encrypted]).toString('base64url');
};

/**
 * Decrypts and validates an AES-256-GCM opaque token. Returns null on tamper/expiry/error.
 */
const decryptOpaqueToken = (token) => {
  if (!token || typeof token !== 'string' || token.length < 32 || token.length > 4096) {
    return null;
  }
  try {
    const raw = Buffer.from(token, 'base64url');
    if (raw.length < 29) return null;
    const iv = raw.subarray(0, 12);
    const authTag = raw.subarray(12, 28);
    const ciphertext = raw.subarray(28);
    const key = getProxyCipherKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    const parsed = JSON.parse(decrypted.toString('utf8'));
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.exp && Math.floor(Date.now() / 1000) > Number(parsed.exp)) {
      return null;
    }
    return parsed;
  } catch (_) {
    return null;
  }
};

/**
 * Encrypts an upstream video/playlist/segment URL bound strictly to user + course + lesson + item.
 */
const encryptUpstreamRef = ({ upstreamUrl, courseId, lessonId, itemId, userId, ttlSeconds }) => {
  const ttl = parsePositiveInt(ttlSeconds, getSessionTtlSeconds());
  return encryptOpaqueToken({
    u: upstreamUrl,
    cid: String(courseId),
    lid: String(lessonId),
    iid: String(itemId || ''),
    uid: String(userId),
    exp: Math.floor(Date.now() / 1000) + ttl
  });
};

/**
 * Decrypts and verifies binding of an upstream ref token.
 */
const decryptUpstreamRef = (token, { courseId, lessonId, userId }) => {
  const data = decryptOpaqueToken(token);
  if (!data || !data.u) return null;
  if (String(data.cid) !== String(courseId)) return null;
  if (String(data.lid) !== String(lessonId)) return null;
  if (String(data.uid) !== String(userId)) return null;
  return data;
};

/**
 * Encrypts an opaque upload ticket for instructor video upload/polling (hides muxAssetId/muxPlaybackId from browser).
 */
const encryptUploadTicket = (payload, ttlSeconds = 2 * 60 * 60) => {
  return encryptOpaqueToken({
    k: 'upload_ticket',
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds
  });
};

const decryptUploadTicket = (ticket) => {
  const data = decryptOpaqueToken(ticket);
  if (!data || data.k !== 'upload_ticket') return null;
  return data;
};

/**
 * Strict SSRF allowlist validator for upstream video/image URLs.
 * Ensures the host belongs ONLY to the lesson's own provider asset.
 */
const isAllowedUpstreamUrl = (rawUrl, { provider, muxPlaybackId = '', kind = 'video' } = {}) => {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch (_) {
    return false;
  }

  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  const host = parsed.hostname.toLowerCase();
  if (!host || net.isIP(host) !== 0 || host === 'localhost' || host.endsWith('.local')) {
    return false;
  }

  if (provider === 'mux') {
    if (kind === 'image') {
      if (host !== 'image.mux.com') return false;
      if (muxPlaybackId && !parsed.pathname.startsWith(`/${muxPlaybackId}/`)) return false;
      return true;
    }
    if (host === 'stream.mux.com') {
      if (muxPlaybackId && !parsed.pathname.startsWith(`/${muxPlaybackId}`)) return false;
      return true;
    }
    // Mux CDN hosts for variant playlists and fMP4 segments (e.g. manifest-*.fastly.mux.com, chunk-*.fastly.mux.com)
    return host.endsWith('.mux.com');
  }

  if (provider === 'cloudinary') {
    const cfg = getCloudinaryConfig();
    if (!cfg.cloudName) return false;
    const cloudSeg = `/${cfg.cloudName.toLowerCase()}/`;
    if (host === 'res.cloudinary.com' || host === 'api.cloudinary.com') {
      return parsed.pathname.toLowerCase().includes(cloudSeg);
    }
    return false;
  }

  return false;
};

/**
 * Builds opaque backend proxy paths for a video item (never exposes provider IDs or hostnames).
 */
const buildVideoProxyUrls = ({ courseId, lessonId, itemId, provider, hasInlineThumb = false }) => {
  const base = `/api/courses/${encodeURIComponent(String(courseId))}/lessons/${encodeURIComponent(String(lessonId))}/video`;
  const qs = itemId ? `?itemId=${encodeURIComponent(String(itemId))}` : '';
  const mp4Url = `${base}/file.mp4${qs}`;
  const hlsUrl = provider === 'mux' ? `${base}/master.m3u8${qs}` : '';
  const thumbnailUrl = hasInlineThumb ? '' : `${base}/thumbnail${qs}`;

  return {
    base,
    hlsUrl,
    mp4Url,
    videoUrl: hlsUrl || mp4Url,
    thumbnailUrl,
    sessionUrl: `${base}/session`
  };
};

/**
 * Rewrites every playlist, segment, init-segment (#EXT-X-MAP), key (#EXT-X-KEY),
 * audio/subtitle (#EXT-X-MEDIA), I-frame, and partial segment URI in an HLS manifest
 * to opaque AES-256-GCM encrypted proxy URLs.
 */
const rewriteHlsManifest = (manifestText, { baseUpstreamUrl, courseId, lessonId, itemId, userId, sid = '', proxyBasePath }) => {
  const basePath = proxyBasePath || `/api/courses/${encodeURIComponent(String(courseId))}/lessons/${encodeURIComponent(String(lessonId))}/video`;
  const sidSuffix = sid ? `&sid=${encodeURIComponent(sid)}` : '';
  const itemSuffix = itemId ? `&itemId=${encodeURIComponent(String(itemId))}` : '';

  const toProxyUrl = (rawUri, forcePlaylist = false) => {
    const trimmed = String(rawUri || '').trim();
    if (!trimmed) return rawUri;
    let resolved;
    try {
      resolved = new URL(trimmed, baseUpstreamUrl).href;
    } catch (_) {
      return rawUri;
    }

    let pathname = '';
    try { pathname = new URL(resolved).pathname.toLowerCase(); } catch (_) {}
    const isPlaylist = forcePlaylist || pathname.endsWith('.m3u8');

    const opaque = encryptUpstreamRef({
      upstreamUrl: resolved,
      courseId,
      lessonId,
      itemId,
      userId
    });

    const route = isPlaylist ? 'playlist' : 'seg';
    return `${basePath}/${route}?u=${encodeURIComponent(opaque)}${itemSuffix}${sidSuffix}`;
  };

  const lines = String(manifestText || '').split(/\r?\n/);
  let nextLineIsPlaylist = false;

  const rewritten = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return line;

    if (trimmed.startsWith('#')) {
      // Check tags whose URI attribute is always a sub-playlist
      const isPlaylistTag = /^#EXT-X-(?:MEDIA|I-FRAME-STREAM-INF|SESSION-DATA|CONTENT-STEERING)/i.test(trimmed);
      nextLineIsPlaylist = /^#EXT-X-STREAM-INF/i.test(trimmed);

      if (/URI="/i.test(trimmed)) {
        return line.replace(/URI="([^"]+)"/gi, (_m, uriVal) => {
          return `URI="${toProxyUrl(uriVal, isPlaylistTag)}"`;
        });
      }
      return line;
    }

    const isPl = nextLineIsPlaylist;
    nextLineIsPlaylist = false;
    return toProxyUrl(trimmed, isPl);
  });

  return rewritten.join('\n');
};

// ─── Server-side Short-Lived Opaque Playback Sessions (for Safari native HLS & <video src> MP4 fallback) ───
const sessionStore = new Map();

const pruneExpiredSessions = () => {
  const now = Date.now();
  for (const [key, entry] of sessionStore.entries()) {
    if (now >= entry.expiresAtMs) {
      sessionStore.delete(key);
    }
  }
};

const createPlaybackSession = ({ userId, role, courseId, lessonId, itemId = '', userAgent = '', ip = '' }) => {
  if (sessionStore.size >= MAX_SESSIONS) {
    pruneExpiredSessions();
    if (sessionStore.size >= MAX_SESSIONS) {
      const oldest = sessionStore.keys().next().value;
      if (oldest) sessionStore.delete(oldest);
    }
  }

  const ttlSeconds = getSessionTtlSeconds();
  const sid = crypto.randomBytes(24).toString('base64url');
  const expiresAtMs = Date.now() + ttlSeconds * 1000;

  sessionStore.set(sid, {
    userId: String(userId),
    role: String(role),
    courseId: String(courseId),
    lessonId: String(lessonId),
    itemId: String(itemId || ''),
    uaHash: sha256Short(userAgent),
    ipHash: process.env.VIDEO_PROXY_BIND_IP === 'true' ? sha256Short(ip) : null,
    expiresAtMs
  });

  return {
    sid,
    expiresAt: new Date(expiresAtMs).toISOString(),
    expiresInSeconds: ttlSeconds
  };
};

const getPlaybackSession = (sid, { courseId, lessonId, userAgent = '', ip = '' }) => {
  if (!sid || typeof sid !== 'string') return null;
  const entry = sessionStore.get(sid);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAtMs) {
    sessionStore.delete(sid);
    return null;
  }
  if (String(entry.courseId) !== String(courseId)) return null;
  if (String(entry.lessonId) !== String(lessonId)) return null;
  if (entry.uaHash !== sha256Short(userAgent)) return null;
  if (entry.ipHash && entry.ipHash !== sha256Short(ip)) return null;
  return entry;
};

const revokePlaybackSession = (sid, userId = null) => {
  if (!sid) return false;
  const entry = sessionStore.get(sid);
  if (!entry) return false;
  if (userId && String(entry.userId) !== String(userId)) return false;
  return sessionStore.delete(sid);
};

// ─── Per-user Sliding Window Rate Limiter ───
const rateBuckets = new Map();

const checkProxyRateLimit = (userId) => {
  const uid = String(userId || 'anon');
  const now = Date.now();
  const windowMs = 60 * 1000;
  const limit = getRateLimitPerMin();

  let bucket = rateBuckets.get(uid);
  if (!bucket || now >= bucket.resetAt) {
    bucket = { count: 0, resetAt: now + windowMs };
    rateBuckets.set(uid, bucket);
  }
  bucket.count += 1;

  if (rateBuckets.size > 5000) {
    for (const [k, b] of rateBuckets.entries()) {
      if (now >= b.resetAt) rateBuckets.delete(k);
    }
  }

  return {
    allowed: bucket.count <= limit,
    remaining: Math.max(0, limit - bucket.count),
    retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))
  };
};

// ─── Concurrency Caps (Global + Per-User) ───
let activeUpstreamTotal = 0;
const activeUpstreamByUser = new Map();

const acquireUpstreamSlot = (userId) => {
  const uid = String(userId || 'anon');
  const maxGlobal = getMaxConcurrent();
  const maxUser = getMaxConcurrentPerUser();
  const currentUser = activeUpstreamByUser.get(uid) || 0;

  if (activeUpstreamTotal >= maxGlobal || currentUser >= maxUser) {
    return { allowed: false, activeTotal: activeUpstreamTotal, activeUser: currentUser };
  }

  activeUpstreamTotal += 1;
  activeUpstreamByUser.set(uid, currentUser + 1);
  let released = false;

  const release = () => {
    if (released) return;
    released = true;
    activeUpstreamTotal = Math.max(0, activeUpstreamTotal - 1);
    const next = Math.max(0, (activeUpstreamByUser.get(uid) || 1) - 1);
    if (next === 0) activeUpstreamByUser.delete(uid);
    else activeUpstreamByUser.set(uid, next);
  };

  return { allowed: true, release, activeTotal: activeUpstreamTotal, activeUser: currentUser + 1 };
};

const getProxyStats = () => ({
  activeUpstreamTotal,
  activeUsers: activeUpstreamByUser.size,
  activeSessions: sessionStore.size
});

// Periodic session cleanup (unref so it never blocks process exit)
const cleanupTimer = setInterval(pruneExpiredSessions, 5 * 60 * 1000);
if (cleanupTimer.unref) cleanupTimer.unref();

module.exports = {
  DEFAULT_SESSION_TTL_SECONDS,
  getSessionTtlSeconds,
  encryptOpaqueToken,
  decryptOpaqueToken,
  encryptUpstreamRef,
  decryptUpstreamRef,
  encryptUploadTicket,
  decryptUploadTicket,
  isAllowedUpstreamUrl,
  buildVideoProxyUrls,
  rewriteHlsManifest,
  createPlaybackSession,
  getPlaybackSession,
  revokePlaybackSession,
  checkProxyRateLimit,
  acquireUpstreamSlot,
  getProxyStats
};
