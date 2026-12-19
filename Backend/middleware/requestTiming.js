const MAX_RECORDS = 500;
const recentRequests = [];

function normalizeRouteLabel(req) {
  const base = req.baseUrl || '';
  const routePath = req.route && req.route.path
    ? (typeof req.route.path === 'string' ? req.route.path : String(req.route.path))
    : '';
  if (base || routePath) {
    return `${base}${routePath}` || '/';
  }
  const raw = req.originalUrl || req.url || '/';
  return raw.split('?')[0];
}

/**
 * Lightweight request-timing middleware recording method, route, status,
 * duration (ms), and response size (bytes). Warns on slow requests (> 500 ms).
 */
function requestTimingMiddleware(req, res, next) {
  const rawUrl = req.originalUrl || req.url || '';
  if (rawUrl.includes('/video/') && (rawUrl.includes('/courses/'))) {
    // Skip payload/URL/timing capture on video proxy routes to avoid logging opaque tokens or buffering overhead
    return next();
  }
  const startNs = process.hrtime.bigint();
  let bytesWritten = 0;

  const origWrite = res.write;
  const origEnd = res.end;

  res.write = function wrappedWrite(chunk, encoding, callback) {
    if (chunk) {
      bytesWritten += Buffer.isBuffer(chunk)
        ? chunk.length
        : Buffer.byteLength(String(chunk), typeof encoding === 'string' ? encoding : 'utf8');
    }
    return origWrite.apply(this, arguments);
  };

  res.end = function wrappedEnd(chunk, encoding, callback) {
    if (chunk) {
      bytesWritten += Buffer.isBuffer(chunk)
        ? chunk.length
        : Buffer.byteLength(String(chunk), typeof encoding === 'string' ? encoding : 'utf8');
    }
    return origEnd.apply(this, arguments);
  };

  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startNs) / 1e6;
    const contentLengthHeader = Number(res.getHeader('content-length'));
    const responseSizeBytes = Number.isFinite(contentLengthHeader) && contentLengthHeader >= 0
      ? contentLengthHeader
      : bytesWritten;

    const routeLabel = normalizeRouteLabel(req);
    const entry = {
      method: req.method,
      route: routeLabel,
      url: req.originalUrl || req.url,
      status: res.statusCode,
      durationMs: Math.round(durationMs * 100) / 100,
      responseSizeBytes,
      timestamp: new Date().toISOString()
    };

    recentRequests.push(entry);
    if (recentRequests.length > MAX_RECORDS) {
      recentRequests.shift();
    }

    const sizeKb = (responseSizeBytes / 1024).toFixed(1);
    if (durationMs > 500) {
      console.warn(
        `[SLOW REQUEST] ${req.method} ${routeLabel} -> ${res.statusCode} | ${entry.durationMs.toFixed(1)} ms | ${sizeKb} KB`
      );
    } else if (process.env.PERF_LOG_ALL === 'true') {
      console.log(
        `[REQ] ${req.method} ${routeLabel} -> ${res.statusCode} | ${entry.durationMs.toFixed(1)} ms | ${sizeKb} KB`
      );
    }
  });

  next();
}

function getRecentRequestTimings() {
  return [...recentRequests];
}

function clearRecentRequestTimings() {
  recentRequests.length = 0;
}

module.exports = {
  requestTimingMiddleware,
  getRecentRequestTimings,
  clearRecentRequestTimings
};
