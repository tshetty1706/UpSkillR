const fs = require('fs');
const path = require('path');
const axios = require('axios');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const Course = require('../model/Course');
const Enrolment = require('../model/Enrolment');
const { Instructor, Learner } = require('../model/User');
const InstructorApplication = require('../model/InstructorApplication');
const {
  isMuxSigningConfigured,
  logMissingMuxSigningKeys,
  generateMuxPlaybackToken,
  isMockPlaybackId,
  buildSignedCloudinaryVideoUrl
} = require('../utils/videoSecurity');
const {
  decryptUpstreamRef,
  isAllowedUpstreamUrl,
  buildVideoProxyUrls,
  rewriteHlsManifest,
  createPlaybackSession,
  getPlaybackSession,
  revokePlaybackSession,
  checkProxyRateLimit,
  acquireUpstreamSlot
} = require('../utils/videoProxy');

const JWT_SECRET = process.env.JWT_SECRET || 'upskillr_jwt_secret_key_2026_super_secure';
const UPSTREAM_TIMEOUT_MS = 20000;
const MANIFEST_MAX_BYTES = 2 * 1024 * 1024; // 2MB cap for playlists

const logProxyEvent = (req, userId, status, extra = '') => {
  if (process.env.VIDEO_PROXY_LOG === 'true' || status >= 400) {
    const cid = req.params?.courseId || '-';
    const lid = req.params?.lessonId || '-';
    const uid = userId || '-';
    console.log(`[VIDEO PROXY] course=${cid} lesson=${lid} user=${uid} status=${status}${extra ? ` (${extra})` : ''}`);
  }
};

const extractBearerOrCookieToken = (req) => {
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    const t = req.headers.authorization.split(' ')[1];
    if (t && t !== 'null' && t !== 'undefined') return t;
  }
  if (req.cookies?.token) return req.cookies.token;
  if (req.cookies?.upskillr_token) return req.cookies.upskillr_token;
  if (req.headers.cookie) {
    const match = req.headers.cookie.match(/(?:^|;\s*)(?:token|upskillr_token)=([^;]+)/);
    if (match) return decodeURIComponent(match[1]);
  }
  return '';
};

/**
 * Verifies user account still exists, is not pending deletion, not paused (instructor),
 * and (for JWT auth) password was not changed after token issue.
 */
const verifyActiveUserRecord = async (userId, role, email = '', iat = null) => {
  if (role === 'admin' && userId === 'admin' && process.env.ADMIN_EMAIL && email === process.env.ADMIN_EMAIL.toLowerCase().trim()) {
    return { ok: true, user: { id: 'admin', role: 'admin', email } };
  }

  if (!userId || !mongoose.Types.ObjectId.isValid(userId)) {
    return { ok: false, status: 401 };
  }

  let userDoc = null;
  let passwordChangedAt = null;
  let accountStatus = 'active';

  if (role === 'learner') {
    userDoc = await Learner.findById(userId).select('passwordChangedAt deletionStatus').lean();
    if (!userDoc) return { ok: false, status: 401 };
    if (userDoc.deletionStatus === 'pending_deletion') return { ok: false, status: 403 };
    passwordChangedAt = userDoc.passwordChangedAt;
  } else if (role === 'instructor') {
    const appDoc = await InstructorApplication.findById(userId)
      .select('passwordChangedAt instructorId applicationStatus')
      .lean();
    if (appDoc) {
      passwordChangedAt = appDoc.passwordChangedAt;
      if (appDoc.instructorId) {
        const inst = await Instructor.findById(appDoc.instructorId).select('accountStatus isApproved').lean();
        if (inst) accountStatus = inst.accountStatus || 'active';
      }
      userDoc = appDoc;
    } else {
      const inst = await Instructor.findById(userId).select('accountStatus isApproved applicationId').lean();
      if (!inst) return { ok: false, status: 401 };
      accountStatus = inst.accountStatus || 'active';
      if (inst.applicationId) {
        const linkedApp = await InstructorApplication.findById(inst.applicationId).select('passwordChangedAt').lean();
        passwordChangedAt = linkedApp?.passwordChangedAt || null;
      }
      userDoc = inst;
    }
    if (accountStatus === 'paused') return { ok: false, status: 403 };
  } else {
    return { ok: false, status: 403 };
  }

  if (iat && passwordChangedAt) {
    const changedSec = Math.floor(new Date(passwordChangedAt).getTime() / 1000);
    if (iat < changedSec) return { ok: false, status: 401 };
  }

  return { ok: true, user: { id: String(userId), role, email } };
};

