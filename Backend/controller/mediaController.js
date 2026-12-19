const crypto = require('crypto');
const axios = require('axios');
const Course = require('../model/Course');
const {
  getCloudinaryConfig,
  isMuxSigningConfigured,
  isMuxWebhookConfigured,
  logMissingMuxSigningKeys,
  logMissingMuxWebhookSecret,
  isMockPlaybackId,
  verifyMuxWebhookSignature,
  redactVideoSecrets
} = require('../utils/videoSecurity');
const { encryptUploadTicket, decryptUploadTicket } = require('../utils/videoProxy');

exports.getCloudinaryConfig = getCloudinaryConfig;

/**
 * Upload a memory buffer directly to Cloudinary without touching local disk
 */
exports.uploadBufferToCloudinary = async (fileBuffer, mimetype, originalname = 'file', folder = 'upskillr_uploads', options = {}) => {
  const config = getCloudinaryConfig();
  const mimeLower = typeof mimetype === 'string' ? mimetype.toLowerCase() : '';
  const isVideo = mimeLower.startsWith('video/');
  const uploadResourceType = isVideo ? 'video' : 'auto';
  const uploadTimeout = isVideo ? 180000 : 60000;
  const safeName = originalname || (isVideo ? 'video.mp4' : 'file');
  const deliveryType = isVideo ? (options.deliveryType || 'authenticated') : (options.deliveryType || 'upload');

  if (!config.cloudName || !config.apiKey || !config.apiSecret) {
    throw new Error('Cloudinary credentials are not configured.');
  }

  const postMultipartToCloudinary = async (formData) => {
    return axios.post(
      `https://api.cloudinary.com/v1_1/${config.cloudName}/${uploadResourceType}/upload`,
      formData,
      {
        maxBodyLength: Infinity,
        maxContentLength: Infinity,
        timeout: uploadTimeout
      }
    );
  };

  try {
    const timestamp = Math.round(new Date().getTime() / 1000);
    const paramsMap = {
      folder,
      timestamp: timestamp.toString(),
      ...(deliveryType && deliveryType !== 'upload' ? { type: deliveryType } : {})
    };
    const paramsToSign = Object.keys(paramsMap)
      .sort()
      .map((k) => `${k}=${paramsMap[k]}`)
      .join('&') + config.apiSecret;
    const signature = crypto.createHash('sha1').update(paramsToSign).digest('hex');

    const formData = new FormData();
    formData.append('file', new Blob([fileBuffer], { type: mimetype || 'application/octet-stream' }), safeName);
    formData.append('api_key', config.apiKey);
    formData.append('timestamp', timestamp.toString());
    formData.append('signature', signature);
    formData.append('folder', folder);
    if (deliveryType && deliveryType !== 'upload') {
      formData.append('type', deliveryType);
    }

    const uploadRes = await postMultipartToCloudinary(formData);

    if (!uploadRes.data || !uploadRes.data.secure_url) {
      throw new Error('Cloudinary did not return a valid upload response');
    }

    return {
      public_id: uploadRes.data.public_id,
      secure_url: uploadRes.data.secure_url,
      format: uploadRes.data.format,
      resource_type: uploadRes.data.resource_type || (isVideo ? 'video' : 'image'),
      delivery_type: uploadRes.data.type || deliveryType,
      bytes: uploadRes.data.bytes
    };
  } catch (err) {
    const errMsg = redactVideoSecrets(err.response?.data?.error?.message || err.message);
    console.warn('Cloudinary signed upload failed or restricted permissions:', errMsg);

    // Never fall back to unsigned public upload for videos (must remain authenticated)
    if (isVideo) {
      return {
        public_id: '',
        secure_url: '',
        resource_type: 'video',
        delivery_type: deliveryType,
        bytes: fileBuffer.length,
        error: errMsg
      };
    }

    // Attempt unsigned Cloudinary upload preset fallback only for non-video assets (images/PDFs)
    try {
      const unsignedFormData = new FormData();
      unsignedFormData.append('file', new Blob([fileBuffer], { type: mimetype || 'application/octet-stream' }), safeName);
      unsignedFormData.append('upload_preset', 'ml_default');
      unsignedFormData.append('folder', folder);

      const unsignedRes = await postMultipartToCloudinary(unsignedFormData);

      if (unsignedRes.data && unsignedRes.data.secure_url) {
        return {
          public_id: unsignedRes.data.public_id,
          secure_url: unsignedRes.data.secure_url,
          format: unsignedRes.data.format,
          resource_type: unsignedRes.data.resource_type || 'image',
          delivery_type: unsignedRes.data.type || 'upload',
          bytes: unsignedRes.data.bytes
        };
      }
    } catch (uErr) {
      // Unsigned upload also unavailable
    }

    throw new Error(`Cloudinary upload failed: ${errMsg}`);
  }
};

