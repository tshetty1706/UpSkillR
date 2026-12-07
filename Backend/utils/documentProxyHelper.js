const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const axios = require('axios');
const { getCloudinaryConfig, extractCloudinaryPublicId, isCloudinaryUrl } = require('../controller/mediaController');

const MIME_BY_EXT = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
};

const sanitizeFilename = (name, fallbackExt = '') => {
  const base = String(name || 'document')
    .replace(/["\\\r\n]/g, '')
    .replace(/[/<>:|?*]/g, '_')
    .trim();
  if (!base) return `document${fallbackExt}`;
  if (fallbackExt && !path.extname(base)) return `${base}${fallbackExt}`;
  return base;
};

const inferMimeFromUrlOrName = (fileUrl, fileName = '') => {
  const check = `${fileName} ${fileUrl}`.toLowerCase();
  if (/\.pdf(\?|$)/.test(check)) return 'application/pdf';
  if (/\.png(\?|$)/.test(check)) return 'image/png';
  if (/\.jpe?g(\?|$)/.test(check)) return 'image/jpeg';
  if (/\.webp(\?|$)/.test(check)) return 'image/webp';
  if (/\.gif(\?|$)/.test(check)) return 'image/gif';
  if (/\.svg(\?|$)/.test(check)) return 'image/svg+xml';
  if (/\.docx(\?|$)/.test(check)) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (/\.doc(\?|$)/.test(check)) return 'application/msword';
  return 'application/octet-stream';
};

/**
 * Generates a signed Cloudinary download API URL for assets that return 401 ACL failure on public CDN.
 */
const buildCloudinarySignedDownloadUrl = (fileUrl, resourceType = 'image') => {
  const cfg = getCloudinaryConfig();
  if (!cfg.cloudName || !cfg.apiKey || !cfg.apiSecret) return null;

  const publicId = extractCloudinaryPublicId(fileUrl, resourceType);
  if (!publicId) return null;

  const cleanUrl = String(fileUrl).split(/[?#]/)[0];
  const extMatch = cleanUrl.match(/\.([a-zA-Z0-9]+)$/);
  const format = resourceType === 'raw' ? '' : (extMatch ? extMatch[1].toLowerCase() : '');
  const timestamp = Math.round(Date.now() / 1000);

  const signParts = [];
  if (format) signParts.push(`format=${format}`);
  signParts.push(`public_id=${publicId}`);
  signParts.push(`timestamp=${timestamp}`);
  signParts.push(`type=upload`);
  const signature = crypto
    .createHash('sha1')
    .update(`${signParts.join('&')}${cfg.apiSecret}`)
    .digest('hex');

  const queryParts = [
    `api_key=${encodeURIComponent(cfg.apiKey)}`,
    ...(format ? [`format=${encodeURIComponent(format)}`] : []),
    `public_id=${encodeURIComponent(publicId)}`,
    `timestamp=${timestamp}`,
    `type=upload`,
    `signature=${signature}`
  ];

  return `https://api.cloudinary.com/v1_1/${cfg.cloudName}/${resourceType}/download?${queryParts.join('&')}`;
};

/**
 * Fetches a remote HTTP(S) or Cloudinary URL into a raw Buffer with automatic signed Cloudinary fallback.
 */
const fetchRemoteBufferWithCloudinaryFallback = async (trimmedUrl, expectedAccept = '*/*') => {
  const inferredMime = inferMimeFromUrlOrName(trimmedUrl);
  let fileBuffer = null;
  let contentType = inferredMime;

  try {
    const directRes = await axios.get(trimmedUrl, {
      responseType: 'arraybuffer',
      timeout: 30000,
      headers: { Accept: expectedAccept }
    });
    fileBuffer = Buffer.from(directRes.data);
    if (directRes.headers['content-type'] && directRes.headers['content-type'] !== 'application/octet-stream') {
      contentType = directRes.headers['content-type'];
    }
    return { buffer: fileBuffer, contentType };
  } catch (directErr) {
    if (isCloudinaryUrl(trimmedUrl)) {
      const resourceTypesToTry = /\/raw\/upload\//i.test(trimmedUrl) ? ['raw', 'image'] : ['image', 'raw'];
      for (const rType of resourceTypesToTry) {
        const signedUrl = buildCloudinarySignedDownloadUrl(trimmedUrl, rType);
        if (!signedUrl) continue;
        try {
          const signedRes = await axios.get(signedUrl, {
            responseType: 'arraybuffer',
            timeout: 30000
          });
          fileBuffer = Buffer.from(signedRes.data);
          if (signedRes.headers['content-type'] && signedRes.headers['content-type'] !== 'application/octet-stream') {
            contentType = signedRes.headers['content-type'];
          }
          return { buffer: fileBuffer, contentType };
        } catch (_) {
          // Try next resource type
        }
      }
    }

    const status = directErr.response?.status || 500;
    const err = new Error(status === 404 ? 'Document asset not found in storage.' : 'Could not retrieve document from storage.');
    err.statusCode = status === 404 ? 404 : 502;
    err.cause = directErr;
    throw err;
  }
};

exports.fetchRemoteBufferWithCloudinaryFallback = fetchRemoteBufferWithCloudinaryFallback;

/**
 * Streams or sends a document from data URL, local /uploads/, or Cloudinary/remote URL.
 * Automatically falls back to signed Cloudinary download API if CDN delivery returns 401/403.
 */
exports.streamDocumentToResponse = async ({
  fileUrl,
  filename = '',
  download = false,
  res
}) => {
  if (!fileUrl || typeof fileUrl !== 'string') {
    return res.status(400).json({ success: false, message: 'File URL is required.' });
  }

  const trimmedUrl = fileUrl.trim();
  const disposition = download ? 'attachment' : 'inline';

  // 1. Base64 Data URLs
  if (trimmedUrl.startsWith('data:')) {
    const matches = trimmedUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!matches || matches.length !== 3) {
      return res.status(400).json({ success: false, message: 'Invalid base64 document payload.' });
    }
    const mimeType = matches[1];
    const buffer = Buffer.from(matches[2], 'base64');
    const ext = mimeType.includes('pdf') ? '.pdf' : (mimeType.includes('png') ? '.png' : mimeType.includes('jpeg') ? '.jpg' : '');
    const safeName = sanitizeFilename(filename || `document${ext}`, ext);
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Disposition', `${disposition}; filename="${safeName}"`);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    return res.send(buffer);
  }

  // 2. Local /uploads/ files (with path traversal guard)
  if (trimmedUrl.startsWith('/uploads/') || trimmedUrl.includes('/uploads/')) {
    const cleanPath = trimmedUrl.startsWith('http') ? new URL(trimmedUrl).pathname : trimmedUrl;
    const relativeUploadPath = cleanPath.substring(cleanPath.indexOf('/uploads/')).replace(/^\/+/, '');
    const uploadsRoot = path.resolve(__dirname, '..', 'uploads');
    const resolvedPath = path.resolve(__dirname, '..', relativeUploadPath);

    if (!resolvedPath.startsWith(uploadsRoot + path.sep) || !fs.existsSync(resolvedPath)) {
      return res.status(404).json({ success: false, message: 'Local document file not found.' });
    }

    const ext = path.extname(resolvedPath).toLowerCase();
    const mimeType = MIME_BY_EXT[ext] || 'application/octet-stream';
    const safeName = sanitizeFilename(filename || path.basename(resolvedPath), ext);
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Disposition', `${disposition}; filename="${safeName}"`);
    return fs.createReadStream(resolvedPath).pipe(res);
  }

  // 3. Remote HTTP(S) / Cloudinary URLs
  if (!trimmedUrl.startsWith('http://') && !trimmedUrl.startsWith('https://')) {
    return res.status(403).json({ success: false, message: 'Invalid or unauthorized document source.' });
  }

  const inferredMime = inferMimeFromUrlOrName(trimmedUrl, filename);
  let fileBuffer;
  let contentType;

  try {
    const result = await fetchRemoteBufferWithCloudinaryFallback(
      trimmedUrl,
      inferredMime === 'application/pdf' ? 'application/pdf,*/*' : '*/*'
    );
    fileBuffer = result.buffer;
    contentType = result.contentType;
  } catch (fetchErr) {
    console.error('[DOCUMENT PROXY] Failed fetching document:', trimmedUrl, fetchErr.statusCode, fetchErr.message);
    return res.status(fetchErr.statusCode || 502).json({
      success: false,
      message: fetchErr.message || 'Could not retrieve document from storage.'
    });
  }

  const ext = contentType.includes('pdf') ? '.pdf' : (contentType.includes('png') ? '.png' : contentType.includes('jpeg') ? '.jpg' : '');
  const safeName = sanitizeFilename(filename || `document${ext}`, ext);
  res.setHeader('Content-Type', contentType || 'application/pdf');
  res.setHeader('Content-Disposition', `${disposition}; filename="${safeName}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  return res.send(fileBuffer);
};

/**
 * Checks if a remote avatar URL exists cleanly (caches 404 failures briefly to avoid repeated slow probes).
 */
const avatarHealthCache = new Map();
exports.resolveSafeAvatarUrl = async (avatarUrl) => {
  if (!avatarUrl || typeof avatarUrl !== 'string') return '';
  const trimmed = avatarUrl.trim();
  if (!trimmed) return '';
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
    return trimmed;
  }
  if (!isCloudinaryUrl(trimmed)) return trimmed;

  const cached = avatarHealthCache.get(trimmed);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.valid ? trimmed : '';
  }

  try {
    await axios.head(trimmed, { timeout: 3500 });
    avatarHealthCache.set(trimmed, { valid: true, expiresAt: Date.now() + 5 * 60 * 1000 });
    return trimmed;
  } catch (err) {
    const status = err.response?.status;
    console.warn(`[AVATAR CHECK] Cloudinary avatar inaccessible (${status || err.message}): ${trimmed}`);
    avatarHealthCache.set(trimmed, { valid: false, expiresAt: Date.now() + 5 * 60 * 1000 });
    return '';
  }
};