/**
 * Authenticates proxy requests via:
 * 1. Primary: Authorization: Bearer <jwt> (or auth cookie) — used by hls.js xhrSetup.
 * 2. Fallback: short-lived opaque ?sid=<sessionId> — used by Safari native HLS & <video src> MP4.
 */
const authenticateProxyRequest = async (req) => {
  const { courseId, lessonId } = req.params;

  const bearerToken = extractBearerOrCookieToken(req);
  if (bearerToken) {
    try {
      const decoded = jwt.verify(bearerToken, JWT_SECRET);
      if (!decoded || !decoded.id) return { ok: false, status: 401 };
      const verified = await verifyActiveUserRecord(decoded.id, decoded.role, decoded.email || '', decoded.iat);
      if (!verified.ok) return { ok: false, status: verified.status };
      return { ok: true, user: verified.user, authMode: 'bearer', sid: '' };
    } catch (_) {
      return { ok: false, status: 401 };
    }
  }

  const sid = typeof req.query?.sid === 'string' ? req.query.sid.trim() : '';
  if (sid) {
    const ua = req.headers['user-agent'] || '';
    const ip = req.ip || req.socket?.remoteAddress || '';
    const session = getPlaybackSession(sid, { courseId, lessonId, userAgent: ua, ip });
    if (!session) return { ok: false, status: 401 };
    const verified = await verifyActiveUserRecord(session.userId, session.role);
    if (!verified.ok) {
      revokePlaybackSession(sid);
      return { ok: false, status: verified.status };
    }
    return { ok: true, user: verified.user, authMode: 'session', sid };
  }

  return { ok: false, status: 401 };
};

/**
 * Verifies role + enrollment/ownership access and locates the requested video item.
 */