/**
 * Determine whether a URL points to Cloudinary (vs OAuth avatars, data URIs, or local uploads)
 */
const isCloudinaryUrl = (value) => {
  if (!value || typeof value !== 'string') return false;
  return /(^https?:\/\/)?([^/]+\.)?cloudinary\.com\//i.test(value.trim());
};

exports.isCloudinaryUrl = isCloudinaryUrl;

/**
 * Extract the canonical Cloudinary public_id from a Cloudinary URL or return a bare public_id.
 * Returns empty string for non-Cloudinary external HTTP URLs, data URIs, and /uploads/ paths.
 */
const extractCloudinaryPublicId = (imageUrlOrPublicId, resourceType = 'image') => {
  if (!imageUrlOrPublicId || typeof imageUrlOrPublicId !== 'string') return '';
  const trimmed = imageUrlOrPublicId.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('/uploads/')) {
    return '';
  }

  if (isCloudinaryUrl(trimmed)) {
    // Strip query string / hash
    const cleanUrl = trimmed.split(/[?#]/)[0];
    const isRawAsset = resourceType === 'raw' || /\/raw\/upload\//i.test(cleanUrl);
    // Handle /upload/(transformations/)?(v12345/)?<public_id>(.ext)
    const uploadIdx = cleanUrl.indexOf('/upload/');
    if (uploadIdx === -1) return '';
    let remainder = cleanUrl.slice(uploadIdx + '/upload/'.length);
    const segments = remainder.split('/').filter(Boolean);
    // Drop optional version segment v123456 and any transformation segments before it
    const versionIndex = segments.findIndex((seg) => /^v\d+$/.test(seg));
    let assetSegments;
    if (versionIndex !== -1) {
      assetSegments = segments.slice(versionIndex + 1);
    } else {
      // Skip leading transformation-looking segments (containing commas or known transform prefixes like w_, c_, f_, q_, fl_)
      let firstAssetIdx = 0;
      while (
        firstAssetIdx < segments.length - 1 &&
        (/^[a-z]{1,3}_[^/]+(,|$)/.test(segments[firstAssetIdx]) || segments[firstAssetIdx].includes(','))
      ) {
        firstAssetIdx += 1;
      }
      assetSegments = segments.slice(firstAssetIdx);
    }
    if (!assetSegments.length) return '';
    const joined = assetSegments.join('/');
    // In Cloudinary, raw asset public_ids include their extension; image/video public_ids omit the extension
    return isRawAsset ? joined : joined.replace(/\.[a-zA-Z0-9]+$/, '');
  }

  // Reject arbitrary external HTTP(S) URLs (e.g., Google/GitHub avatars, mock CDN links)
  if (/^https?:\/\//i.test(trimmed)) {
    return '';
  }

  return trimmed;
};

exports.extractCloudinaryPublicId = extractCloudinaryPublicId;

/**
 * Delete a Cloudinary asset by public_id or Cloudinary URL.
 * Returns a structured status object so callers can handle strict retry/failure tracking
 * without crashing optional non-critical callers.
 */
exports.deleteCloudinaryAsset = async (imageUrlOrPublicId, resourceType = 'image', options = {}) => {
  const { strict = false } = options || {};
  if (!imageUrlOrPublicId || typeof imageUrlOrPublicId !== 'string') {
    return { ok: true, skipped: true, deleted: false, notFound: false, reason: 'empty' };
  }

  const publicId = extractCloudinaryPublicId(imageUrlOrPublicId, resourceType);
  if (!publicId) {
    return { ok: true, skipped: true, deleted: false, notFound: false, reason: 'non_cloudinary_asset' };
  }

  const primaryType = ['raw', 'video'].includes(resourceType) ? resourceType : 'image';

  try {
    const config = getCloudinaryConfig();
    if (!config.cloudName || !config.apiKey || !config.apiSecret) {
      const errMsg = 'Cloudinary credentials are not configured for asset deletion.';
      if (strict) throw new Error(errMsg);
      return { ok: false, skipped: false, deleted: false, notFound: false, publicId, resourceType: primaryType, error: errMsg };
    }

    const destroyWithType = async (type, deliveryType = 'upload') => {
      const timestamp = Math.round(new Date().getTime() / 1000);
      const signFields = {
        public_id: publicId,
        timestamp: timestamp.toString(),
        ...(deliveryType && deliveryType !== 'upload' ? { type: deliveryType } : {})
      };
      const paramsToSign = Object.keys(signFields)
        .sort()
        .map((k) => `${k}=${signFields[k]}`)
        .join('&') + config.apiSecret;
      const signature = crypto.createHash('sha1').update(paramsToSign).digest('hex');

      const params = new URLSearchParams();
      params.append('public_id', publicId);
      params.append('api_key', config.apiKey);
      params.append('timestamp', timestamp.toString());
      params.append('signature', signature);
      if (deliveryType && deliveryType !== 'upload') {
        params.append('type', deliveryType);
      }

      return axios.post(
        `https://api.cloudinary.com/v1_1/${config.cloudName}/${type}/destroy`,
        params.toString(),
        { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 10000 }
      );
    };

    const preferredDeliveryType = options.deliveryType || (primaryType === 'video' ? 'authenticated' : 'upload');
    let effectiveType = primaryType;
    let res = await destroyWithType(primaryType, preferredDeliveryType);
    let result = res?.data?.result;

    // For videos, try legacy 'upload' delivery type if not found under 'authenticated'
    if (primaryType === 'video' && result === 'not found' && preferredDeliveryType !== 'upload') {
      const legacyRes = await destroyWithType('video', 'upload');
      if (legacyRes?.data?.result === 'ok') {
        res = legacyRes;
        result = legacyRes.data.result;
      }
    }

    if (primaryType === 'image' && result === 'not found') {
      const rawRes = await destroyWithType('raw', 'upload');
      if (rawRes?.data?.result === 'ok') {
        res = rawRes;
        result = rawRes.data.result;
        effectiveType = 'raw';
      }
    }

    if (result === 'ok' || result === 'not found') {
      return {
        ok: true,
        skipped: false,
        deleted: result === 'ok',
        notFound: result === 'not found',
        publicId,
        resourceType: effectiveType
      };
    }

    const unexpectedMsg = `Unexpected Cloudinary destroy response for ${publicId}: ${JSON.stringify(res?.data || {})}`;
    if (strict) throw new Error(unexpectedMsg);
    return { ok: false, skipped: false, deleted: false, notFound: false, publicId, resourceType: effectiveType, error: unexpectedMsg };
  } catch (err) {
    const errMsg = err.response?.data?.error?.message || err.message || 'Cloudinary delete error';
    console.warn('Cloudinary asset deletion notice:', errMsg);
    if (strict) throw new Error(errMsg);
    return {
      ok: false,
      skipped: false,
      deleted: false,
      notFound: false,
      publicId,
      resourceType: primaryType,
      error: errMsg
    };
  }
};

/**
 * Delete a Mux video asset by assetId
 */
exports.deleteMuxAsset = async (assetId) => {
  if (
    !assetId ||
    typeof assetId !== 'string' ||
    assetId.startsWith('mock_') ||
    assetId.startsWith('mux_mock_') ||
    assetId.startsWith('local_') ||
    assetId.includes('/')
  ) {
    return;
  }
  try {
    const tokenId = process.env.MUX_TOKEN_ID;
    const tokenSecret = process.env.MUX_TOKEN_SECRET;
    if (!tokenId || !tokenSecret) return;

    await axios.delete(`https://api.mux.com/video/v1/assets/${assetId}`, {
      auth: { username: tokenId, password: tokenSecret },
      timeout: 10000
    });
    console.log(`[MUX] Successfully deleted asset ${assetId}`);
  } catch (err) {
    console.warn(`[MUX] Could not delete asset ${assetId}:`, err.response?.data || err.message);
  }
};

/**
 * POST /api/media/upload-credentials
 * Generate client-side direct upload signature/URL for Mux (signed policy) or Cloudinary
 */
exports.getUploadCredentials = async (req, res) => {
  try {
    const { type } = req.body; // 'video' | 'document' | 'image'

    if (type === 'video') {
      const tokenId = process.env.MUX_TOKEN_ID;
      const tokenSecret = process.env.MUX_TOKEN_SECRET;

      // Fail closed: NEVER create public Mux uploads when signing keys are missing
      if (!isMuxSigningConfigured()) {
        logMissingMuxSigningKeys('getUploadCredentials');
        return res.status(503).json({
          success: false,
          code: 'MUX_SIGNING_KEY_MISSING',
          message: 'Signed video playback is not configured on the server (missing MUX_SIGNING_KEY_ID or MUX_SIGNING_PRIVATE_KEY). New video uploads are disabled until signing keys are set.'
        });
      }

      if (!tokenId || !tokenSecret) {
        return res.json({
          success: true,
          provider: 'cloudinary_fallback',
          isMock: false,
          uploadUrl: null,
          warning: 'Mux credentials not configured; use direct server/Cloudinary authenticated video upload.'
        });
      }

      try {
        const response = await axios.post(
          'https://api.mux.com/video/v1/uploads',
          {
            new_asset_settings: {
              playback_policy: ['signed'],
              mp4_support: 'capped-1080p'
            },
            cors_origin: process.env.FRONTEND_URL || '*'
          },
          {
            auth: {
              username: tokenId,
              password: tokenSecret
            },
            headers: { 'Content-Type': 'application/json' },
            timeout: 10000
          }
        );

        const data = response.data?.data;
        const opaquePollId = data?.id
          ? encryptUploadTicket({ uploadId: data.id, assetId: data.asset_id || '', ownerId: String(req.user?.id || '') })
          : '';
        return res.json({
          success: true,
          uploadUrl: data?.url,
          uploadId: opaquePollId,
          uploadTicket: opaquePollId
        });
      } catch (muxErr) {
        const muxErrMsg = redactVideoSecrets(muxErr.response?.data?.error?.messages?.[0] || muxErr.message);
        console.error('Mux Direct Upload Error:', muxErrMsg);
        return res.status(502).json({
          success: false,
          code: 'MUX_UPLOAD_ERROR',
          message: muxErrMsg || 'Unable to initialize signed Mux direct upload. Please try again.'
        });
      }
    } else {
      // Document / Image upload to Cloudinary
      const config = getCloudinaryConfig();
      if (!config.cloudName || !config.apiKey || !config.apiSecret) {
        return res.json({
          success: true,
          provider: 'cloudinary',
          isMock: true,
          uploadUrl: null,
          warning: 'Cloudinary configuration incomplete'
        });
      }

      const timestamp = Math.round(new Date().getTime() / 1000);
      const folder = 'upskillr_course_materials';
      const paramsToSign = `folder=${folder}&timestamp=${timestamp}${config.apiSecret}`;
      const signature = crypto.createHash('sha1').update(paramsToSign).digest('hex');

      return res.json({
        success: true,
        provider: 'cloudinary',
        apiKey: config.apiKey,
        cloudName: config.cloudName,
        timestamp,
        folder,
        signature,
        uploadUrl: `https://api.cloudinary.com/v1_1/${config.cloudName}/auto/upload`
      });
    }
  } catch (err) {
    console.error('getUploadCredentials error:', redactVideoSecrets(err.message));
    res.status(500).json({ success: false, message: 'Failed to generate upload credentials.' });
  }
};

/**
 * Helper to verify that an instructor owns any course referencing the given Mux asset/upload ID.
 * If not yet attached to any course (brand new upload in progress), allows the authenticated instructor.
 */
const verifyMuxAssetOwnershipIfAttached = async (assetOrUploadId, user) => {
  if (!assetOrUploadId || !user) return { allowed: false };
  if (user.role === 'admin') return { allowed: true };

  const ownerCourses = await Course.find({
    $or: [
      { 'modules.lessons.items.video.muxAssetId': assetOrUploadId },
      { 'modules.lessons.items.video.muxPlaybackId': assetOrUploadId },
      { 'modules.lessons.items.video.muxSignedPlaybackId': assetOrUploadId },
      { 'modules.lessons.items.video.muxPublicPlaybackId': assetOrUploadId }
    ]
  })
    .select('instructorId')
    .lean();

  if (ownerCourses.length === 0) {
    return { allowed: true, attached: false };
  }

  const ownsAny = ownerCourses.some((c) => String(c.instructorId) === String(user.id));
  return { allowed: ownsAny, attached: true };
};

/**
 * Helper to format a Mux asset response OPAQUELY — never returns playbackId, assetId,
 * provider URLs, or upstream tokens to the browser. Returns an encrypted uploadTicket
 * that the backend decrypts when saving the lesson item.
 */
const formatMuxAssetStatusPayload = (asset) => {
  const playbackIds = Array.isArray(asset?.playback_ids) ? asset.playback_ids : [];
  const signedEntry = playbackIds.find((p) => p.policy === 'signed');
  const publicEntry = playbackIds.find((p) => p.policy === 'public');
  const chosen = signedEntry || publicEntry || playbackIds[0] || null;
  const playbackId = chosen?.id || '';
  const policy = chosen?.policy || '';
  const duration = Math.round(asset?.duration || 0);

  if (policy === 'signed' && !isMuxSigningConfigured()) {
    logMissingMuxSigningKeys('formatMuxAssetStatusPayload');
    return {
      error: {
        status: 503,
        code: 'MUX_SIGNING_KEY_MISSING',
        message: 'Video signing keys are not configured on the server.'
      }
    };
  }

  const uploadTicket = (asset?.id && playbackId)
    ? encryptUploadTicket({
        provider: 'mux',
        muxAssetId: asset.id,
        muxPlaybackId: playbackId,
        muxSignedPlaybackId: policy === 'signed' ? playbackId : '',
        playbackPolicy: policy || 'public',
        duration
      })
    : '';

  return {
    payload: {
      success: true,
      status: asset.status,
      duration,
      hasVideo: Boolean(playbackId),
      uploadTicket
    }
  };
};

/**
 * GET /api/media/mux-upload/:uploadId
 * Accepts either an opaque encrypted upload ticket (preferred) or a raw Mux upload ID.
 * Never returns provider IDs or URLs.
 */
exports.getMuxUploadStatus = async (req, res) => {
  try {
    const rawParam = req.params.uploadId;
    const decrypted = decryptUploadTicket(rawParam);
    if (decrypted?.ownerId && String(decrypted.ownerId) !== String(req.user?.id || '') && req.user?.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Forbidden.' });
    }
    const uploadId = decrypted?.uploadId || rawParam;
    const tokenId = process.env.MUX_TOKEN_ID;
    const tokenSecret = process.env.MUX_TOKEN_SECRET;

    if (!tokenId || !tokenSecret) {
      return res.status(503).json({
        success: false,
        code: 'MUX_NOT_CONFIGURED',
        message: 'Video processing service is not configured on the server.'
      });
    }

    const uploadRes = await axios.get(`https://api.mux.com/video/v1/uploads/${uploadId}`, {
      auth: { username: tokenId, password: tokenSecret },
      timeout: 8000
    });

    const uploadData = uploadRes.data?.data;
    if (!uploadData) {
      return res.status(404).json({ success: false, message: 'Upload not found.' });
    }

    if (uploadData.status === 'waiting') {
      return res.json({ success: true, status: 'waiting' });
    }

    if (uploadData.status === 'errored' || uploadData.status === 'timed_out') {
      return res.json({
        success: false,
        status: 'failed',
        message: 'Video upload failed during processing.'
      });
    }

    // Asset created - fetch asset details
    const assetId = uploadData.asset_id;
    if (!assetId) {
      return res.json({ success: true, status: 'processing' });
    }

    const ownership = await verifyMuxAssetOwnershipIfAttached(assetId, req.user);
    if (!ownership.allowed) {
      return res.status(403).json({ success: false, message: 'Forbidden.' });
    }

    const assetRes = await axios.get(`https://api.mux.com/video/v1/assets/${assetId}`, {
      auth: { username: tokenId, password: tokenSecret },
      timeout: 8000
    });

    const asset = assetRes.data?.data;
    if (!asset) {
      return res.json({ success: true, status: 'processing' });
    }

    if (asset.status === 'ready') {
      const formatted = formatMuxAssetStatusPayload(asset);
      if (formatted.error) {
        return res.status(formatted.error.status).json({
          success: false,
          code: formatted.error.code,
          message: formatted.error.message
        });
      }
      return res.json(formatted.payload);
    }

    if (asset.status === 'errored') {
      return res.json({
        success: false,
        status: 'failed',
        message: 'Video processing error.'
      });
    }

    return res.json({
      success: true,
      status: 'processing'
    });
  } catch (err) {
    console.error('getMuxUploadStatus error:', redactVideoSecrets(err.message));
    res.status(500).json({ success: false, message: 'Failed to check upload status.' });
  }
};

/**
 * GET /api/media/mux-asset/:assetId
 * Query Mux asset directly for playback info and duration
 */
exports.getMuxAssetStatus = async (req, res) => {
  try {
    const { assetId } = req.params;
    const tokenId = process.env.MUX_TOKEN_ID;
    const tokenSecret = process.env.MUX_TOKEN_SECRET;

    if (!assetId || assetId.startsWith('local_') || assetId.includes('/')) {
      return res.status(404).json({
        success: false,
        status: 'not_mux',
        message: 'This video is stored outside Mux and cannot be synced as a Mux asset.'
      });
    }

    if (!tokenId || !tokenSecret || isMockPlaybackId(assetId)) {
      return res.status(404).json({
        success: false,
        status: 'unavailable',
        message: 'Mux asset is unavailable or mock-only.'
      });
    }

    const ownership = await verifyMuxAssetOwnershipIfAttached(assetId, req.user);
    if (!ownership.allowed) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. You do not own this video asset.'
      });
    }

    let asset = null;
    try {
      const assetRes = await axios.get(`https://api.mux.com/video/v1/assets/${assetId}`, {
        auth: { username: tokenId, password: tokenSecret },
        timeout: 8000
      });
      asset = assetRes.data?.data;
    } catch (assetErr) {
      // If caller saved an uploadId while encoding was pending, resolve its asset_id
      if (assetErr.response?.status === 404) {
        const uploadRes = await axios.get(`https://api.mux.com/video/v1/uploads/${assetId}`, {
          auth: { username: tokenId, password: tokenSecret },
          timeout: 8000
        });
        const resolvedAssetId = uploadRes.data?.data?.asset_id;
        if (!resolvedAssetId) {
          return res.json({ success: true, status: 'processing', assetId });
        }
        const resolvedOwnership = await verifyMuxAssetOwnershipIfAttached(resolvedAssetId, req.user);
        if (!resolvedOwnership.allowed) {
          return res.status(403).json({ success: false, message: 'Forbidden. You do not own this video asset.' });
        }
        const resolvedRes = await axios.get(`https://api.mux.com/video/v1/assets/${resolvedAssetId}`, {
          auth: { username: tokenId, password: tokenSecret },
          timeout: 8000
        });
        asset = resolvedRes.data?.data;
      } else {
        throw assetErr;
      }
    }

    if (!asset) {
      return res.status(404).json({ success: false, message: 'Asset not found on Mux.' });
    }

    const formatted = formatMuxAssetStatusPayload(asset);
    if (formatted.error) {
      return res.status(formatted.error.status).json({
        success: false,
        code: formatted.error.code,
        message: formatted.error.message
      });
    }

    return res.json(formatted.payload);
  } catch (err) {
    if (err.response?.status === 404) {
      return res.status(404).json({ success: false, status: 'not_found', message: 'Asset not found on Mux.' });
    }
    console.error('getMuxAssetStatus error:', redactVideoSecrets(err.message));
    res.status(500).json({ success: false, message: 'Failed to check Mux asset status.' });
  }
};

