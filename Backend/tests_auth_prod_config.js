const assert = require('assert');
const {
  getClientUrl,
  buildClientUrl,
  getAuthCookieOptions,
  clearAuthCookies,
  getAllowedCorsOrigins,
  getPostLoginRedirectPath
} = require('./utils/authCookie');

function runAuthConfigTests() {
  const savedEnv = {
    NODE_ENV: process.env.NODE_ENV,
    CLIENT_URL: process.env.CLIENT_URL,
    FRONTEND_URL: process.env.FRONTEND_URL,
    CLIENT_ORIGIN: process.env.CLIENT_ORIGIN,
    CORS_ORIGINS: process.env.CORS_ORIGINS,
    CORS_ORIGIN: process.env.CORS_ORIGIN
  };

  let passed = 0;
  let total = 0;
  const check = (name, fn) => {
    total++;
    try {
      fn();
      console.log(`[PASS] ${name}`);
      passed++;
    } catch (err) {
      console.error(`[FAIL] ${name}: ${err.message}`);
    }
  };

  try {
    // 1. Cookie options in production vs development
    check('getAuthCookieOptions returns secure + sameSite=none in production', () => {
      process.env.NODE_ENV = 'production';
      const opts = getAuthCookieOptions();
      assert.strictEqual(opts.httpOnly, true);
      assert.strictEqual(opts.secure, true);
      assert.strictEqual(opts.sameSite, 'none');
      assert.strictEqual(opts.path, '/');
    });

    check('getAuthCookieOptions returns secure=false + sameSite=lax in development', () => {
      process.env.NODE_ENV = 'development';
      const opts = getAuthCookieOptions();
      assert.strictEqual(opts.httpOnly, true);
      assert.strictEqual(opts.secure, false);
      assert.strictEqual(opts.sameSite, 'lax');
      assert.strictEqual(opts.path, '/');
    });

    // 2. getClientUrl & buildClientUrl strip trailing slashes and whitespace
    check('getClientUrl strips trailing slashes and whitespace', () => {
      process.env.NODE_ENV = 'production';
      process.env.CLIENT_URL = '  https://upskillr-learn-build-level-up.vercel.app///  ';
      delete process.env.FRONTEND_URL;
      delete process.env.CLIENT_ORIGIN;
      assert.strictEqual(getClientUrl(), 'https://upskillr-learn-build-level-up.vercel.app');
    });

    check('getClientUrl falls back to localhost:5173 only outside production', () => {
      delete process.env.CLIENT_URL;
      delete process.env.FRONTEND_URL;
      delete process.env.CLIENT_ORIGIN;
      process.env.NODE_ENV = 'development';
      assert.strictEqual(getClientUrl(), 'http://localhost:5173');
      process.env.NODE_ENV = 'production';
      assert.strictEqual(getClientUrl(), '');
    });

    // 3. Callback redirect URL has no double slash and uses role-based route
    check('buildClientUrl produces single-slash role-based URLs', () => {
      process.env.NODE_ENV = 'production';
      process.env.CLIENT_URL = 'https://upskillr-learn-build-level-up.vercel.app/';
      const learnerRedirect = buildClientUrl(getPostLoginRedirectPath({ role: 'learner' }));
      assert.strictEqual(learnerRedirect, 'https://upskillr-learn-build-level-up.vercel.app/learner/dashboard');
      assert.strictEqual(learnerRedirect.replace(/^https?:\/\//, '').includes('//'), false);

      assert.strictEqual(
        buildClientUrl(getPostLoginRedirectPath({ role: 'instructor', applicationStatus: 'approved', accountStatus: 'active' })),
        'https://upskillr-learn-build-level-up.vercel.app/instructor/dashboard'
      );
      assert.strictEqual(
        buildClientUrl(getPostLoginRedirectPath({ role: 'instructor', applicationStatus: 'draft', accountStatus: 'active' })),
        'https://upskillr-learn-build-level-up.vercel.app/instructor/application'
      );
      assert.strictEqual(
        buildClientUrl(getPostLoginRedirectPath({ role: 'instructor', applicationStatus: 'approved', accountStatus: 'paused' })),
        'https://upskillr-learn-build-level-up.vercel.app/instructor/paused'
      );
      assert.strictEqual(
        buildClientUrl(getPostLoginRedirectPath({ role: 'admin' })),
        'https://upskillr-learn-build-level-up.vercel.app/admin'
      );
    });

    // 4. Logout clears cookies with matching attributes
    check('clearAuthCookies clears token and upskillr_token with matching production options', () => {
      process.env.NODE_ENV = 'production';
      const cleared = [];
      const mockRes = {
        clearCookie(name, options) {
          cleared.push({ name, options });
        }
      };
      clearAuthCookies(mockRes);
      assert.strictEqual(cleared.length, 2);
      cleared.forEach((entry) => {
        assert.strictEqual(entry.options.httpOnly, true);
        assert.strictEqual(entry.options.secure, true);
        assert.strictEqual(entry.options.sameSite, 'none');
        assert.strictEqual(entry.options.path, '/');
      });
    });

    // 5. CORS origin list handles comma-separated env without trailing slashes
    check('getAllowedCorsOrigins normalizes comma-separated origins', () => {
      process.env.NODE_ENV = 'production';
      process.env.CLIENT_URL = 'https://upskillr-learn-build-level-up.vercel.app/';
      process.env.CORS_ORIGINS = ' https://upskillr-learn-build-level-up.vercel.app/ , http://localhost:5173/ ';
      const origins = getAllowedCorsOrigins();
      assert.deepStrictEqual(origins, [
        'https://upskillr-learn-build-level-up.vercel.app',
        'http://localhost:5173'
      ]);
    });

    console.log(`\nAuth Config Tests: ${passed}/${total} passed.`);
    process.exit(passed === total ? 0 : 1);
  } finally {
    Object.entries(savedEnv).forEach(([k, v]) => {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    });
  }
}

runAuthConfigTests();