const resolveAuthorizedVideoItem = async (req, user) => {
  const { courseId, lessonId } = req.params;
  const itemId = typeof req.query?.itemId === 'string' ? req.query.itemId.trim() : '';

  if (!mongoose.Types.ObjectId.isValid(courseId)) {
    return { ok: false, status: 400 };
  }

  const course = await Course.findById(courseId)
    .select('instructorId status state modules._id modules.state modules.status modules.lessons._id modules.lessons.state modules.lessons.status modules.lessons.items')
    .lean();

  if (!course) {
    return { ok: false, status: 404 };
  }

  if (user.role === 'learner') {
    const enrolled = await Enrolment.findOne({ learnerId: user.id, courseId }).select('_id').lean();
    if (!enrolled) return { ok: false, status: 403 };
  } else if (user.role === 'instructor') {
    if (String(course.instructorId) !== String(user.id)) {
      return { ok: false, status: 403 };
    }
  } else if (user.role !== 'admin') {
    return { ok: false, status: 403 };
  }

  const isCoursePublished = ['published', 'completed'].includes(course.status) || ['published', 'completed'].includes(course.state);
  let targetItem = null;
  let resolvedLessonId = lessonId;

  for (const mod of course.modules || []) {
    if (user.role === 'learner' && !isCoursePublished && mod.state !== 'published' && mod.status !== 'published') continue;
    for (const les of mod.lessons || []) {
      if (String(les._id) !== String(lessonId)) continue;
      const items = Array.isArray(les.items) ? les.items : [];
      if (itemId) {
        targetItem = items.find((i) => String(i._id) === itemId) || null;
      } else {
        targetItem = items.find((i) => String(i.type || '').toLowerCase() === 'video') || null;
      }
      if (targetItem) resolvedLessonId = String(les._id);
      break;
    }
    if (targetItem) break;
  }

  // Fallback if caller passed itemId directly as lessonId
  if (!targetItem) {
    for (const mod of course.modules || []) {
      for (const les of mod.lessons || []) {
        const found = (les.items || []).find((i) => String(i._id) === String(itemId || lessonId));
        if (found) {
          targetItem = found;
          resolvedLessonId = String(les._id);
          break;
        }
      }
      if (targetItem) break;
    }
  }

  if (!targetItem || String(targetItem.type || '').toLowerCase() !== 'video') {
    return { ok: false, status: 404 };
  }

  if (user.role === 'learner' && !isCoursePublished && targetItem.state !== 'published' && targetItem.status !== 'published') {
    return { ok: false, status: 403 };
  }

  const v = targetItem.video || {};
  const rawSignedId = (v.muxSignedPlaybackId || '').trim();
  const rawPlaybackId = (v.muxPlaybackId || '').trim();
  const isSignedPolicy = v.playbackPolicy === 'signed' || Boolean(rawSignedId && !isMockPlaybackId(rawSignedId));
  const muxPlaybackId = isSignedPolicy
    ? (!isMockPlaybackId(rawSignedId) ? rawSignedId : (!isMockPlaybackId(rawPlaybackId) ? rawPlaybackId : ''))
    : (!isMockPlaybackId(rawPlaybackId) ? rawPlaybackId : '');

  const rawUrl = (v.videoUrl || v.url || v.fileUrl || targetItem.fileUrl || targetItem.mediaUrl || '').trim();
  const cldPublicId = (v.cloudinaryPublicId || (v.muxAssetId && String(v.muxAssetId).includes('/') ? v.muxAssetId : '')).trim();
  const isCloudinary = !muxPlaybackId && (Boolean(cldPublicId) || rawUrl.includes('cloudinary.com'));
  const isLocal = !muxPlaybackId && !isCloudinary && (
    v.provider === 'local' ||
    v.deliveryType === 'local' ||
    rawUrl.includes('/uploads/videos/') ||
    Boolean((v.fileName || '').startsWith('vid_'))
  );

  let provider = 'none';
  if (muxPlaybackId) provider = 'mux';
  else if (isCloudinary) provider = 'cloudinary';
  else if (isLocal) provider = 'local';

  return {
    ok: true,
    course,
    lessonId: resolvedLessonId,
    item: targetItem,
    provider,
    muxPlaybackId,
    isSignedPolicy,
    cloudinaryPublicId: cldPublicId,
    deliveryType: v.deliveryType || (rawUrl.includes('/authenticated/') ? 'authenticated' : 'upload'),
    rawUrl
  };
};

const getUpstreamMuxUrl = (info, kind = 'hls') => {
  if (!info.muxPlaybackId) return null;
  if (info.isSignedPolicy) {
    if (!isMuxSigningConfigured()) {
      logMissingMuxSigningKeys('videoProxy-upstream');
      const err = new Error('Video signing unavailable.');
      err.status = 503;
      throw err;
    }
    if (kind === 'thumb') {
      const sig = generateMuxPlaybackToken(info.muxPlaybackId, { aud: 't', extraClaims: { time: 2 } });
      return `https://image.mux.com/${info.muxPlaybackId}/thumbnail.jpg?token=${encodeURIComponent(sig.token)}&time=2`;
    }
    const sig = generateMuxPlaybackToken(info.muxPlaybackId, { aud: 'v' });
    return kind === 'mp4'
      ? `https://stream.mux.com/${info.muxPlaybackId}/capped-1080p.mp4?token=${encodeURIComponent(sig.token)}`
      : `https://stream.mux.com/${info.muxPlaybackId}.m3u8?token=${encodeURIComponent(sig.token)}`;
  }

  if (kind === 'thumb') {
    return `https://image.mux.com/${info.muxPlaybackId}/thumbnail.jpg?time=2`;
  }
  return kind === 'mp4'
    ? `https://stream.mux.com/${info.muxPlaybackId}/capped-1080p.mp4`
    : `https://stream.mux.com/${info.muxPlaybackId}.m3u8`;
};

const getUpstreamCloudinaryUrl = (info) => {
  const target = info.cloudinaryPublicId || info.rawUrl;
  if (!target) return null;
  const signed = buildSignedCloudinaryVideoUrl(target, {
    deliveryType: info.deliveryType || 'upload',
    expiresInSeconds: 300 // short server-side upstream fetch window only
  });
  return signed?.url || null;
};

