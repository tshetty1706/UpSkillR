const crypto = require('crypto');
const axios = require('axios');
const Course = require('../model/Course');

// Parse Cloudinary credentials from CLOUDINARY_URL or direct env vars
const getCloudinaryConfig = () => {
  if (process.env.CLOUDINARY_URL) {
    // Format: cloudinary://api_key:api_secret@cloud_name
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

exports.getCloudinaryConfig = getCloudinaryConfig;

/**
 * Upload a memory buffer directly to Cloudinary without touching local disk
 */
exports.uploadBufferToCloudinary = async (fileBuffer, mimetype, originalname = 'file', folder = 'upskillr_uploads') => {
  const config = getCloudinaryConfig();
  const isVideo = typeof mimetype === 'string' && mimetype.toLowerCase().startsWith('video/');
  const uploadResourceType = isVideo ? 'video' : 'auto';
  const uploadTimeout = isVideo ? 180000 : 60000;
  const safeName = originalname || (isVideo ? 'video.mp4' : 'file');

  if (!config.cloudName || !config.apiKey || !config.apiSecret) {
    console.warn('Cloudinary credentials incomplete.');
    if (isVideo) {
      return {
        public_id: '',
        secure_url: '',
        resource_type: 'video',
        bytes: fileBuffer.length,
        error: 'Cloudinary credentials incomplete'
      };
    }
    const base64Data = `data:${mimetype};base64,${fileBuffer.toString('base64')}`;
    return {
      public_id: '',
      secure_url: base64Data,
      format: mimetype.split('/')[1] || 'png',
      bytes: fileBuffer.length
    };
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
    const paramsToSign = `folder=${folder}&timestamp=${timestamp}${config.apiSecret}`;
    const signature = crypto.createHash('sha1').update(paramsToSign).digest('hex');

    const formData = new FormData();
    formData.append('file', new Blob([fileBuffer], { type: mimetype || 'application/octet-stream' }), safeName);
    formData.append('api_key', config.apiKey);
    formData.append('timestamp', timestamp.toString());
    formData.append('signature', signature);
    formData.append('folder', folder);

    const uploadRes = await postMultipartToCloudinary(formData);

    if (!uploadRes.data || !uploadRes.data.secure_url) {
      throw new Error('Cloudinary did not return a valid secure_url');
    }

    return {
      public_id: uploadRes.data.public_id,
      secure_url: uploadRes.data.secure_url,
      format: uploadRes.data.format,
      resource_type: uploadRes.data.resource_type || (isVideo ? 'video' : 'image'),
      bytes: uploadRes.data.bytes
    };
  } catch (err) {
    const errMsg = err.response?.data?.error?.message || err.message;
    console.warn('Cloudinary signed upload failed or restricted permissions:', errMsg);

    // Attempt unsigned Cloudinary upload preset fallback if available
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
          resource_type: unsignedRes.data.resource_type || (isVideo ? 'video' : 'image'),
          bytes: unsignedRes.data.bytes
        };
      }
    } catch (uErr) {
      // Unsigned upload also unavailable
    }

    if (isVideo) {
      return {
        public_id: '',
        secure_url: '',
        resource_type: 'video',
        bytes: fileBuffer.length,
        error: errMsg
      };
    }

    // Fallback to Data URL so photo upload always succeeds cleanly for the user
    const base64Data = `data:${mimetype};base64,${fileBuffer.toString('base64')}`;
    return {
      public_id: '',
      secure_url: base64Data,
      format: mimetype.split('/')[1] || 'png',
      resource_type: 'image',
      bytes: fileBuffer.length
    };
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

    const destroyWithType = async (type) => {
      const timestamp = Math.round(new Date().getTime() / 1000);
      const paramsToSign = `public_id=${publicId}&timestamp=${timestamp}${config.apiSecret}`;
      const signature = crypto.createHash('sha1').update(paramsToSign).digest('hex');

      const params = new URLSearchParams();
      params.append('public_id', publicId);
      params.append('api_key', config.apiKey);
      params.append('timestamp', timestamp.toString());
      params.append('signature', signature);

      return axios.post(
        `https://api.cloudinary.com/v1_1/${config.cloudName}/${type}/destroy`,
        params.toString(),
        { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 10000 }
      );
    };

    let effectiveType = primaryType;
    let res = await destroyWithType(primaryType);
    let result = res?.data?.result;

    if (primaryType === 'image' && result === 'not found') {
      const rawRes = await destroyWithType('raw');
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
 * Generate client-side direct upload signature/URL for Mux or Cloudinary
 */
exports.getUploadCredentials = async (req, res) => {
  try {
    const { type } = req.body; // 'video' | 'document' | 'image'

    if (type === 'video') {
      const tokenId = process.env.MUX_TOKEN_ID;
      const tokenSecret = process.env.MUX_TOKEN_SECRET;

      if (!tokenId || !tokenSecret) {
        return res.json({
          success: true,
          provider: 'cloudinary_fallback',
          isMock: false,
          uploadUrl: null,
          warning: 'Mux credentials not configured; use direct server/Cloudinary video upload.'
        });
      }

      try {
        const response = await axios.post(
          'https://api.mux.com/video/v1/uploads',
          {
            new_asset_settings: {
              playback_policy: ['public'],
              mp4_support: 'capped-1080p'
            },
            cors_origin: '*'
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
        return res.json({
          success: true,
          provider: 'mux',
          uploadUrl: data?.url,
          uploadId: data?.id,
          assetId: data?.asset_id || null
        });
      } catch (muxErr) {
        const muxErrMsg = muxErr.response?.data?.error?.messages?.[0] || muxErr.message;
        console.error('Mux Direct Upload Error:', muxErr.response?.data || muxErr.message);
        // Signal fallback to Cloudinary/server video upload without returning bogus mock playback IDs
        return res.json({
          success: true,
          provider: 'cloudinary_fallback',
          isMock: false,
          uploadUrl: null,
          warning: muxErrMsg || 'Mux direct upload unavailable; falling back to server/Cloudinary upload.'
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
    console.error('getUploadCredentials error:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * GET /api/media/mux-upload/:uploadId
 * Check status of an upload and its underlying Mux asset
 */
exports.getMuxUploadStatus = async (req, res) => {
  try {
    const { uploadId } = req.params;
    const tokenId = process.env.MUX_TOKEN_ID;
    const tokenSecret = process.env.MUX_TOKEN_SECRET;

    if (!tokenId || !tokenSecret) {
      return res.json({
        success: true,
        status: 'ready',
        isMock: true,
        assetId: `mock_asset_${uploadId}`,
        playbackId: `mock_playback_${uploadId}`,
        duration: 0
      });
    }

    const uploadRes = await axios.get(`https://api.mux.com/video/v1/uploads/${uploadId}`, {
      auth: { username: tokenId, password: tokenSecret },
      timeout: 8000
    });

    const uploadData = uploadRes.data?.data;
    if (!uploadData) {
      return res.status(404).json({ success: false, message: 'Upload not found on Mux.' });
    }

    if (uploadData.status === 'waiting') {
      return res.json({ success: true, status: 'waiting', uploadId });
    }

    if (uploadData.status === 'errored' || uploadData.status === 'timed_out') {
      return res.json({
        success: false,
        status: 'failed',
        message: uploadData.error?.message || `Mux upload ${uploadData.status}`
      });
    }

    // Asset created - fetch asset details
    const assetId = uploadData.asset_id;
    if (!assetId) {
      return res.json({ success: true, status: 'processing', uploadId });
    }

    const assetRes = await axios.get(`https://api.mux.com/video/v1/assets/${assetId}`, {
      auth: { username: tokenId, password: tokenSecret },
      timeout: 8000
    });

    const asset = assetRes.data?.data;
    if (!asset) {
      return res.json({ success: true, status: 'processing', assetId });
    }

    if (asset.status === 'ready') {
      const playbackId = asset.playback_ids?.[0]?.id || '';
      const duration = Math.round(asset.duration || 0);

      return res.json({
        success: true,
        status: 'ready',
        assetId: asset.id,
        playbackId,
        duration,
        videoUrl: playbackId ? `https://stream.mux.com/${playbackId}.m3u8` : '',
        mp4Url: playbackId ? `https://stream.mux.com/${playbackId}/capped-1080p.mp4` : '',
        thumbnailUrl: playbackId ? `https://image.mux.com/${playbackId}/thumbnail.jpg` : ''
      });
    }

    if (asset.status === 'errored') {
      return res.json({
        success: false,
        status: 'failed',
        message: asset.errors?.messages?.[0] || 'Mux video processing error.'
      });
    }

    // Still preparing
    return res.json({
      success: true,
      status: 'processing',
      assetId: asset.id
    });
  } catch (err) {
    console.error('getMuxUploadStatus error:', err.response?.data || err.message);
    res.status(500).json({ success: false, message: err.message });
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

    if (!tokenId || !tokenSecret || assetId.startsWith('mock_') || assetId.startsWith('mux_mock_')) {
      return res.status(404).json({
        success: false,
        status: 'unavailable',
        message: 'Mux asset is unavailable or mock-only.'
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

    const playbackId = asset.playback_ids?.[0]?.id || '';
    const duration = Math.round(asset.duration || 0);

    return res.json({
      success: true,
      status: asset.status,
      assetId: asset.id,
      playbackId,
      duration,
      videoUrl: playbackId ? `https://stream.mux.com/${playbackId}.m3u8` : '',
      mp4Url: playbackId ? `https://stream.mux.com/${playbackId}/capped-1080p.mp4` : '',
      thumbnailUrl: playbackId ? `https://image.mux.com/${playbackId}/thumbnail.jpg` : ''
    });
  } catch (err) {
    if (err.response?.status === 404) {
      return res.status(404).json({ success: false, status: 'not_found', message: 'Asset not found on Mux.' });
    }
    console.error('getMuxAssetStatus error:', err.response?.data || err.message);
    res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * POST /api/media/mux-webhook
 * Webhook handler for Mux events (video.asset.ready, etc.)
 */
exports.muxWebhook = async (req, res) => {
  try {
    const event = req.body;
    console.log('[MUX WEBHOOK]', event?.type);

    if (event?.type === 'video.asset.ready') {
      const assetId = event.data?.id;
      const playbackId = event.data?.playback_ids?.[0]?.id;
      const duration = event.data?.duration || 0;

      if (assetId && playbackId) {
        // Scan courses to update item video playbackId
        const courses = await Course.find({ 'modules.lessons.items.video.muxAssetId': assetId });
        for (const course of courses) {
          let updated = false;
          for (const mod of course.modules) {
            for (const lesson of mod.lessons) {
              for (const item of lesson.items) {
                if (item.video && item.video.muxAssetId === assetId) {
                  item.video.muxPlaybackId = playbackId;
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
    console.error('muxWebhook error:', err);
    res.status(500).json({ received: false, error: err.message });
  }
};
