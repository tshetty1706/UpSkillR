/**
 * Shared authentication cookie, client URL, CORS allowlist, and role-redirect helpers.
 * Ensures cross-site cookies work in production (Vercel <-> Render) while keeping
 * local HTTP development seamless.
 */

const DEFAULT_DEV_CLIENT_URL = 'http://localhost:5173';

/**
 * Resolve normalized client origin without trailing slash.
 * Falls back to http://localhost:5173 only outside production.
 */
const getClientUrl = () => {
  const raw =
    process.env.CLIENT_URL ||
    process.env.FRONTEND_URL ||
    process.env.CLIENT_ORIGIN ||
    '';
  const cleaned = String(raw).trim().replace(/\/+$/, '');
  if (cleaned) return cleaned;
  return process.env.NODE_ENV === 'production' ? '' : DEFAULT_DEV_CLIENT_URL;
};

/**
 * Build a redirect or link URL relative to getClientUrl() without double slashes.
 */
const buildClientUrl = (targetPath = '/') => {
  const base = getClientUrl();
  const normalizedPath = targetPath
    ? (String(targetPath).startsWith('/') ? String(targetPath) : `/${String(targetPath)}`)
    : '/';
  if (!base) return normalizedPath;
  return `${base}${normalizedPath}`;
};

/**
 * Shared cookie options for setting AND clearing auth cookies.
 * Note: clearCookie() requires matching secure, sameSite, and path attributes.
 */
const getAuthCookieOptions = () => {
  const isProduction = process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'none' : 'lax',
    path: '/'
  };
};

/**
 * Clear all auth cookies using matching cookie attributes.
 */
const clearAuthCookies = (res) => {
  const cookieOpts = getAuthCookieOptions();
  res.clearCookie('token', cookieOpts);
  res.clearCookie('upskillr_token', cookieOpts);
};

/**
 * Build normalized CORS origin allowlist from env vars.
 */
const getAllowedCorsOrigins = () => {
  const origins = new Set();

  const clientUrl = getClientUrl();
  if (clientUrl) {
    origins.add(clientUrl);
  }

  const rawList = process.env.CORS_ORIGINS || process.env.CORS_ORIGIN || '';
  String(rawList)
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter(Boolean)
    .forEach((origin) => origins.add(origin));

  if (process.env.NODE_ENV !== 'production') {
    origins.add('http://localhost:5173');
    origins.add('http://127.0.0.1:5173');
  }

  return Array.from(origins);
};

/**
 * Single source of truth mapping authenticated user role/status -> frontend dashboard path.
 */
const getPostLoginRedirectPath = (user) => {
  if (!user) return '/login';
  if (user.role === 'admin') return '/admin';
  if (user.role === 'instructor') {
    if (user.accountStatus === 'paused') return '/instructor/paused';
    if (user.applicationStatus === 'approved') return '/instructor/dashboard';
    return '/instructor/application';
  }
  return '/learner/dashboard';
};

module.exports = {
  getClientUrl,
  buildClientUrl,
  getAuthCookieOptions,
  clearAuthCookies,
  getAllowedCorsOrigins,
  getPostLoginRedirectPath
};