const resolveLocalVideoPath = (info) => {
  const v = info.item?.video || {};
  const candidate = (v.fileName || info.item?.fileName || info.rawUrl || '').trim();
  const safeName = path.basename(candidate.split(/[?#]/)[0]);
  if (!safeName || safeName === '.' || safeName === '..') return '';
  const videosDir = path.resolve(__dirname, '..', 'uploads', 'videos');
  const resolved = path.resolve(videosDir, safeName);
  if (!resolved.startsWith(videosDir + path.sep) || !fs.existsSync(resolved)) return '';
  return resolved;
};

const streamLocalFileWithRange = (req, res, filePath) => {
  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const ext = path.extname(filePath).toLowerCase();
  const mimeMap = {
    '.mp4': 'video/mp4',
    '.mov': 'video/quicktime',
    '.webm': 'video/webm',
    '.mkv': 'video/x-matroska',
    '.avi': 'video/x-msvideo'
  };
  const contentType = mimeMap[ext] || 'video/mp4';
  const range = req.headers.range;

  res.setHeader('Cache-Control', 'private, max-age=60');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', contentType);
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!match) {
      res.setHeader('Content-Range', `bytes */${fileSize}`);
      return res.status(416).end();
    }
    const start = match[1] ? parseInt(match[1], 10) : 0;
    const end = match[2] ? parseInt(match[2], 10) : fileSize - 1;
    if (isNaN(start) || isNaN(end) || start >= fileSize || end >= fileSize || start > end) {
      res.setHeader('Content-Range', `bytes */${fileSize}`);
      return res.status(416).end();
    }
    const chunkSize = (end - start) + 1;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
    res.setHeader('Content-Length', chunkSize);
    const stream = fs.createReadStream(filePath, { start, end });
    res.on('close', () => {
      if (!res.writableEnded) stream.destroy();
    });
    stream.on('error', () => {
      if (!res.headersSent) res.status(502).end();
      else res.end();
    });
    return stream.pipe(res);
  }

  res.status(200);
  res.setHeader('Content-Length', fileSize);
  const stream = fs.createReadStream(filePath);
  res.on('close', () => {
    if (!res.writableEnded) stream.destroy();
  });
  stream.on('error', () => {
    if (!res.headersSent) res.status(502).end();
    else res.end();
  });
  return stream.pipe(res);
};

/**
 * Streams an upstream HTTP(S) response straight to the client with Range forwarding,
 * client-disconnect abort, concurrency slot release, and zero buffering.
 */
const pipeUpstreamMedia = async (req, res, upstreamUrl, { userId, cacheControl = 'private, max-age=60', defaultContentType = 'application/octet-stream' } = {}) => {
  const slot = acquireUpstreamSlot(userId);
  if (!slot.allowed) {
    res.setHeader('Retry-After', '2');
    logProxyEvent(req, userId, 503, 'concurrency_limit');
    return res.status(503).json({ success: false, message: 'Server busy. Please retry.' });
  }

  const abortController = new AbortController();
  let upstreamStream = null;
  let cleaned = false;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    slot.release();
    try { abortController.abort(); } catch (_) {}
    if (upstreamStream && !upstreamStream.destroyed) {
      try { upstreamStream.destroy(); } catch (_) {}
    }
  };

  res.on('close', () => {
    if (!res.writableEnded) {
      cleanup();
    }
  });

  try {
    const headers = {};
    if (req.headers.range) headers.Range = req.headers.range;
    if (req.headers['if-none-match']) headers['If-None-Match'] = req.headers['if-none-match'];

    const upstreamRes = await axios.get(upstreamUrl, {
      responseType: 'stream',
      headers,
      timeout: UPSTREAM_TIMEOUT_MS,
      maxRedirects: 5,
      signal: abortController.signal,
      validateStatus: (s) => (s >= 200 && s < 300) || s === 304 || s === 416
    });

    upstreamStream = upstreamRes.data;
    res.setHeader('Cache-Control', cacheControl);
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const forwardHeaders = ['content-type', 'content-length', 'accept-ranges', 'content-range', 'etag'];
    for (const h of forwardHeaders) {
      if (upstreamRes.headers[h] !== undefined) {
        res.setHeader(h, upstreamRes.headers[h]);
      }
    }
    if (!upstreamRes.headers['content-type']) {
      res.setHeader('Content-Type', defaultContentType);
    }

    res.status(upstreamRes.status);
    logProxyEvent(req, userId, upstreamRes.status);

    if (upstreamRes.status === 304 || upstreamRes.status === 416) {
      cleanup();
      return res.end();
    }

    upstreamStream.on('end', cleanup);
    upstreamStream.on('error', () => {
      cleanup();
      if (!res.headersSent) {
        res.status(502).json({ success: false, message: 'Video stream unavailable.' });
      } else {
        try { res.end(); } catch (_) {}
      }
    });

    upstreamStream.pipe(res);
  } catch (err) {
    cleanup();
    if (err.code === 'ERR_CANCELED' || abortController.signal.aborted) {
      return;
    }
    const status = err.response?.status === 404 ? 404 : 502;
    logProxyEvent(req, userId, status, 'upstream_error');
    if (!res.headersSent) {
      return res.status(status).json({ success: false, message: 'Video stream unavailable.' });
    }
    try { res.end(); } catch (_) {}
  }
};