/**
 * POST /api/media/mux-webhook
 * Webhook handler for Mux events (video.asset.ready, etc.)
 * Strictly verifies mux-signature header using MUX_WEBHOOK_SECRET (fails closed).
 */
exports.muxWebhook = async (req, res) => {
  try {
    if (!isMuxWebhookConfigured()) {
      logMissingMuxWebhookSecret('muxWebhook');
      return res.status(503).json({
        received: false,
        code: 'MUX_WEBHOOK_SECRET_MISSING',
        message: 'Webhook signature verification is not configured on the server.'
      });
    }

    const signatureHeader = req.headers['mux-signature'];
    const rawBody = req.rawBody;
    const verification = verifyMuxWebhookSignature(rawBody, signatureHeader, process.env.MUX_WEBHOOK_SECRET);

    if (!verification.valid) {
      console.warn(`[MUX WEBHOOK] Rejected request (${verification.reason}).`);
      return res.status(401).json({
        received: false,
        message: 'Invalid webhook signature.'
      });
    }

    const event = req.body;
    console.log('[MUX WEBHOOK]', event?.type);

    if (event?.type === 'video.asset.ready') {
      const assetId = event.data?.id;
      const playbackIds = Array.isArray(event.data?.playback_ids) ? event.data.playback_ids : [];
      const signedEntry = playbackIds.find((p) => p.policy === 'signed');
      const publicEntry = playbackIds.find((p) => p.policy === 'public');
      const chosen = signedEntry || publicEntry || playbackIds[0];
      const playbackId = chosen?.id;
      const policy = chosen?.policy || '';
      const duration = event.data?.duration || 0;

      if (assetId && playbackId) {
        const courses = await Course.find({ 'modules.lessons.items.video.muxAssetId': assetId });
        for (const course of courses) {
          let updated = false;
          for (const mod of course.modules) {
            for (const lesson of mod.lessons) {
              for (const item of lesson.items) {
                if (item.video && item.video.muxAssetId === assetId) {
                  if (policy === 'signed') {
                    item.video.muxSignedPlaybackId = playbackId;
                    item.video.muxPlaybackId = playbackId;
                    item.video.playbackPolicy = 'signed';
                    item.video.provider = 'mux';
                  } else if (item.video.playbackPolicy !== 'signed') {
                    item.video.muxPublicPlaybackId = playbackId;
                    item.video.muxPlaybackId = playbackId;
                    item.video.playbackPolicy = policy || 'public';
                    item.video.provider = 'mux';
                  }
                  item.video.duration = duration;
                  item.video.status = 'ready';
                  updated = true;
                }
              }
            }
          }
          if (updated) {
            await course.save();
          }
        }
      }
    }

    res.status(200).json({ received: true });
  } catch (err) {
    console.error('muxWebhook error:', redactVideoSecrets(err.message));
    res.status(500).json({ received: false, error: 'Webhook processing error.' });
  }
};