const commonGuard = async (req, res) => {
  const auth = await authenticateProxyRequest(req);
  if (!auth.ok) {
    logProxyEvent(req, null, auth.status, 'auth_failed');
    res.status(auth.status).json({ success: false, message: auth.status === 401 ? 'Authentication required.' : 'Access denied.' });
    return null;
  }

  const rl = checkProxyRateLimit(auth.user.id);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    logProxyEvent(req, auth.user.id, 429, 'rate_limited');
    res.status(429).json({ success: false, message: 'Too many requests. Please slow down.' });
    return null;
  }

  const info = await resolveAuthorizedVideoItem(req, auth.user);
  if (!info.ok) {
    logProxyEvent(req, auth.user.id, info.status, 'access_denied');
    const msg = info.status === 404 ? 'Video not found.' : (info.status === 400 ? 'Invalid request.' : 'Access denied.');
    res.status(info.status).json({ success: false, message: msg });
    return null;
  }

  return { auth, info };
};

/**
 * POST /api/courses/:courseId/lessons/:lessonId/video/session
 * Creates a short-lived opaque playback session (for Safari native HLS, <video src> MP4 fallback, and poster img).
 */
exports.createVideoPlaybackSession = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  try {
    const auth = await authenticateProxyRequest(req);
    if (!auth.ok || auth.authMode !== 'bearer') {
      return res.status(401).json({ success: false, message: 'Authentication required.' });
    }
    const info = await resolveAuthorizedVideoItem(req, auth.user);
    if (!info.ok) {
      return res.status(info.status).json({ success: false, message: info.status === 404 ? 'Video not found.' : 'Access denied.' });
    }

    const session = createPlaybackSession({
      userId: auth.user.id,
      role: auth.user.role,
      courseId: req.params.courseId,
      lessonId: info.lessonId,
      itemId: info.item._id,
      userAgent: req.headers['user-agent'] || '',
      ip: req.ip || req.socket?.remoteAddress || ''
    });

    const itemId = String(info.item._id || '');
    const urls = buildVideoProxyUrls({
      courseId: req.params.courseId,
      lessonId: info.lessonId,
      itemId,
      provider: info.provider
    });
    const appendSid = (u) => (u ? `${u}${u.includes('?') ? '&' : '?'}sid=${encodeURIComponent(session.sid)}` : '');

    logProxyEvent(req, auth.user.id, 200, 'session_created');
    return res.status(200).json({
      success: true,
      sid: session.sid,
      expiresAt: session.expiresAt,
      expiresInSeconds: session.expiresInSeconds,
      hlsUrl: appendSid(urls.hlsUrl),
      mp4Url: appendSid(urls.mp4Url),
      videoUrl: appendSid(urls.videoUrl),
      thumbnailUrl: appendSid(urls.thumbnailUrl)
    });
  } catch (_) {
    return res.status(500).json({ success: false, message: 'Unable to create playback session.' });
  }
};

/**
 * DELETE /api/courses/:courseId/lessons/:lessonId/video/session
 */
exports.revokeVideoPlaybackSession = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const sid = (req.body?.sid || req.query?.sid || '').trim();
  const auth = await authenticateProxyRequest(req);
  if (!auth.ok) return res.status(401).json({ success: false, message: 'Authentication required.' });
  revokePlaybackSession(sid, auth.user.id);
  return res.status(200).json({ success: true });
};

/**
 * GET /api/courses/:courseId/lessons/:lessonId/video/master.m3u8
 */
exports.proxyMasterManifest = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  const ctx = await commonGuard(req, res);
  if (!ctx) return;

  const { auth, info } = ctx;
  if (info.provider !== 'mux') {
    return res.status(404).json({ success: false, message: 'HLS stream unavailable.' });
  }

  let upstreamUrl;
  try {
    upstreamUrl = getUpstreamMuxUrl(info, 'hls');
  } catch (err) {
    return res.status(err.status || 503).json({ success: false, message: 'Video stream unavailable.' });
  }

  if (!upstreamUrl || !isAllowedUpstreamUrl(upstreamUrl, { provider: 'mux', muxPlaybackId: info.muxPlaybackId })) {
    return res.status(403).json({ success: false, message: 'Access denied.' });
  }

  const slot = acquireUpstreamSlot(auth.user.id);
  if (!slot.allowed) {
    res.setHeader('Retry-After', '2');
    return res.status(503).json({ success: false, message: 'Server busy. Please retry.' });
  }

  try {
    const upstreamRes = await axios.get(upstreamUrl, {
      responseType: 'text',
      timeout: UPSTREAM_TIMEOUT_MS,
      maxContentLength: MANIFEST_MAX_BYTES,
      maxRedirects: 5
    });

    const finalUrl = upstreamRes.request?.res?.responseUrl || upstreamUrl;
    const rewritten = rewriteHlsManifest(upstreamRes.data, {
      baseUpstreamUrl: finalUrl,
      courseId: req.params.courseId,
      lessonId: info.lessonId,
      itemId: String(info.item._id || ''),
      userId: auth.user.id,
      sid: auth.authMode === 'session' ? auth.sid : ''
    });

    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    logProxyEvent(req, auth.user.id, 200, 'master_manifest');
    return res.status(200).send(rewritten);
  } catch (_) {
    logProxyEvent(req, auth.user.id, 502, 'manifest_error');
    return res.status(502).json({ success: false, message: 'Video stream unavailable.' });
  } finally {
    slot.release();
  }
};

/**
 * GET /api/courses/:courseId/lessons/:lessonId/video/playlist?u=<opaque>
 */
exports.proxyVariantPlaylist = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  const ctx = await commonGuard(req, res);
  if (!ctx) return;

  const { auth, info } = ctx;
  const opaque = typeof req.query?.u === 'string' ? req.query.u.trim() : '';
  const ref = decryptUpstreamRef(opaque, {
    courseId: req.params.courseId,
    lessonId: info.lessonId,
    userId: auth.user.id
  });

  if (!ref || !isAllowedUpstreamUrl(ref.u, { provider: info.provider, muxPlaybackId: info.muxPlaybackId })) {
    logProxyEvent(req, auth.user.id, 403, 'invalid_playlist_ref');
    return res.status(403).json({ success: false, message: 'Access denied.' });
  }

  const slot = acquireUpstreamSlot(auth.user.id);
  if (!slot.allowed) {
    res.setHeader('Retry-After', '2');
    return res.status(503).json({ success: false, message: 'Server busy. Please retry.' });
  }

  try {
    const upstreamRes = await axios.get(ref.u, {
      responseType: 'text',
      timeout: UPSTREAM_TIMEOUT_MS,
      maxContentLength: MANIFEST_MAX_BYTES,
      maxRedirects: 5
    });

    const finalUrl = upstreamRes.request?.res?.responseUrl || ref.u;
    const rewritten = rewriteHlsManifest(upstreamRes.data, {
      baseUpstreamUrl: finalUrl,
      courseId: req.params.courseId,
      lessonId: info.lessonId,
      itemId: String(info.item._id || ''),
      userId: auth.user.id,
      sid: auth.authMode === 'session' ? auth.sid : ''
    });

    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    logProxyEvent(req, auth.user.id, 200, 'variant_playlist');
    return res.status(200).send(rewritten);
  } catch (_) {
    logProxyEvent(req, auth.user.id, 502, 'playlist_error');
    return res.status(502).json({ success: false, message: 'Video stream unavailable.' });
  } finally {
    slot.release();
  }
};

/**
 * GET /api/courses/:courseId/lessons/:lessonId/video/seg?u=<opaque>
 */
exports.proxySegment = async (req, res) => {
  const ctx = await commonGuard(req, res);
  if (!ctx) return;

  const { auth, info } = ctx;
  const opaque = typeof req.query?.u === 'string' ? req.query.u.trim() : '';
  const ref = decryptUpstreamRef(opaque, {
    courseId: req.params.courseId,
    lessonId: info.lessonId,
    userId: auth.user.id
  });

  if (!ref || !isAllowedUpstreamUrl(ref.u, { provider: info.provider, muxPlaybackId: info.muxPlaybackId })) {
    logProxyEvent(req, auth.user.id, 403, 'invalid_segment_ref');
    return res.status(403).json({ success: false, message: 'Access denied.' });
  }

  return pipeUpstreamMedia(req, res, ref.u, {
    userId: auth.user.id,
    cacheControl: 'private, max-age=60',
    defaultContentType: 'video/iso.segment'
  });
};

/**
 * GET /api/courses/:courseId/lessons/:lessonId/video/file.mp4
 * MP4 fallback / Cloudinary / Local video proxy with full HTTP Range (206) support.
 */
exports.proxyVideoFile = async (req, res) => {
  const ctx = await commonGuard(req, res);
  if (!ctx) return;

  const { auth, info } = ctx;

  if (info.provider === 'local') {
    const filePath = resolveLocalVideoPath(info);
    if (!filePath) {
      logProxyEvent(req, auth.user.id, 404, 'local_missing');
      return res.status(404).json({ success: false, message: 'Video not found.' });
    }
    logProxyEvent(req, auth.user.id, 200, 'local_stream');
    return streamLocalFileWithRange(req, res, filePath);
  }

  let upstreamUrl = null;
  try {
    if (info.provider === 'mux') {
      upstreamUrl = getUpstreamMuxUrl(info, 'mp4');
    } else if (info.provider === 'cloudinary') {
      upstreamUrl = getUpstreamCloudinaryUrl(info);
    }
  } catch (err) {
    return res.status(err.status || 503).json({ success: false, message: 'Video stream unavailable.' });
  }

  if (!upstreamUrl || !isAllowedUpstreamUrl(upstreamUrl, { provider: info.provider, muxPlaybackId: info.muxPlaybackId })) {
    logProxyEvent(req, auth.user.id, 403, 'invalid_file_host');
    return res.status(403).json({ success: false, message: 'Access denied.' });
  }

  return pipeUpstreamMedia(req, res, upstreamUrl, {
    userId: auth.user.id,
    cacheControl: 'private, max-age=60',
    defaultContentType: 'video/mp4'
  });
};

/**
 * GET /api/courses/:courseId/lessons/:lessonId/video/thumbnail
 * Authenticated thumbnail proxy so image.mux.com playback IDs never reach the browser.
 */
exports.proxyThumbnail = async (req, res) => {
  const ctx = await commonGuard(req, res);
  if (!ctx) return;

  const { auth, info } = ctx;
  const rawThumb = (info.item?.video?.thumbnailUrl || '').trim();

  if (rawThumb.startsWith('data:image/')) {
    const match = rawThumb.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
    if (match) {
      const buf = Buffer.from(match[2], 'base64');
      res.setHeader('Content-Type', match[1]);
      res.setHeader('Cache-Control', 'private, max-age=60');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.status(200).send(buf);
    }
  }

  if (info.provider === 'mux') {
    let upstreamUrl;
    try {
      upstreamUrl = getUpstreamMuxUrl(info, 'thumb');
    } catch (_) {
      return res.status(404).end();
    }
    if (!upstreamUrl || !isAllowedUpstreamUrl(upstreamUrl, { provider: 'mux', muxPlaybackId: info.muxPlaybackId, kind: 'image' })) {
      return res.status(403).end();
    }
    return pipeUpstreamMedia(req, res, upstreamUrl, {
      userId: auth.user.id,
      cacheControl: 'private, max-age=60',
      defaultContentType: 'image/jpeg'
    });
  }

  return res.status(404).end();
};
