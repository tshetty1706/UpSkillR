# UpSkillR — Complete Technical Implementation Review & Viva Preparation Guide

> **Purpose:** Complete, codebase-verified technical walkthrough and viva preparation guide for **UpSkillR**. Every file path, route, controller, schema field, library, and code snippet in this document was verified directly against the UpSkillR repository (`Backend/` and `Frontend/src/`). No secret values are exposed anywhere.

---

## Table of Contents

1. [Repository Implementation Inventory](#repository-implementation-inventory)
2. [Topic 1: OAuth Authentication — Google and GitHub](#topic-1-oauth-authentication--google-and-github)
3. [Topic 2: JWT Authentication & Session Security](#topic-2-jwt-authentication--session-security)
4. [Topic 3: Cloudinary — Image and File Storage](#topic-3-cloudinary--image-and-file-storage)
5. [Topic 4: Document Generation & Download](#topic-4-document-generation--download)
6. [Topic 5: Email Functionality — Complete Audit](#topic-5-email-functionality--complete-audit)
7. [Topic 6: Email Verification Code / OTP](#topic-6-email-verification-code--otp)
8. [Topic 7: Video Streaming & Media Delivery](#topic-7-video-streaming--media-delivery)
9. [Topic 8: Non-Functional Requirements (NFR)](#topic-8-non-functional-requirements-nfr)
10. [Part 4: Final Study Material & Architecture Pack](#part-4-final-study-material--architecture-pack)

---

## Repository Implementation Inventory

### Project Structure & Core Dependencies
- **Backend** ([Backend/package.json](file:///c:/UpSkillR/Backend/package.json)): Express `^5.2.1`, Mongoose `^9.9.1`, `axios` `^1.19.0`, `jsonwebtoken` `^9.0.2`, `bcryptjs` `^2.4.3`, `nodemailer` `^9.0.5`, `multer` `^2.2.0`, `sharp` `^0.35.5`, `qrcode` `^1.5.4`, `cors` `^2.8.6`, `dotenv` `^16.6.1`, `libphonenumber-js` `^1.13.12`.
  - *Notable absences verified in `Backend/package.json`*: Passport, official `cloudinary` SDK, `helmet`, `express-rate-limit`, `cookie-parser`, `compression`, and `socket.io` are **not** installed.
- **Frontend** ([Frontend/package.json](file:///c:/UpSkillR/Frontend/package.json)): React `^19.2.8`, React DOM `^19.2.8`, `hls.js` `^1.7.4`, `lucide-react` `^1.31.0`, `libphonenumber-js` `^1.13.12`, Vite `^8.2.0`.
- **Environment Variable Names** *(names only — never expose values)*:
  - **Backend**: `MONGO_URL`, `MONGO_URI`, `PORT`, `NODE_ENV`, `JWT_SECRET`, `RESET_TOKEN_SECRET`, `SIGNUP_OTP_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `GOOGLE_CALLBACK_URL`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_CALLBACK_URL`, `EMAIL_USER`, `EMAIL_PASS`, `CLOUDINARY_URL`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `MUX_TOKEN_ID`, `MUX_TOKEN_SECRET`, `FRONTEND_URL`, `CLIENT_URL`, `BACKEND_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_USERNAME`.
  - **Frontend**: `VITE_API_URL`.

### Implementation Status Summary

| # | Topic | Primary Files | Status | Key Reality / Gaps |
|---|---|---|---|---|
| 1 | **OAuth (Google & GitHub)** | `authRoutes.js`, `authController.js`, `login.jsx`, `signup.jsx`, `App.jsx` | **Implemented** | Hand-rolled OAuth 2.0 Authorization Code flow (`axios` + HMAC `state`), no Passport. Strict no-cross-provider auto-linking. Gaps: `verifyOAuthState` has legacy JSON fallback; `signup.jsx` hardcodes `localhost:5000`; OAuth cookies set `secure: false`. |
| 2 | **JWT Authentication** | `authController.js`, `authMiddleware.js`, `ownershipMiddleware.js`, `authSession.js`, `App.jsx` | **Implemented** | 7-day JWT via `sessionStorage` (`Authorization: Bearer`) + `HttpOnly` cookie (`token`). `protect()` verifies MongoDB existence & `passwordChangedAt` on every request; `no-store` + `pageshow` bfcache check. Gaps: no JWT blocklist/refresh token; hardcoded secret fallback. |
| 3 | **Cloudinary Storage** | `mediaController.js`, `courseController.js`, `courseContentController.js`, `certificateService.js`, `accountDeletionService.js` | **Implemented (minor gaps)** | Direct SHA-1 signed REST calls (`axios` + `crypto`) with `multer.memoryStorage()`. Some upload paths (resume/note/non-video item update) don't `destroy` replaced assets; image uploads in note/quiz editors hit a PDF-only Multer filter. |
| 4 | **Document Download** | `certificateService.js`, `certificatePdf.js`, `certificateController.js`, `documentProxyHelper.js`, `certificateDownload.js` | **Implemented (gaps in proxy/lessons)** | Certificates render PNG via `sharp` + `qrcode`, convert losslessly to `%PDF-1.4`, and stream via ownership-checked `/api/certificates/:id/download` to Blob download. Gaps: `/preview-proxy` lacks `protect` auth; lesson PDFs don't proxy Cloudinary URLs. |
| 5 | **Email Functionality** | `emailService.js`, `authController.js`, `accountDeletionService.js`, `adminInstructorController.js`, `inactivityService.js` | **Implemented** | `nodemailer` + Gmail SMTP (`smtp.gmail.com:465`, SSL, `family: 4`). 11 email use cases across OTPs, OAuth advisory, instructor lifecycle, and 6h inactivity monitor. Course notifications are DB-only. |
| 6 | **OTP Verification** | `statelessSignupOtp.js`, `authController.js`, `accountDeletionService.js`, `learnerController.js`, `ForgotPassword.jsx`, `signup.jsx` | **Implemented** | 4 OTP flows (`crypto.randomInt` + HMAC-SHA256): stateless signup (30s), reset password (10m), learner deletion (5m), dormant login (30s). |
| 7 | **Video Streaming** | `mediaController.js`, `courseContentController.js`, `courseController.js`, `VideoLesson.jsx`, `DedicatedVideoUpload.jsx` | **Implemented (public playback URLs)** | **Dual-tier**: Mux Direct Upload → Adaptive Bitrate HLS (`.m3u8`) via `hls.js` (+ `capped-1080p.mp4` fallback), or Cloudinary → local disk fallback. Range `206` served by Mux/Cloudinary CDN or `express.static`. Workspace API enforces enrollment & 80% anti-skip watch rule; playback URLs are public & `mux-webhook` is unsigned. |
| 8 | **NFRs** | `server.js`, `authMiddleware.js`, `Backend/model/*.js`, `Backend/utils/*.js`, `index.css`, `AGENTS.md` | **Substantially Addressed (notable gaps)** | Strong MongoDB indexing (42 indexes), `bcryptjs`, RBAC/IDOR checks, `DeletionJob` retry, responsive CSS (`185` `@media`, `38` `clamp()`), `:focus-visible`. Gaps: permissive CORS (`callback(null, true)`), no `helmet`/global rate-limiter, no Node crash handlers/React `ErrorBoundary`, Markdown `href` XSS gap. |

---

## Topic 1: OAuth Authentication — Google and GitHub

### A. Concept Name
**OAuth 2.0 Authorization Code Flow (with Signed Anti-CSRF `state`) & Social Login (Federated Identity)**

### B. Concept Description
OAuth 2.0 (RFC 6749) is an authorization framework that lets an application like UpSkillR verify a user's identity and request limited profile data from trusted providers (Google, GitHub) **without ever seeing or storing the user's Google or GitHub password**.

- **Authentication vs. Authorization**:
  - **Authentication ("Who are you?")**: Verifying user identity (e.g., proving the user owns `aarti@gmail.com`). Google adds OpenID Connect (`scope: 'openid email profile'`) on top of OAuth 2.0 for identity verification.
  - **Authorization ("What can this app access / do?")**: Granting UpSkillR permission to read specific scopes (`email`, `profile`, `user:email`), and internally deciding UpSkillR permissions (`learner`, `instructor`, `admin`).
- **Social Login**: Reusing an existing Google or GitHub identity to register or sign into UpSkillR, binding that external provider ID (`googleId` / `githubId`) to an internal UpSkillR account.
- **Role of Client ID & Client Secret**:
  - `Client ID` (`GOOGLE_CLIENT_ID`, `GITHUB_CLIENT_ID`): Public identifier included in browser redirect URLs so the provider knows which app is requesting login.
  - `Client Secret` (`GOOGLE_CLIENT_SECRET`, `GITHUB_CLIENT_SECRET`): Confidential key stored **only on the backend** (`.env`). Proves UpSkillR's identity when exchanging the temporary `code` for an `access_token` server-to-server.
- **Redirect URIs / Callback URLs**: Exact pre-registered backend URLs (`GOOGLE_REDIRECT_URI` / `GOOGLE_CALLBACK_URL`, `GITHUB_CALLBACK_URL`) where Google/GitHub return the browser with `?code=...&state=...`.

### C. Our Implementation in UpSkillR
UpSkillR **does not use Passport.js**. It implements the OAuth 2.0 Authorization Code flow directly using Express redirects, `axios`, and Node's built-in `crypto`:
- **Frontend**: [login.jsx](file:///c:/UpSkillR/Frontend/src/components/authentication/login.jsx#L506-L518) (`handleGoogleOAuth`, `handleGithubOAuth`), [signup.jsx](file:///c:/UpSkillR/Frontend/src/components/authentication/signup.jsx#L401-L409), [App.jsx](file:///c:/UpSkillR/Frontend/src/App.jsx#L131-L195) (`checkAuthStatus`).
- **Backend Routes**: [authRoutes.js](file:///c:/UpSkillR/Backend/routes/authRoutes.js#L36-L42): `GET /api/auth/google`, `GET /api/auth/google/callback`, `GET /api/auth/github`, `GET /api/auth/github/callback`.
- **Backend Controller**: [authController.js](file:///c:/UpSkillR/Backend/controller/authController.js#L26-L36,L1372-L1894) (`generateOAuthState`, `verifyOAuthState`, `googleOAuthRedirect`, `googleOAuthCallback`, `githubOAuthRedirect`, `githubOAuthCallback`, `findUserByOAuth`, `findUserByEmail`, `getCurrentUser`).
- **Models & Helpers**: [Learner.js](file:///c:/UpSkillR/Backend/model/Learner.js#L27-L54), [InstructorApplication.js](file:///c:/UpSkillR/Backend/model/InstructorApplication.js#L84-L120), [usernameGenerator.js](file:///c:/UpSkillR/Backend/utils/usernameGenerator.js) (`createLearnerWithUniqueUsername`), [pointsService.js](file:///c:/UpSkillR/Backend/services/pointsService.js) (`awardDailyLoginPoint`).
- **Account Linking Policy**: UpSkillR **never auto-links** across providers (`local` ↔ `google` ↔ `github`). It matches by `googleId`/`githubId` first, then `{ email, authProvider: 'google'|'github' }`. On `action=login`, a matching email under a different `authProvider` redirects with `?error=provider_not_linked`.

### D. Complete Execution Flow (Google vs. GitHub)

#### Google OAuth Flow
1. User clicks **Continue with Google** in `login.jsx` (`action=login`) or `signup.jsx` (`action=signup&role=learner|instructor`) → browser navigates via `window.location.href` to `/api/auth/google?...`.
2. `googleOAuthRedirect` builds an HMAC-SHA256 signed `state` (`{ role, action, nonce, timestamp }`), restricts `role` to `'learner' | 'instructor'`, and redirects (`302`) to `https://accounts.google.com/o/oauth2/v2/auth` with `scope: 'openid email profile'`, `access_type: 'offline'`, `prompt: 'consent'`.
3. User authenticates on Google → Google redirects browser to `/api/auth/google/callback?code=...&state=...`.
4. `googleOAuthCallback` checks `error`, `!code`, `processedOAuthCodes` (2-min replay cache), and `inflightOAuthExchanges` (dedup concurrent requests), then verifies `state` via `verifyOAuthState` (HMAC + 15-min TTL).
5. Backend `POST`s `code` + `client_id` + `client_secret` + `redirect_uri` + `grant_type=authorization_code` to `https://oauth2.googleapis.com/token` to receive `access_token`.
6. Backend calls `GET https://www.googleapis.com/oauth2/v2/userinfo` with `Bearer ${access_token}` to extract `id || sub`, `email`, `name`, `picture` (throws if no email).
7. Branches on `action === 'login'` vs `'signup'`, validates deletion status (`pending_deletion`), creates `Learner` (via `createLearnerWithUniqueUsername`) or draft `InstructorApplication`, awards daily login streak point (for learners), signs a 7-day JWT, sets `HttpOnly` `token` cookie (`sameSite: 'lax'`, `secure: false`), caches redirect URL for 120s, and redirects to `${FRONTEND_URL}/dashboard`.
8. Frontend `/dashboard` runs `GET /api/auth/me` (`credentials: 'include'`), saves `upskillr_user` and `upskillr_token` into `sessionStorage`, and routes to the role's dashboard.

#### GitHub OAuth Flow (Distinct Differences)
1. `githubOAuthRedirect` redirects to `https://github.com/login/oauth/authorize` with `scope=user:email` (URL-encoded `redirect_uri` & signed `state`).
2. `githubOAuthCallback` exchanges `code` at `POST https://github.com/login/oauth/access_token` with `Accept: application/json`.
3. Calls `GET https://api.github.com/user` (`Authorization: token ${access_token}`). If `profileResponse.data.email` is null/private, performs a **second API request** to `GET https://api.github.com/user/emails`, chooses `primary && verified` (or `[0]`), or falls back to `${login}@github.user`.
4. **Differences from Google**: No `processedOAuthCodes`/`inflightOAuthExchanges` dedup; does not inspect `req.query.error`; does not `.trim()` GitHub env vars.

### E. Actual Source Code

**Snippet 1 — Signed Anti-CSRF `state` (`Backend/controller/authController.js`, lines 1377–1411):**
```js
const generateOAuthState = (data) => {
  const secret = JWT_SECRET;
  const payload = Buffer.from(
    JSON.stringify({
      ...data,
      nonce: crypto.randomBytes(16).toString('hex'),
      timestamp: Date.now()
    })
  ).toString('base64url');
  const signature = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${signature}`;
};

const verifyOAuthState = (stateStr) => {
  if (!stateStr || typeof stateStr !== 'string') return null;
  const parts = stateStr.split('.');
  if (parts.length === 2) {
    const [payload, signature] = parts;
    const secret = JWT_SECRET;
    const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    try {
      const bufA = Buffer.from(signature);
      const bufB = Buffer.from(expectedSig);
      if (bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB)) {
        const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
        if (Date.now() - decoded.timestamp > 15 * 60 * 1000) {
          return null;
        }
        return decoded;
      }
    } catch (e) {
      return null;
    }
  }
```
- **Why it exists**: Signs `role`, `action`, `nonce`, and `timestamp` with HMAC-SHA256 (`timingSafeEqual` + 15-min TTL) so attackers cannot tamper with `role` or force Login CSRF.
- **If removed**: Anyone could pass arbitrary `state` on `/callback` to switch login/signup intent or roles. *(Note: lines 1413–1422 retain an unverified JSON-parse fallback that weakens this check.)*

**Snippet 2 — Google Token Exchange & Strict Login Matching (`Backend/controller/authController.js`, lines 1512–1589):**
```js
    const googleParams = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID.trim(),
      client_secret: process.env.GOOGLE_CLIENT_SECRET.trim(),
      code: cleanCode,
      grant_type: 'authorization_code',
      redirect_uri: GOOGLE_REDIRECT_URI
    });
    tokenResponse = await axios.post('https://oauth2.googleapis.com/token', googleParams.toString(), {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
    });
    const { access_token } = tokenResponse.data;
    const profileResponse = await axios.get('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${access_token}` }
    });
    // ...
    let user = null;
    if (googleId) {
      user = await findUserByOAuth({ googleId: String(googleId) });
    }
    if (!user) {
      const candidate = await findUserByOAuth({ email: normalizedEmail, authProvider: 'google' });
      if (candidate) {
        user = candidate;
        if (googleId && !user.googleId) {
          user.googleId = String(googleId);
          await user.save();
        }
      }
    }
    if (action === 'login') {
      if (!user) {
        res.clearCookie('token', { path: '/' });
        res.clearCookie('upskillr_token', { path: '/' });
        const existingLocal = await findUserByEmail(normalizedEmail);
        const redirectUrl = existingLocal
          ? `${FRONTEND_URL}/login?error=provider_not_linked&provider=google`
          : `${FRONTEND_URL}/login?error=no_account&provider=google`;
        // ...
        return res.redirect(redirectUrl);
      }
```
- **Why it exists**: Uses `GOOGLE_CLIENT_SECRET` privately on the server to trade `code` for `access_token`, verifies profile ownership, and strictly isolates `local` accounts from `google` accounts so an unlinked account never auto-logs in or silently creates a new account during Login.

**Snippet 3 — GitHub Secondary Email Fetch (`Backend/controller/authController.js`, lines 1766–1781):**
```js
    let email = profileResponse.data.email;
    if (!email) {
      const emailResponse = await axios.get('https://api.github.com/user/emails', {
        headers: { Authorization: `token ${access_token}` }
      });
      const primaryEmailObj = emailResponse.data.find((e) => e.primary && e.verified) || emailResponse.data[0];
      if (primaryEmailObj) {
        email = primaryEmailObj.email;
      }
    }
    if (!email) {
      email = `${login}@github.user`;
    }
```
- **Why it exists**: GitHub returns `email: null` on `/user` when a user keeps their email private; `/user/emails` retrieves the primary verified address.

**Snippet 4 — Frontend Initiation & `/dashboard` Cookie Hydration (`signup.jsx` L401–409 & `App.jsx` L168–180):**
```jsx
// signup.jsx
const handleGoogleOAuth = () => {
  dismissAlert();
  window.location.href = `${API_BASE_URL}/google?action=signup&role=${role}`;
};

// App.jsx
const res = await fetch(`${API_BASE}/auth/me`, {
  headers,
  credentials: 'include',
  cache: 'no-store'
});
const data = await res.json();
if (res.ok && data.success && data.user) {
  setCurrentUser(data.user);
  sessionStorage.setItem('upskillr_user', JSON.stringify(data.user));
  if (data.token) sessionStorage.setItem('upskillr_token', data.token);
}
```
- **Why it exists**: Browser top-level redirect avoids CORS blocks on external OAuth domains; calling `/api/auth/me` with `credentials: 'include'` reads the `HttpOnly` cookie set by the OAuth callback without putting the JWT into the URL bar.

### F. Technical Terms Used
- **OAuth 2.0**: Delegated authorization protocol letting apps verify identity via third parties without handling user passwords.
- **Authorization Code**: Short-lived single-use code returned in callback query params and exchanged server-side with `client_secret`.
- **HMAC-SHA256 `state`**: Keyed cryptographic signature over `{ role, action, nonce, timestamp }` preventing CSRF and parameter tampering.
- **`timingSafeEqual`**: Constant-time comparison preventing timing side-channel signature guessing.
- **`HttpOnly` Cookie**: Cookie inaccessible to client JS (`document.cookie`), bridging OAuth backend redirect to `/api/auth/me`.

### G. Example Scenario
Aarti selects **Learner** on `/signup` and clicks **Continue with Google**. React navigates to `/api/auth/google?action=signup&role=learner`. Express generates an HMAC-signed `state` and redirects her to Google. After consent, Google calls `/api/auth/google/callback?code=...&state=...`. Express verifies `state`, exchanges `code` + `GOOGLE_CLIENT_SECRET` for `access_token`, fetches her email/name/photo, sees no existing account via `findUserByEmail`, creates a `Learner` via `createLearnerWithUniqueUsername` (`username: 'aartisingh'`), awards `+1` daily point, sets an `HttpOnly` `token` cookie, and redirects to `/dashboard`, where `App.jsx` hydrates `sessionStorage` via `/api/auth/me`.

### H. Professor's Viva Questions
1. **Why not use `fetch()` to call `/api/auth/google` from React?**
   Because Express responds with a `302` redirect to `accounts.google.com`. XHR/`fetch` follows redirects internally and gets blocked by CORS; full browser navigation via `window.location.href` is required.
2. **Why exchange `code` on the backend instead of reading user data in React?**
   Exchanging `code` requires `GOOGLE_CLIENT_SECRET`/`GITHUB_CLIENT_SECRET`, which cannot be exposed in browser bundles without compromising app security.
3. **Why does your project block auto-linking if a local user uses Google login with the same email?**
   Prevents account takeover if a provider email wasn't identically verified or owned by the local user; `action=login` intentionally redirects with `provider_not_linked`.
4. **Why does GitHub call `/user/emails` while Google calls `/oauth2/v2/userinfo` once?**
   GitHub allows hiding public email on `/user` (`email: null`), so `scope=user:email` enables fetching the primary verified address from `/user/emails`.
5. **Why does Google OAuth cache `processedOAuthCodes` and `inflightOAuthExchanges`?**
   Google authorization codes are single-use; duplicate browser requests or refreshes on `/callback` would fail with `invalid_grant` without caching the redirect destination for 2 minutes.

### I. Limitations & Possible Improvements
- **Unsigned `state` fallback** (`authController.js:1413–1422`): Legacy `JSON.parse` fallback should be removed so only valid HMAC-signed states are accepted.
- **Hardcoded URL in `signup.jsx:22`**: Hardcodes `'http://localhost:5000/api/auth'` instead of importing `API_BASE` from `config/api.js` (unlike `login.jsx`).
- **`secure: false` in OAuth callbacks** (`authController.js:1675, 1884`): Should use `process.env.NODE_ENV === 'production'`.
- **GitHub gaps**: Lacks replay code dedup (`processedOAuthCodes`), env `.trim()`, and `req.query.error` handling; synthetic `${login}@github.user` is non-routable.
- **No PKCE (`code_challenge`)** and **unused Microsoft OAuth stub** (`login.jsx:516–518`).

---

## Topic 2: JWT Authentication & Session Security

### A. Concept Name
**Stateless Signed Access Tokens — JSON Web Token (JWT, RFC 7519) with Database-Validated Middleware & Cache-Safe Session Lifecycle**

### B. Concept Description
HTTP is stateless: once a login HTTP request finishes, the server forgets who you are on the next request.
- **Session-Based vs. JWT Authentication**:
  - *Session-based auth* stores session state on the server (memory/Redis/DB) and sends only an opaque `sessionId` cookie. Every server node must share that session store.
  - *JWT auth* encodes user claims inside a cryptographically signed token held by the client and sent with requests. Any server sharing `JWT_SECRET` can verify authenticity mathematically.
- **Three Parts of a JWT (`Header.Payload.Signature`)**:
  1. **Header** (`Base64URL`): Algorithm and token type, e.g. `{"alg":"HS256","typ":"JWT"}`.
  2. **Payload** (`Base64URL`): Claims such as `id`, `email`, `role`, `iat` (issued-at), `exp` (expiry). **Important**: Base64URL is *encoded, not encrypted* — anyone holding the token can decode the payload, so passwords/secrets must never go inside it!
  3. **Signature**: `HMACSHA256(base64UrlEncode(header) + "." + base64UrlEncode(payload), JWT_SECRET)`. Guarantees nobody altered the payload.

### C. Our Implementation in UpSkillR
- **Library**: `jsonwebtoken` (`^9.0.2`).
- **Signing & Secret**: `generateToken(user, explicitAppStatus)` in [authController.js](file:///c:/UpSkillR/Backend/controller/authController.js#L50,L323-L339) signs `{ id, email, role, fullName, isVerified, applicationStatus }` with `JWT_SECRET` (`process.env.JWT_SECRET || 'upskillr_jwt_secret_key_2026_super_secure'`) and `{ expiresIn: '7d' }`.
- **Verification & DB Guards**: `protect` + RBAC (`requireRole`, `requireInstructor`, `requireLearner`, `requireAdmin`, `requireSubmittedInstructor`) in [authMiddleware.js](file:///c:/UpSkillR/Backend/middleware/authMiddleware.js#L1-L275), plus resource/course IDOR guards in [ownershipMiddleware.js](file:///c:/UpSkillR/Backend/middleware/ownershipMiddleware.js).
- **Frontend Storage & Transport**:
  - Canonical store: **`sessionStorage`** (`'upskillr_token'`, `'upskillr_user'`) **AND** backend-issued **`HttpOnly` cookie** (`'token'`, `httpOnly: true, sameSite: 'lax', path: '/'`).
  - `App.jsx` and `clearAuthSession()` ([authSession.js](file:///c:/UpSkillR/Frontend/src/utils/authSession.js)) actively delete any legacy `localStorage` auth keys (`upskillr_token`, `upskillr_user`) so closing the tab/browser doesn't leave stale tokens, and `sessionStorage` + cookies work together. *(Note: a few older components still retain `localStorage.getItem(...)` read fallbacks after `sessionStorage`.)*
- **Account-Deletion & Back-Button Security**: Every `protect` route sends `Cache-Control: no-store, no-cache, must-revalidate, private` (`applyNoStoreHeaders`), `server.js` sets `app.set('etag', false)`, `App.jsx` wraps `window.fetch` for global `401` interception, and `pageshow` (`event.persisted` bfcache restore) / `popstate` re-verify sessions against `/api/auth/me`.

### D. Complete Execution Flow
1. **Login / OTP Verify / OAuth**: Backend verifies password/OTP/OAuth, awards learner daily streak point, calls `generateToken(user, applicationStatus)`, sets `res.cookie('token', token, { httpOnly: true, ... })`, and returns `{ token, user }` (or redirects to `/dashboard` for OAuth).
2. **Frontend Storage**: `login.jsx` / `signup.jsx` / `App.jsx` saves `upskillr_token` and `upskillr_user` in `sessionStorage` and clears `localStorage` auth keys.
3. **Protected API Request**: Frontend attaches `Authorization: Bearer ${token}` (from `sessionStorage`) and/or `credentials: 'include'` (browser automatically attaches `token` cookie).
4. **Backend Middleware (`protect`)**:
   - Sets `no-store` headers.
   - Extracts token from `Authorization: Bearer` header first, else `req.cookies`, else regex parsing `req.headers.cookie` (since `cookie-parser` is not mounted).
   - Verifies signature & expiry via `jwt.verify(token, JWT_SECRET)`.
   - Handles special env-backed `admin` role or queries MongoDB (`Learner`, `InstructorApplication`, `Instructor`) to confirm account **still exists**, `deletionStatus !== 'pending_deletion'`, and `decoded.iat >= passwordChangedAt`.
   - Populates `req.user` (`id`, `_id`, `email`, `role`, `fullName`, `isVerified`, `applicationStatus`, `accountStatus`, `iat`) and `req.token`.
5. **Authorization Middleware**: e.g. `requireLearner`, `requireSubmittedInstructor` (blocks `'paused'` or unapproved instructors), `requireAdmin`, `verifyCourseOwnership`.
6. **Logout / Invalid Session**: Frontend calls `POST /api/auth/logout` (`res.clearCookie('token')` + `res.clearCookie('upskillr_token')`), calls `clearAuthSession()` (clears `upskillr_*` from `sessionStorage`/`localStorage` and fires `upskillr_auth_invalidated`), and redirects to `/login`.

### E. Actual Source Code

**Snippet 1 — Token Generation (`Backend/controller/authController.js`, lines 323–339):**
```js
const generateToken = (user, explicitAppStatus) => {
  const applicationStatus = explicitAppStatus !== undefined
    ? explicitAppStatus
    : (user.applicationStatus || (user.role === 'instructor' ? 'not_started' : undefined));
  return jwt.sign(
    {
      id: user._id,
      email: user.email,
      role: user.role,
      fullName: user.fullName,
      isVerified: user.isVerified,
      applicationStatus
    },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
};
```
- **Why it exists**: Bundles non-sensitive identity/role metadata signed with `JWT_SECRET` for 7 days.
- **If changed**: Lowering `expiresIn` tightens security at the cost of earlier `401` logouts; adding secrets/passwords here would expose them since payloads are Base64URL-decodable.

**Snippet 2 — Token Extraction, Signature Verification & MongoDB Live Check (`Backend/middleware/authMiddleware.js`, lines 34–143):**
```js
const protect = async (req, res, next) => {
  applyNoStoreHeaders(res);

  let token;
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    token = req.headers.authorization.split(' ')[1];
  } else if (req.cookies && req.cookies.token) {
    token = req.cookies.token;
  } else if (req.cookies && req.cookies.upskillr_token) {
    token = req.cookies.upskillr_token;
  } else if (req.headers.cookie) {
    const match = req.headers.cookie.match(/(?:^|;\s*)(?:token|upskillr_token)=([^;]+)/);
    if (match) {
      token = decodeURIComponent(match[1]);
    }
  }
  if (!token || token === 'null' || token === 'undefined') {
    clearAuthCookies(res);
    return res.status(401).json({ success: false, code: 'AUTH_TOKEN_MISSING', message: 'Unauthorized. Access token missing or empty.' });
  }
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    // ... admin env check ...
    let user = null;
    if (decoded.role === 'learner') {
      user = await Learner.findById(decoded.id).select('passwordChangedAt deletionStatus');
    } else if (decoded.role === 'instructor') {
      user = await InstructorApplication.findById(decoded.id).select('passwordChangedAt instructorId');
      if (!user) {
        const inst = await Instructor.findById(decoded.id).populate('applicationId', 'passwordChangedAt').select('accountStatus applicationId');
        // ...
      }
    }
    if (!user) {
      clearAuthCookies(res);
      return res.status(401).json({ success: false, code: 'ACCOUNT_NOT_FOUND', message: 'Unauthorized. Account not found or has been permanently deleted.' });
    }
    if (user.deletionStatus === 'pending_deletion' && !req.originalUrl?.includes('/delete-account/confirm')) {
      clearAuthCookies(res);
      return res.status(403).json({ success: false, code: 'ACCOUNT_PENDING_DELETION', message: 'This account is pending deletion and cannot perform operations.' });
    }
    if (user.passwordChangedAt && decoded.iat) {
      const changedTimestamp = parseInt(user.passwordChangedAt.getTime() / 1000, 10);
      if (decoded.iat < changedTimestamp) {
        clearAuthCookies(res);
        return res.status(401).json({ success: false, code: 'PASSWORD_CHANGED', message: 'Your password was recently changed. Please log in again.' });
      }
    }
```
- **Why it exists**: Pure JWTs remain cryptographically valid even after account deletion or password reset. Querying MongoDB inside `protect` closes that gap immediately: deleted users get `401 ACCOUNT_NOT_FOUND`, `pending_deletion` users get `403`, and pre-reset tokens get `401 PASSWORD_CHANGED`. Parsing `req.headers.cookie` via regex is crucial because `cookie-parser` is not mounted in `server.js`.
- **If removed**: A learner who deleted their account or reset a compromised password could keep calling protected APIs for up to 7 days using an old JWT.

**Snippet 3 — Global `401` Fetch Wrapper & Back-Button bfcache Guard (`Frontend/src/App.jsx`, lines 217–281):**
```jsx
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (input, init = {}) => {
      const response = await originalFetch(input, init);
      try {
        const urlStr = typeof input === 'string' ? input : (input?.url || '');
        const isApiCall = urlStr.startsWith(API_BASE);
        const isCredentialEndpoint = /\/auth\/(login|signup|send-otp|verify-otp|verify-login-otp|forgot-password|reset-password|me)(\?|$)/.test(urlStr);
        if (isApiCall && !isCredentialEndpoint && response.status === 401) {
          const hadSession = Boolean(currentUserRef.current || sessionStorage.getItem('upskillr_token'));
          if (hadSession) {
            suppressRedirectSaveRef.current = true;
            currentUserRef.current = null;
            clearAuthSession();
            setCurrentUser(null);
            if (isProtectedPath(window.location.pathname)) {
              window.history.replaceState({}, '', '/login');
              setCurrentPath('/login');
            }
          }
        }
      } catch (_) {}
      return response;
    };
```
- **Why it exists**: Any `401` on a protected API call (token expired, deleted account, password changed) wipes `sessionStorage`, clears React state, and redirects to `/login`. Combined with `handlePageShow` (`event.persisted`) and `Cache-Control: no-store`, pressing browser **Back** after logout or account deletion cannot leave a usable dashboard open.

### F. Technical Terms Used
- **JWT (JSON Web Token)**: Self-contained Base64URL JSON token signed to verify integrity (`Header.Payload.Signature`).
- **`iat` / `exp` Claims**: Standard Unix-timestamp JWT claims for Issued-At (`iat`) and Expiration (`exp`).
- **`sessionStorage`**: Browser per-tab storage cleared when the tab/window closes (unlike persistent `localStorage`).
- **bfcache (`pageshow` / `event.persisted`)**: Browser Back-Forward Cache storing rendered page snapshots; revalidated via `pageshow` + `no-store`.
- **`req.user`**: Normalized server-side authenticated identity attached by `protect`, trusted instead of request body IDs.

### G. Example Scenario
A learner deletes their account, gets redirected to `/login?deleted=1`, and presses the browser **Back** button. Browser `popstate`/`pageshow` runs `checkAuthStatus` (`GET /api/auth/me`). Even if an old cookie/header were sent, `protect()` finds `Learner.findById(decoded.id) === null`, clears cookies, and responds `401 ACCOUNT_NOT_FOUND`. `App.jsx` runs `clearAuthSession()` and redirects immediately back to `/login`.

### H. Professor's Viva Questions
1. **Why store tokens in BOTH an `HttpOnly` cookie and `sessionStorage`?**
   OAuth callbacks redirect the browser via HTTP, where backend can only set a cookie (`HttpOnly` keeps it hidden from URLs and scripts). `/api/auth/me` validates that cookie and returns `token` for `sessionStorage` so explicit `Authorization: Bearer` API fetches work uniformly across CORS ports (`5173` → `5000`).
2. **Wait — if JWT is stateless, how do you immediately invalidate tokens when a user deletes their account or resets their password?**
   `protect()` performs a lightweight projection query (`passwordChangedAt`, `deletionStatus`) in MongoDB on every protected request: missing doc → `401`, `pending_deletion` → `403`, `decoded.iat < passwordChangedAt` → `401`.
3. **Why shouldn't you put sensitive data like a password or phone OTP inside a JWT payload?**
   Because JWT uses `HS256` **signing**, not encryption (`JWE`). Anyone can Base64-decode the middle segment (`Payload`).
4. **How is JWT different from Express session-cookie auth?**
   Traditional Express sessions keep state in server RAM/Redis and give the client only an opaque ID; JWT carries signed user claims (`id`, `role`, `email`, `exp`) inside the token itself, though UpSkillR pairs it with a DB existence check for security.
5. **What happens when a JWT expires after 7 days?**
   `jwt.verify` throws `TokenExpiredError`, `protect` clears auth cookies and returns `401 INVALID_OR_EXPIRED_TOKEN`, and our global `window.fetch` wrapper triggers `clearAuthSession()` and navigates to `/login`.

### I. Limitations & Possible Improvements
- **No server-side JWT blocklist on logout**: Clearing client `sessionStorage` and cookies ends browser sessions, but a previously copied Bearer JWT remains accepted until 7d expiry (unless password changes or account is deleted). Short-lived access tokens (`15m`) + rotating Refresh Tokens (or a Redis blocklist) would fix this.
- **Hardcoded fallback secret** (`authMiddleware.js:5`, `authController.js:50`): Using `'upskillr_jwt_secret_key_2026_super_secure'` if `JWT_SECRET` is unset is unsafe for production; startup should fail fast if missing in production.
- **Mixed legacy `localStorage` reads** in older components (e.g., `InstructorDashboard.jsx:94`, `VideoLesson.jsx:193`), even though `App.jsx` removes `localStorage` keys on load.
- **Unwired UI `rememberMe` checkbox** (`login.jsx:32`) and missing `InstructorApplication` lookup in `changePassword` (`authController.js:2553–2554`).

---

## Topic 3: Cloudinary — Image and File Storage

### A. Concept Name
**Cloud-Based Media Storage & Direct Signed REST Upload/Deletion (`multipart/form-data` + SHA-1 Parameter Signing)**

### B. Concept Description
Storing raw photos, PDFs, or videos directly inside MongoDB BSON documents bloats database size (16MB BSON limit), slows queries, and increases hosting bandwidth costs; storing them on local disk (`Backend/uploads/`) breaks on ephemeral cloud servers (like Render/Heroku).
- **Cloudinary** is a cloud object-storage and media CDN that stores files externally, optimizes delivery over global edge servers, and returns a permanent HTTPS URL plus a unique asset identifier (`public_id`).
- **Cloudinary URL vs. Public ID**:
  - **Cloudinary URL (`secure_url`)**: The HTTPS CDN address stored in MongoDB so the browser can render `<img src>` or download files directly from Cloudinary without hitting Express.
  - **Cloudinary Public ID (`public_id`)**: The unique logical asset path inside Cloudinary (e.g., `upskillr_profiles/abc123`), required by Cloudinary's `/destroy` or signed `/download` APIs when deleting or securely fetching restricted files.

### C. Our Implementation in UpSkillR
UpSkillR **does not install the official `cloudinary` npm SDK**. Instead, [mediaController.js](file:///c:/UpSkillR/Backend/controller/mediaController.js#L6-L267) integrates directly with Cloudinary's REST API (`https://api.cloudinary.com/v1_1/<cloudName>/...`) using `axios`, Node `crypto` (SHA-1 signing), native `FormData`/`Blob`, and `multer` (`^2.2.0`) configured with `multer.memoryStorage()` (no temp disk writes!).

| Upload Type | Route & Multer Cap | Cloudinary Folder | MongoDB Fields Saved |
|---|---|---|---|
| **Profile Avatar** | `POST /api/auth/profile/upload/photo` (`5MB`, jpg/png/webp) | `upskillr_profiles` | `Learner.avatar`, `Learner.avatarPublicId`; `Instructor` / `InstructorApplication.avatar`, `avatarPublicId` |
| **Instructor App Photo** | `POST /api/instructor/application/upload/photo` (`5MB`, images) | `instructor_photos` | `Instructor` & `InstructorApplication` `avatar`, `avatarPublicId` |
| **Instructor Resume** | `POST /api/instructor/application/upload/resume` (`10MB`, PDF only) | `instructor_resumes` | `InstructorApplication.documents.resume.{url, publicId, originalName, size, mimeType}` |
| **Instructor Certification** | `POST /api/instructor/application/upload/certificate` (`10MB`, PDF only) | `instructor_certificates` | `InstructorApplication.coursesExpertise.certifications[].certificateFile` |
| **Course Thumbnail** | `POST /api/courses`, `PUT /api/courses/:id/thumbnail` (`5MB`, images) | `course_thumbnails` | `Course.thumbnail`, `Course.thumbnail_public_id` |
| **Curriculum PDF / Note** | `POST /api/courses/:courseId/curriculum/upload/resource` (`50MB`, PDF only) | `upskillr_course_materials` | `Course.modules[].lessons[].items[]` (`fileUrl`, `mediaUrl`) or `notes[]` (`cloudinaryUrl`, `cloudinaryPublicId`) |
| **Curriculum Video Fallback** | `POST /api/courses/:courseId/curriculum/upload/video` (`500MB`, video) | `upskillr_course_videos` | `Course.modules[].lessons[].items[].video.{videoUrl, url, fileUrl}` |
| **Course Certificate** | Auto-issued on 100% completion ([certificateService.js](file:///c:/UpSkillR/Backend/services/certificateService.js)) | `upskillr/certificates/<learnerId>/<courseId>` | `Certificate.certificateImageUrl`, `Certificate.certificatePublicId` |
| **Achievement Badges** | [upload_badges_to_cloudinary.js](file:///c:/UpSkillR/Backend/scripts/upload_badges_to_cloudinary.js) | `upskillr/achievements/badges` | Referenced via [badgeCloudinaryUrls.json](file:///c:/UpSkillR/Backend/config/badgeCloudinaryUrls.json) *(currently `isUploaded: false`)* |

*(Note: Assessment attempts store MCQ/quiz data only—no Cloudinary uploads.)*

### D. Complete Execution Flow (Profile Photo & Course Thumbnail Upload)
1. **User Action**: User selects a `.jpg`/`.png`/`.webp` image in React (`Step2Thumbnail.jsx`, `LearnerProfileView.jsx`, etc.).
2. **Frontend Request**: Frontend appends the `File` to browser `FormData` and sends a `POST` request with JWT (`Authorization: Bearer` / cookie) to Express (never specifying `Content-Type: multipart/form-data` manually so the browser sets the boundary).
3. **Upload Middleware**: `multer.memoryStorage()` validates MIME type and `5MB` limit, placing the bytes in `req.file.buffer`.
4. **Cloudinary Signed Upload**: Controller calls `uploadBufferToCloudinary(req.file.buffer, mimetype, originalname, folder)` in `mediaController.js`, which computes `SHA-1("folder=...&timestamp=..." + apiSecret)` and `POST`s the `Blob` to Cloudinary's `/auto/upload` (or `/video/upload`) endpoint. (Retries unsigned preset `ml_default` if signed fails.)
5. **Cloudinary Response → MongoDB**: Cloudinary returns `{ public_id, secure_url, format, resource_type, bytes }`. Backend deletes any previous Cloudinary asset (`deleteCloudinaryAsset`) and saves `secure_url` + `public_id` in MongoDB (`Learner.avatar` + `avatarPublicId` or `Course.thumbnail` + `thumbnail_public_id`).
6. **Display**: Future `GET` responses return only the `secure_url` stored in MongoDB; the user's browser loads the image directly from `res.cloudinary.com`.

### E. Actual Source Code

**Snippet 1 — Credential Resolution & SHA-1 Signed Upload (`Backend/controller/mediaController.js`, lines 6–79):**
```js
const getCloudinaryConfig = () => {
  if (process.env.CLOUDINARY_URL) {
    const regex = /^cloudinary:\/\/([^:]+):([^@]+)@([^/]+)/;
    const match = process.env.CLOUDINARY_URL.match(regex);
    if (match) {
      return { apiKey: match[1], apiSecret: match[2], cloudName: match[3] };
    }
  }
  return {
    apiKey: process.env.CLOUDINARY_API_KEY || '',
    apiSecret: process.env.CLOUDINARY_API_SECRET || '',
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || ''
  };
};

exports.uploadBufferToCloudinary = async (fileBuffer, mimetype, originalname = 'file', folder = 'upskillr_uploads') => {
  const config = getCloudinaryConfig();
  const mimeLower = typeof mimetype === 'string' ? mimetype.toLowerCase() : '';
  const isVideo = mimeLower.startsWith('video/');
  const uploadResourceType = isVideo ? 'video' : 'auto';
  const uploadTimeout = isVideo ? 180000 : 60000;
  // ...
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
  return {
    public_id: uploadRes.data.public_id,
    secure_url: uploadRes.data.secure_url,
    format: uploadRes.data.format,
    resource_type: uploadRes.data.resource_type || (isVideo ? 'video' : 'image'),
    bytes: uploadRes.data.bytes
  };
};
```
- **Why it exists**: Parses `CLOUDINARY_URL` cleanly without needing external SDK dependencies, never touches the server's filesystem (`Blob` directly from Multer's RAM buffer), and signs requests with `apiSecret` only inside Node so credentials never reach the browser.
- **What happens if removed**: Sending an un-signed upload without an allowed preset fails with `401 Invalid Signature`; exposing `apiSecret` in React would allow anyone to delete all UpSkillR media.

**Snippet 2 — Media Deletion with Raw Fallback (`Backend/controller/mediaController.js`, lines 187–248):**
```js
exports.deleteCloudinaryAsset = async (imageUrlOrPublicId, resourceType = 'image', options = {}) => {
  // ...
  const publicId = extractCloudinaryPublicId(imageUrlOrPublicId, resourceType);
  if (!publicId) {
    return { ok: true, skipped: true, deleted: false, notFound: false, reason: 'non_cloudinary_asset' };
  }
  const primaryType = ['raw', 'video'].includes(resourceType) ? resourceType : 'image';
  // ...
  const destroyWithType = async (type) => {
    const timestamp = Math.round(new Date().getTime() / 1000);
    const paramsToSign = `public_id=${publicId}&timestamp=${timestamp}${config.apiSecret}`;
    const signature = crypto.createHash('sha1').update(paramsToSign).digest('hex');
    // POST to https://api.cloudinary.com/v1_1/${config.cloudName}/${type}/destroy
  };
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
```
- **Why it exists**: Safely skips non-Cloudinary assets (such as Google/GitHub OAuth profile picture URLs!) via `extractCloudinaryPublicId`, and automatically tries `'raw'` if an uploaded PDF wasn't stored under `'image'`. Used during avatar/thumbnail replacement, course deletion, curriculum deletion, and **strictly** during learner account deletion ([accountDeletionService.js](file:///c:/UpSkillR/Backend/services/accountDeletionService.js) with 3 retries + `DeletionJob` tracking).

### F. Technical Terms Used
- **`multer.memoryStorage()`**: Multer mode keeping uploaded bytes in RAM (`req.file.buffer`) instead of writing temp files to server disk.
- **`public_id`**: Unique path identifier assigned by Cloudinary (`upskillr_profiles/...`) used to overwrite, sign, or destroy assets.
- **`secure_url`**: Public HTTPS delivery URL returned by Cloudinary and persisted in MongoDB.
- **SHA-1 Upload Signature**: Cryptographic digest (`params + apiSecret`) proving upload/destroy requests were authorized by our server.
- **`resource_type` (`image`/`raw`/`video`/`auto`)**: Cloudinary storage bucket class; PDFs uploaded with `auto` can land under `image` or `raw`, hence UpSkillR's fallback logic.

### G. Example Scenario
An instructor updates their course thumbnail in Step 2. React uploads the `.webp` image via `PUT /api/courses/:id/thumbnail`. Multer validates `< 5MB` and `image/webp` in RAM. `updateCourseThumbnail` uploads the buffer to Cloudinary folder `course_thumbnails`, receives `{ public_id, secure_url }`, deletes the previous `thumbnail_public_id` via `deleteCloudinaryAsset`, updates MongoDB `Course`, and returns the new `secure_url`.

### H. Professor's Viva Questions
1. **Why store Cloudinary URLs in MongoDB instead of storing the binary images in MongoDB?**
   MongoDB documents have a 16MB hard limit, binary blobs bloat backups and slow queries, and Express would become a bottleneck serving images. Cloudinary provides dedicated CDN edge caching and transformations while MongoDB stores lightweight URL strings.
2. **What is the difference between `thumbnail` (`secure_url`) and `thumbnail_public_id` (`public_id`) in your `Course` schema?**
   `thumbnail` is the HTTPS URL used by `<img>` tags on the frontend; `thumbnail_public_id` is Cloudinary's internal identifier needed to call `/destroy` when replacing/deleting the course or generating signed downloads.
3. **How do you ensure a Google OAuth profile picture isn't mistakenly passed to Cloudinary's delete API?**
   `isCloudinaryUrl` and `extractCloudinaryPublicId` validate the URL contains `cloudinary.com` and `/upload/`; external URLs return `null`, so `deleteCloudinaryAsset` safely returns `{ skipped: true, reason: 'non_cloudinary_asset' }`.
4. **How are Cloudinary API secrets protected if you also have `POST /api/media/upload-credentials`?**
   `CLOUDINARY_API_SECRET` stays strictly on the backend. `getUploadCredentials` returns only a short-lived SHA-1 `signature`, `timestamp`, `folder`, and public `apiKey`—never the secret itself.
5. **What happens during learner account deletion if Cloudinary is temporarily unreachable?**
   `accountDeletionService.js` retries deletion up to 3 times with backoff; if strict Cloudinary cleanup still fails, it aborts deleting MongoDB records and marks a `DeletionJob` (`status: 'failed'`, `pendingAssetCleanup`) so cleanup can be retried safely without leaving orphaned cloud files.

### I. Limitations & Possible Improvements
- **Orphaned Cloudinary files**: Replacing/removing an instructor resume (`uploadResume` / `removeResume`), replacing a non-video curriculum item (`updateContentItem`), updating a note (`updateNote`), and `deleteLessonResource` do not call `deleteCloudinaryAsset`.
- **Upload filter mismatches**: Curriculum `resourceUpload` (`courseRoutes.js:43–54`) allows only `.pdf`, rejecting images uploaded by `NotesResourcesEditor` or `DedicatedQuizEditor`; similarly `resumeUpload` accepts only `.pdf` while UI pickers advertise `.doc/.docx`.
- **Base64 fallback on course creation** (`courseController.js:3753–3756`): `createCourse` falls back to saving a base64 `data:` URI in MongoDB if Cloudinary fails (unlike strict `502` in `updateCourseThumbnail`), which can bloat documents.
- **Badge JSON status**: `badgeCloudinaryUrls.json` still records `isUploaded: false` for normal badges, relying on frontend `onError` fallback to local `/assets/badges/*.png`.

---

## Topic 4: Document Generation & Download

### A. Concept Name
**Dynamic SVG/Raster-to-PDF Generation, Authenticated Binary Streaming (`Content-Disposition: attachment`), and Signed Cloud Document Proxying**

### B. Concept Description
There are two distinct operations in UpSkillR: **Document Generation** (creating a new certificate image when a learner reaches 100% course completion) and **Document Downloading** (fetching/converting and streaming a file to the user's device with browser download headers).
- Why opening a Cloudinary URL in `<a href="..." target="_blank">` breaks proper downloading: browsers often ignore the HTML `download` attribute on **cross-origin** URLs (`res.cloudinary.com` ≠ `localhost:5173`), opening an image/PDF preview tab instead of saving a nicely named PDF file, or failing with HTTP `401` if Cloudinary PDF delivery ACLs block unsigned access.
- **MIME Types & Headers**:
  - `Content-Type: application/pdf`: Tells the browser the binary payload format.
  - `Content-Disposition: attachment; filename="Certificate_Web_Development.pdf"`: Forces a "Save File" dialog/download instead of inline rendering (`inline`) and supplies a clean filename.
  - `Access-Control-Expose-Headers: Content-Disposition`: Required over CORS (`server.js:32` & `certificateController.js:281`) so `fetch()` JavaScript on React can actually read the filename header!

### C. Our Implementation in UpSkillR
- **Certificate Generation**: [certificateService.js](file:///c:/UpSkillR/Backend/services/certificateService.js#L58-L329) uses `qrcode` (`^1.5.4`), embedded `GreatVibes.ttf` cursive font, XML-escaped SVG overlay, `certificate_template_raw.png`, and `sharp` (`^0.35.5`) to produce a `1024×682` PNG stored on Cloudinary (`Certificate` model: `certificateId`, `certificateImageUrl`, `certificatePublicId`, `verificationUrl`, `verificationStatus`).
- **On-Demand Lossless PDF Conversion**: [certificatePdf.js](file:///c:/UpSkillR/Backend/utils/certificatePdf.js#L1-L139) converts the stored Cloudinary PNG into a single-page `%PDF-1.4` binary using `sharp` (raw RGB pixels) + `zlib.deflateSync` (`/FlateDecode`).
- **Authenticated Learner Certificate Download**:
  - Backend: [certificateRoutes.js](file:///c:/UpSkillR/Backend/routes/certificateRoutes.js#L12) (`GET /api/certificates/:id/download` protected by `protect, requireLearner`) → `downloadCertificatePdf` in [certificateController.js](file:///c:/UpSkillR/Backend/controller/certificateController.js#L233-L293).
  - Frontend: `downloadCertificatePdf(cert)` in [certificateDownload.js](file:///c:/UpSkillR/Frontend/src/utils/certificateDownload.js#L28-L88), called by `LearnerAchievementsView.jsx` and `LearnerProfileView.jsx`.
- **Admin & Instructor Document Proxy**:
  - [documentProxyHelper.js](file:///c:/UpSkillR/Backend/utils/documentProxyHelper.js#L45-L212) streams remote/Cloudinary URLs (with automatic SHA-1 signed `/download` fallback if Cloudinary returns 401/403), `data:` URLs, or `/uploads/` files (with path-traversal check) to Express responses (`GET /api/admin/documents/proxy` in `adminRoutes.js`, and `/api/instructor/application/preview-proxy` in `instructorApplicationRoutes.js`).
- **Lesson PDFs**: [PdfLesson.jsx](file:///c:/UpSkillR/Frontend/src/pages/CourseWorkspace/components/PdfLesson.jsx) embeds `fileUrl` directly in `<iframe>` and renders `<a href={pdfUrl} target="_blank" download>`.

### D. Complete Execution Flow (Learner Certificate Download)
1. **Trigger**: Learner clicks **Download** on a certificate card in **My Certificates** (`LearnerAchievementsView.jsx` or `LearnerProfileView.jsx`). Component disables button / sets loading state and calls `downloadCertificatePdf(cert)`.
2. **Authenticated Fetch**: `certificateDownload.js` fetches `GET /api/certificates/${certKey}/download` with `Authorization: Bearer <token>` and `credentials: 'include'`.
3. **Backend Ownership & Eligibility Validation (`downloadCertificatePdf`)**:
   - `protect` & `requireLearner` verify JWT + live DB learner.
   - Finds `Certificate` by Mongo `_id` or `certificateId` (`UPSK-YYYY-XXXXXX`), checks **`String(cert.learnerId) === String(req.user.id)`** (`403` otherwise!), and verifies the course still has certificates enabled (`isCourseCertificateEnabled`).
4. **Fetch & Lossless PDF Packaging (`fetchCertificatePdfBuffer`)**:
   - Checks `cert.certificatePdfUrl` first; since generation saves PNG (`certificateImageUrl`), fetches PNG via `fetchRemoteBufferWithCloudinaryFallback` (retrying signed Cloudinary download if needed) and runs `convertImageBufferToPdfBuffer`.
5. **Streaming Headers**: Express sends HTTP `200` with `Content-Type: application/pdf`, `Content-Disposition: attachment; filename="Certificate_<Course>.pdf"`, `Access-Control-Expose-Headers: Content-Disposition`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`.
6. **Frontend Blob Trigger**: React validates `content-type` (`pdf` / `octet-stream`), creates `window.URL.createObjectURL(pdfBlob)`, programmatically clicks a hidden `<a download={filename}>`, saves the file with zero new browser tab, and calls `URL.revokeObjectURL` after 1500ms.

### E. Actual Source Code

**Snippet 1 — Ownership Verification & Download Headers (`Backend/controller/certificateController.js`, lines 251–285):**
```js
    const cert = await Certificate.findOne(query)
      .populate('courseId', 'title certificate certificateSettings')
      .lean();

    if (!cert) {
      return res.status(404).json({ success: false, message: 'Certificate not found.' });
    }
    if (String(cert.learnerId) !== String(learnerId)) {
      return res.status(403).json({
        success: false,
        message: 'Unauthorized: you can only download your own certificates.'
      });
    }
    // ...
    const pdfBuffer = await fetchCertificatePdfBuffer(cert);
    const filename = buildCertificatePdfFilename(cert);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', pdfBuffer.length);
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    return res.status(200).send(pdfBuffer);
```
- **Why it exists**: Blocks IDOR attacks (Learner A changing `:id` to download Learner B's certificate) and guarantees the browser treats the response as a binary PDF download instead of an inline asset.

**Snippet 2 — Lossless Image-to-PDF 1.4 Conversion (`Backend/utils/certificatePdf.js`, lines 9–43):**
```js
const buildCertificatePdfFilename = (cert) => {
  const rawCourse = (cert?.courseNameSnapshot || cert?.courseTitle || '').trim();
  const sanitizedCourse = rawCourse
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  const suffix = sanitizedCourse || (cert?.certificateId ? String(cert.certificateId).replace(/[^a-zA-Z0-9_-]/g, '_') : 'Course');
  return `Certificate_${suffix}.pdf`;
};

const convertImageBufferToPdfBuffer = async (imageBuffer) => {
  const { data: rgbBuffer, info } = await sharp(imageBuffer)
    .flatten({ background: '#ffffff' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const compressedImage = zlib.deflateSync(rgbBuffer, { level: 6 });
  const pageWidth = 792;
  const pageHeight = Number(((pageWidth * info.height) / info.width).toFixed(2));
  const contentStream = Buffer.from(`q\n${pageWidth} 0 0 ${pageHeight} 0 0 cm\n/Im0 Do\nQ\n`, 'ascii');
```
- **Why it exists**: Builds a compact, standards-compliant `%PDF-1.4` wrapper around the lossless `FlateDecode` RGB certificate raster without adding heavy headless-Chrome (`puppeteer`) dependencies or losing QR/signature fidelity.

**Snippet 3 — Frontend Authenticated Blob Download (`Frontend/src/utils/certificateDownload.js`, lines 34–85):**
```js
  const token = sessionStorage.getItem('upskillr_token');
  const headers = token ? { Authorization: `Bearer ${token}` } : {};

  const response = await fetch(`${API_BASE}/certificates/${encodeURIComponent(certKey)}/download`, {
    method: 'GET',
    headers,
    credentials: 'include'
  });
  // ... error & content-type check ...
  const blob = await response.blob();
  const headerFilename = extractFilenameFromDisposition(response.headers.get('content-disposition'));
  let filename = headerFilename || buildFallbackPdfFilename(cert);
  if (!filename.toLowerCase().endsWith('.pdf')) filename = `${filename}.pdf`;

  const pdfBlob = blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' });
  const blobUrl = window.URL.createObjectURL(pdfBlob);
  try {
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    setTimeout(() => window.URL.revokeObjectURL(blobUrl), 1500);
  }
```
- **Why it exists**: Navigating directly with `<a href="/api/...">` cannot attach the `Authorization: Bearer` header reliably from `sessionStorage`. Fetching via JS → `Blob` → `createObjectURL` keeps authentication intact, preserves the server's filename, triggers an instant local save without opening a new tab, and frees memory with `revokeObjectURL`.

### F. Technical Terms Used
- **MIME Type (`application/pdf`)**: Media type telling browsers how to interpret binary bytes.
- **`Content-Disposition: attachment`**: HTTP header instructing the browser to save the response as a file with `filename="..."`.
- **`Access-Control-Expose-Headers`**: CORS response header allowing browser JS (`fetch`) to read non-safelisted headers like `Content-Disposition`.
- **`Blob` & `URL.createObjectURL`**: In-memory file object and temporary same-origin `blob:` URL used to trigger downloads cleanly from authenticated `fetch` calls.
- **`X-Content-Type-Options: nosniff`**: Security header stopping browsers from MIME-sniffing a file into executable HTML/JS.

### G. Example Scenario
Vaishnavi completes "Web Development" (100%). `certificateService` composites her name, course title, instructor `GreatVibes` signature, and verification QR code onto `certificate_template_raw.png` using `sharp` and uploads the PNG to Cloudinary. Later, from **My Certificates**, she clicks **Download**. React calls `GET /api/certificates/<id>/download`, `downloadCertificatePdf` confirms `cert.learnerId === req.user.id`, fetches the PNG from Cloudinary, wraps it in a `%PDF-1.4` buffer via `zlib` + `sharp`, sends `Content-Disposition: attachment; filename="Certificate_Web_Development.pdf"`, and `certificateDownload.js` downloads it directly via a same-origin `Blob` URL without opening a new tab.

### H. Professor's Viva Questions
1. **Why didn't you just set `<a href={certificateImageUrl} download>` on the Certificate card?**
   Browsers ignore the `download` attribute on cross-origin URLs (`res.cloudinary.com`), causing a new tab to open instead of downloading, and the stored Cloudinary asset is PNG rather than PDF. Routing through `/api/certificates/:id/download` enforces ownership, converts to PDF, and triggers a real `Blob` download.
2. **Are certificate generation and certificate downloading the same step?**
   No. Generation happens on 100% completion (`certificateService.js`), uploading the PNG certificate to Cloudinary once and storing the URL in `Certificate`. Downloading happens later on demand (`certificateController.js` + `certificatePdf.js`), verifying ownership and packaging the asset into PDF.
3. **Why did you expose `Content-Disposition` in CORS (`Access-Control-Expose-Headers`)?**
   By CORS specification, browser `fetch()` can only read simple headers (`Content-Type`, etc.) cross-origin unless the server explicitly exposes `Content-Disposition`. Without it, `response.headers.get('content-disposition')` returns `null`.
4. **How does `documentProxyHelper.js` recover if Cloudinary returns HTTP 401 when fetching an uploaded PDF resume?**
   `fetchRemoteBufferWithCloudinaryFallback` detects `isCloudinaryUrl(trimmedUrl)`, computes a SHA-1 signed Cloudinary `/download` API URL (`buildCloudinarySignedDownloadUrl`), and retries across `raw` and `image` resource types.

### I. Limitations & Possible Improvements
- **Unauthenticated `preview-proxy` SSRF Risk** ([instructorApplicationRoutes.js:66](file:///c:/UpSkillR/Backend/routes/instructorApplicationRoutes.js#L66)): `GET /api/instructor/application/preview-proxy?url=...` sits *above* `router.use(protect, requireInstructor)`, allowing unauthenticated callers to proxy arbitrary `http(s)://` URLs. It should be moved below `protect` and domain-whitelisted to Cloudinary + local `/uploads/`.
- **Public Verification & Course Learning Certificate Modals**: `CertificateVerificationPage.jsx` and `CourseLearningPage.jsx` still link directly to `certificateImageUrl` ("Download PNG") instead of PDF.
- **Direct Cloudinary URLs in `PdfLesson.jsx` & `PdfViewer.jsx`**: Course lesson PDFs don't route through an enrolled learner document proxy, so browsers open cross-origin links in new tabs instead of downloading and hit `401` if Cloudinary restricts PDF delivery.

---

## Topic 5: Email Functionality — Complete Audit

### A. Concept Name
**Transactional Email Delivery via SMTP (`nodemailer`) over TLS/SSL (`smtp.gmail.com:465`)**

### B. Concept Description
- **What SMTP is**: **Simple Mail Transfer Protocol** — the standard internet protocol used to send outgoing emails from an application server to a mail relay server (here, Gmail's SMTP server), which routes them to recipients' inboxes.
- **What `nodemailer` is**: A Node.js library that opens TCP/TLS connections to an SMTP host, authenticates with credentials, formats MIME headers/HTML/plain-text bodies, and handles connection pooling.
- **Transactional vs. Notification Emails**: In UpSkillR, emails are used strictly for **high-priority security & lifecycle transactions** (OTPs, OAuth guidance, instructor onboarding/status/inactivity). Course content announcements and learner bell alerts stay inside MongoDB (`Notification`, `Announcement`) without sending email.

### C. Our Implementation in UpSkillR
- **Library**: `nodemailer` (`^9.0.5`).
- **SMTP Provider & Transport Configuration**: Hardcoded Gmail SMTP (`host: 'smtp.gmail.com'`, `port: 465`, `secure: true`, `family: 4` IPv4 enforcement to avoid Windows dual-stack DNS timeouts).
- **Environment Variable Names** *(placeholders only)*: `EMAIL_USER="<gmail_address>"`, `EMAIL_PASS="<16_char_app_password>"`, `FRONTEND_URL="http://localhost:5173"`, `NODE_ENV="development|production"`.
- **Three Separate `nodemailer.createTransport(...)` Instances Exist**:
  1. [emailService.js](file:///c:/UpSkillR/Backend/services/emailService.js#L16-L54) (`getEmailTransporter`): Pooled (`pool: true`, `maxConnections: 3`, `maxMessages: 100`), trims `EMAIL_USER`, strips whitespace from `EMAIL_PASS`, calls `.verify()`, exports `verifySmtpConnection()`.
  2. [authController.js](file:///c:/UpSkillR/Backend/controller/authController.js#L174-L207) (`getMailTransporter`): Pooled (`pool: true`, `maxConnections: 3`, `maxMessages: 100`), strips whitespace from `EMAIL_PASS`, calls `.verify()`.
  3. [accountDeletionService.js](file:///c:/UpSkillR/Backend/services/accountDeletionService.js#L136-L152) (`getDeleteMailTransporter`): Non-pooled (`maxConnections: 3`, `family: 4`), uses raw `process.env.EMAIL_PASS` without `.replace(/\s+/g, '')`.

#### Complete Audit of ALL 11 Email Use Cases in UpSkillR

| # | Use Case | Trigger / Route / Cron | Helper & File | Sync / Async & Failure Handling |
|---|---|---|---|---|
| 1 | **Signup Verification OTP** | `POST /api/auth/signup`, `POST /api/auth/send-otp` | `sendVerificationOtpEmail` ([authController.js:342](file:///c:/UpSkillR/Backend/controller/authController.js#L342)) | Sync `await`; HTTP 500 in prod on SMTP failure; dev/test logs OTP |
| 2 | **Login Verification OTP** | `POST /api/auth/send-otp` (`purpose: 'login'`) *(dormant in default `manualLogin`)* | `sendVerificationOtpEmail` ([authController.js:556](file:///c:/UpSkillR/Backend/controller/authController.js#L556)) | Sync `await`; logs/simulates in dev, throws in prod |
| 3 | **Forgot-Password Reset OTP** | `POST /api/auth/forgot-password` | `sendPasswordResetOtpEmail` ([authController.js:210](file:///c:/UpSkillR/Backend/controller/authController.js#L210)) | Sync `await`; restores previous OTP challenge on failure so 60s cooldown isn't wasted; generic 200 anti-enum response |
| 4 | **OAuth-Only Password Reset Advisory** | `POST /api/auth/forgot-password` (`authProvider !== 'local' && !password`) | `sendOAuthAccountNoticeEmail` ([authController.js:269](file:///c:/UpSkillR/Backend/controller/authController.js#L269)) | Sync `await` caught safely; tells user to click Google/GitHub |
| 5 | **Account Deletion OTP** | `POST /api/learners/me/delete-account/send-otp`, `/verify-password`, `/resend-otp` | `sendDeletionOtpEmail` ([accountDeletionService.js:154](file:///c:/UpSkillR/Backend/services/accountDeletionService.js#L154)) | Sync `await`; returns `emailDelivered: false` + `devOtp` in JSON if SMTP fails or non-prod |
| 6 | **Instructor Application Approved** | `POST /api/admin/applications/:id/approve` | `sendInstructorApprovalEmail` ([emailService.js:112](file:///c:/UpSkillR/Backend/services/emailService.js#L112)) | Sync `await`; DB approval succeeds even if email returns `success: false` |
| 7 | **Instructor Application Rejected** | `POST /api/admin/applications/:id/reject` | `sendInstructorRejectionEmail` ([emailService.js:143](file:///c:/UpSkillR/Backend/services/emailService.js#L143)) | Sync `await`; DB rejection succeeds; returns `emailSent`, `emailError` |
| 8 | **Instructor Changes Requested** | `POST /api/admin/applications/:id/request-changes` | `sendInstructorChangesRequestedEmail` ([emailService.js:178](file:///c:/UpSkillR/Backend/services/emailService.js#L178)) | Sync `await`; records log inside `InstructorApplication.emailNotifications` |
| 9 | **Admin Message to Paused Instructor + Retry** | `POST /api/admin/instructors/:instructorId/messages` *(only if `accountStatus === 'paused'`)* & `.../retry-email` | `sendInstructorAdminMessageEmail` ([emailService.js:218](file:///c:/UpSkillR/Backend/services/emailService.js#L218)) | Sync `await`; updates `InstructorMessage.emailStatus` (`sent` / `failed`), allowing manual retry |
| 10 | **Instructor Account Paused / Resumed Notice** | `PATCH /api/admin/instructors/:instructorId/pause` & `/resume` | `sendInstructorAdminMessageEmail` ([adminInstructorController.js:825,893](file:///c:/UpSkillR/Backend/controller/adminInstructorController.js#L825)) | Sync `await` with non-fatal `.catch()` |
| 11 | **Instructor Inactivity Warning (1/2 & 2/2)** | 6h scheduler (`startInactivityScheduler`) & `PUT /api/admin/inactivity/config` | `sendInactivityWarningEmail` ([emailService.js:256](file:///c:/UpSkillR/Backend/services/emailService.js#L256)) | Sync `await`; only advances `warningsSent` state if email succeeded |

*(Confirmed: `notificationController.js` / `announcementController.js` do **not** send emails; `/api/cron/market-trends` returns HTTP `410 Gone`.)*

### D. Complete Execution Flow (Example: Instructor Inactivity Warning & Admin Mail)
1. **Trigger**: Either an Admin clicks Approve/Reject/Pause/Message in `AdminDashboard.jsx`, or `startInactivityScheduler()` wakes up every 6 hours (`inactivityService.js`).
2. **Data Prep & HTML Escaping**: `emailService.js` passes dynamic fields (`fullName`, `reason`, `instructions`, `subject`, `message`) through `escapeHtml()` to prevent HTML injection inside email templates, generating both inline-styled `html` and a plain-text `text` alternative.
3. **Transport Lookup (`getEmailTransporter`)**: Checks `EMAIL_USER` & `EMAIL_PASS`; creates/reuses pooled `nodemailer` SMTP connection on `smtp.gmail.com:465` (`secure: true`, `family: 4`).
4. **Synchronous Dispatch (`await transporter.sendMail(...)`)**: Awaits SMTP confirmation (`messageId`) and returns `{ success: true/false, recipient, subject, error }`.
5. **Resilient State Handling**: In `inactivityService.js`, if `emailRes.success === false`, MongoDB `warningsSent` is **not** incremented so the instructor is retried next run instead of wrongly escalated/paused. In `adminInstructorController.js`, failed direct messages store `emailStatus: 'failed'` so admin can click **Retry Email** (`POST .../retry-email`).

### E. Actual Source Code

**Snippet 1 — Pooled Gmail SMTP Transport & Safe Dispatch (`Backend/services/emailService.js`, lines 6–110):**
```js
const getSmtpCredentials = () => {
  const emailUser = (process.env.EMAIL_USER || '').trim();
  const emailPass = (process.env.EMAIL_PASS || '').replace(/\s+/g, '');
  return { emailUser, emailPass };
};

const getEmailTransporter = () => {
  const { emailUser, emailPass } = getSmtpCredentials();
  if (!emailUser || !emailPass) {
    console.warn('[EMAIL SERVICE] SMTP credentials incomplete (EMAIL_USER or EMAIL_PASS missing).');
    return null;
  }

  const credsSig = `${emailUser}:${emailPass.length}`;
  if (!sharedTransporter || lastCredsSignature !== credsSig) {
    lastCredsSignature = credsSig;
    sharedTransporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      pool: true,
      maxConnections: 3,
      maxMessages: 100,
      family: 4,
      auth: { user: emailUser, pass: emailPass }
    });
    // ... sharedTransporter.verify(...)
  }
  return sharedTransporter;
};

const escapeHtml = (str) =>
  String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
```
- **Why it exists**: Reuses up to 3 persistent TLS sockets (`pool: true`) instead of doing a fresh TCP+TLS+AUTH handshake on every mail; `family: 4` avoids Windows IPv6 DNS hangs on `smtp.gmail.com`; `escapeHtml` sanitizes admin/user inputs before HTML interpolation.
- **If removed**: Every OTP or admin notification would open a slow fresh SSL handshake (and could time out on Windows IPv6), and unescaped admin messages could inject broken markup into emails.

**Snippet 2 — Email-Gated State Machine (`Backend/services/inactivityService.js`, lines 216–245):**
```js
      if (snap.warningsSent === 0) {
        const emailRes = await sendInactivityWarningEmail({
          to: snap.email,
          fullName: snap.fullName,
          warningNumber: 1,
          inactiveDays: snap.inactiveDays,
          thresholdDays: totalDays
        });

        if (!emailRes?.success) {
          console.error(`[INACTIVITY] Warning 1 email failed for ${snap.email}:`, emailRes?.error || 'Unknown error');
          await Instructor.updateOne(
            { _id: snap._id },
            { $set: { 'inactivityMonitoring.lastCheckedAt': now } }
          );
          continue;
        }

        await Instructor.updateOne(
          { _id: snap._id, 'inactivityMonitoring.warningsSent': 0 },
          {
            $set: {
              'inactivityMonitoring.warningsSent': 1,
              'inactivityMonitoring.warning1SentAt': now,
              'inactivityMonitoring.lastWarningAt': now,
              'inactivityMonitoring.status': 'warning_1',
              'inactivityMonitoring.lastCheckedAt': now
            }
          }
        );
      }
```
- **Why it exists**: Ensures an instructor is never progressed toward automatic pausing unless Gmail actually accepted Warning 1. Also uses an atomic filter (`warningsSent: 0`) to prevent double warnings.

### F. Technical Terms Used
- **SMTP (Simple Mail Transfer Protocol)**: Standard mail transmission protocol (`smtp.gmail.com` on SSL port `465`).
- **Connection Pooling (`pool: true`)**: Keeping authenticated SMTP sockets open across multiple emails (`maxConnections: 3`, `maxMessages: 100`).
- **App Password (`EMAIL_PASS`)**: Google-generated 16-character application token required when 2FA is active on Gmail (not the main account password).
- **Priority Headers (`X-Priority: 1`, `Importance: high`)**: Hints mail clients to deliver OTP emails promptly.
- **`escapeHtml`**: Escapes `& < > " '` inside HTML email templates so user-supplied strings cannot break markup.

### G. Example Scenario
An admin opens a submitted instructor application and clicks **Approve**. `adminInstructorController.approveApplication` updates `InstructorApplication` (`applicationStatus: 'approved'`), creates/updates the `Instructor` record, and awaits `sendInstructorApprovalEmail`. `emailService` HTML-escapes the instructor's name, builds HTML + plain-text content linking to `${FRONTEND_URL}/instructor/dashboard`, sends it over the pooled IPv4 port-465 Gmail socket, and returns `{ success: true, messageId }` in the API response.

### H. Professor's Viva Questions
1. **Why use port `465` with `secure: true` and `family: 4` in `nodemailer`?**
   Port `465` uses implicit SSL/TLS immediately on connect (faster than STARTTLS handshake on 587), and `family: 4` forces IPv4 because Node on Windows often stalls resolving/connecting IPv6 records for `smtp.gmail.com`.
2. **Why `await` email delivery synchronously instead of firing and forgetting?**
   For OTPs (`signup`, `forgot-password`), if Gmail fails we must know immediately so we don't lock out a user (`forgotPassword` rolls back cooldown) or pretend an OTP was emailed; for instructor warnings, we only advance warning state if delivery succeeded.
3. **What happens if Gmail rejects an admin's message to a paused instructor?**
   `InstructorMessage` saves with `emailStatus: 'failed'` and `emailError`, so the dashboard record isn't lost and the admin can trigger `POST .../retry-email`.
4. **Do course announcements or lesson notifications send emails?**
   No. Confirmed in `notificationController.js` and `announcementController.js`: they create MongoDB `Notification`/`Announcement` records polled by the UI bell.

### I. Limitations & Possible Improvements
- **Three duplicate `createTransport` instances**: `emailService.js`, `authController.js`, and `accountDeletionService.js` each configure their own Nodemailer transporter (with `accountDeletionService.js` omitting `.replace(/\s+/g, '')` on `EMAIL_PASS` and `escapeHtml` on `name`). Consolidating all mail into `emailService.js` improves maintainability.
- **No background queue (BullMQ / Redis)**: Under heavy concurrent traffic, awaiting SMTP in HTTP handlers increases request latency and risks Gmail daily/per-minute sending limits (`~500/day` for consumer Gmail vs dedicated SendGrid/SES/Resend).

---

## Topic 6: Email Verification Code / OTP

### A. Concept Name
**Cryptographically Random 6-Digit One-Time Password (OTP) with Keyed HMAC Hashing, Attempt Lockout & Replay Prevention**

### B. Concept Description
An **OTP (One-Time Password)** is a short-lived numeric code sent out-of-band (to the user's inbox) proving ownership of an email address before creating an account, resetting a password, or permanently deleting an account.
- **Why `crypto.randomInt` instead of `Math.random()`?** `Math.random()` is a non-cryptographic PRNG whose state can theoretically be predicted; `crypto.randomInt(100000, 1000000)` draws from the OS CSPRNG for uniform 6-digit codes (`100000`–`999999`).
- **Why hash OTPs with keyed HMAC-SHA256?** Even though a 6-digit code only has 900,000 combinations, hashing it with a server secret (`HMAC-SHA256(secret, otp)`) guarantees that if MongoDB is leaked, attackers cannot immediately read active OTPs or test guesses offline without knowing the server secret.

### C. Our Implementation in UpSkillR (4 Distinct OTP Flows)

| Feature | 1. Signup OTP | 2. Forgot-Password OTP | 3. Account Deletion OTP | 4. Login OTP *(Dormant)* |
|---|---|---|---|---|
| **Routes** | `/api/auth/signup`, `/send-otp`, `/verify-otp` | `/api/auth/forgot-password`, `/reset-password` | `/api/learners/me/delete-account/send-otp`, `/resend-otp`, `/verify-otp` | `/api/auth/send-otp` (`login`), `/verify-login-otp` |
| **Generator** | `crypto.randomInt(100000, 1000000)` | `crypto.randomInt(100000, 1000000)` | `crypto.randomInt(100000, 1000000)` | `crypto.randomInt(100000, 1000000)` |
| **Storage** | **Stateless signed `verificationToken`** + RAM `challengeState` Map (**NO MongoDB write until verified!**) | MongoDB `Learner` / `InstructorApplication` (`resetPasswordOtp`, `...Expires`, `...Attempts`, `...Cooldown`) | MongoDB `Learner` (`deleteAccountOtp`, `...Expires`, `...Attempts`, `...Cooldown`, `deleteAccountAuthToken`) | MongoDB (`verificationOtp`, `otpPurpose`, `otpExpiresAt`, `otpAttempts`) |
| **Hash Binding** | HMAC-SHA256 of `cid:otp:binding:iat:exp` (`binding` hashes `[email, fullName, password, role]`) | `HMAC-SHA256(RESET_TOKEN_SECRET, otp)` *(+ legacy plaintext equality fallback)* | `HMAC-SHA256(secret, "ACCOUNT_DELETION:" + learnerId + ":" + otp)` | `HMAC-SHA256(RESET_TOKEN_SECRET, otp)` |
| **TTL** | **30 seconds** | **10 minutes** | **5 minutes** | **30 seconds** |
| **Cooldown / Limit** | 30s resend cooldown; max **5 attempts** (locks `cid`) | 60s resend cooldown; max **5 attempts**; IP/email window (5/15m IP, 3/15m email) | 60s resend cooldown; max **5 attempts** (`429`); IP/email window (10/15m IP, 5/15m email) | 30s resend; max **5 attempts** |
| **Compare** | Constant-time `timingSafeEqualHex` | `crypto.timingSafeEqual` | Exact string hash compare | HMAC string compare |

### D. Complete Execution Flow (Stateless Signup Flow vs. Reset / Deletion)

#### Actual UpSkillR Signup Flow (Stateless — Account Created *Last*)
1. **Submit Registration Form** ([signup.jsx](file:///c:/UpSkillR/Frontend/src/components/authentication/signup.jsx)): User submits `fullName`, `email`, `password`, `confirmPassword`, and `role` (`learner` | `instructor`) to `POST /api/auth/signup`.
2. **Backend Validation & Rate Check** (`manualSignUp` in `authController.js`): Validates payload, checks IP/email sliding-window limits (`checkOtpRateLimit`), confirms email doesn't exist in `Learner` or `InstructorApplication`. **Does NOT save any user or pending user to MongoDB!**
3. **Stateless Challenge & Email**: `createSignupOtpChallenge` ([statelessSignupOtp.js](file:///c:/UpSkillR/Backend/utils/statelessSignupOtp.js)) generates `otpCode`, UUID `cid`, `binding` (HMAC over registration details), and `otpProof` (HMAC over `cid:otp:binding:iat:exp`), returning signed `verificationToken` to React after awaiting `sendVerificationOtpEmail`.
4. **User Enters 6-Digit OTP**: `signup.jsx` keeps registration details + `verificationToken` in React state (`showOtpStep: true`, 30s countdown) and submits `{ fullName, email, password, role, otp, verificationToken }` to `POST /api/auth/verify-otp`.
5. **Cryptographic Verification & Atomic Consumption**: `verifySignupOtpChallenge` checks `state.used` (`false`), `state.attempts < 5`, recomputes `binding` to ensure email/name/password/role weren't swapped after OTP issuance, checks `now <= decoded.exp` (30s), compares `otpProof` with `timingSafeEqualHex`, and sets `state.used = true` synchronously to stop concurrent replay.
6. **Account Creation & Login**: Only now does `verifyOtp` hash password via `bcrypt.genSalt(10)`, create the `Learner` (with auto-generated unique `username`) or `InstructorApplication` (`isVerified: true`), award daily login streak point, issue 7-day JWT + `HttpOnly` cookie (`201`), and redirect to dashboard.

#### How Password Reset & Account Deletion Differ
- **Password Reset** ([ForgotPassword.jsx](file:///c:/UpSkillR/Frontend/src/components/authentication/ForgotPassword.jsx), `forgotPassword`/`resetPassword`): User already exists in MongoDB, so `forgotPassword` stores `resetPasswordOtp` (10-min TTL) directly on their document, always responds with a generic HTTP `200` (anti-enumeration), sends an advisory email for OAuth-only accounts, and on `resetPassword` sets `passwordChangedAt = new Date()` + clears auth cookies so older JWTs become invalid.
- **Account Deletion** (`learnerController.js`, `LearnerSettingsView.jsx`): Behind `protect + requireLearner`, `requestDeleteAccountOtp` stores a learner-ID-bound OTP (5-min TTL). `verifyDeleteAccountOtp` **does not delete yet** — it consumes the OTP and returns a 15-minute single-use `deletionToken` (SHA-256 hashed in `deleteAccountAuthToken`), which `confirmDeleteAccount` atomically claims (`deleteAccountAuthUsed: false -> true`, `deletionStatus: 'pending_deletion'`) via `findOneAndUpdate` before executing `executePermanentDeletion`.

### E. Actual Source Code

**Snippet 1 — Stateless Signup Challenge Creation & Verification (`Backend/utils/statelessSignupOtp.js`, lines 80–92, 131–165, 277–326):**
```js
const computeRegistrationBinding = ({ fullName, email, password, role }) => {
  return crypto
    .createHmac('sha256', SIGNUP_OTP_SECRET)
    .update(JSON.stringify([email, fullName, password, role]))
    .digest('hex');
};

const computeOtpProof = ({ cid, otp, binding, iat, exp }) => {
  return crypto
    .createHmac('sha256', SIGNUP_OTP_SECRET)
    .update(`${cid}:${otp}:${binding}:${iat}:${exp}`)
    .digest('hex');
};
// ...
const createSignupOtpChallenge = ({ fullName, email, password, role }) => {
  pruneExpiredChallenges();
  const otpCode = crypto.randomInt(100000, 1000000).toString();
  const cid = crypto.randomUUID();
  const now = Date.now();
  const exp = now + OTP_TTL_MS;
  const resendAt = now + RESEND_COOLDOWN_MS;
  const binding = computeRegistrationBinding({ fullName, email, password, role });
  const otpProof = computeOtpProof({ cid, otp: otpCode, binding, iat: now, exp });
  const verificationToken = signTokenPayload({ v: 1, purpose: 'signup', cid, binding, iat: now, exp, resendAt, otpProof });
  challengeState.set(cid, { attempts: 0, used: false, retainUntil: now + CHALLENGE_TRACKER_RETENTION_MS });
  return { otpCode, challengeId: cid, verificationToken, expiresInSeconds: Math.floor(OTP_TTL_MS / 1000) };
};
```
And inside `verifySignupOtpChallenge` (lines 277–325):
```js
  const expectedBinding = computeRegistrationBinding({ fullName, email, password, role });
  if (!timingSafeEqualHex(decoded.binding, expectedBinding)) {
    return { valid: false, status: 400, message: 'Submitted registration details do not match the verification request.' };
  }
  if (!decoded.exp || now > decoded.exp) {
    return { valid: false, status: 400, isExpired: true, message: 'Verification code has expired. Please request a new code.' };
  }
  // ...
  if (!timingSafeEqualHex(decoded.otpProof, expectedOtpProof)) {
    state.attempts += 1;
    if (state.attempts >= MAX_OTP_ATTEMPTS) {
      state.used = true;
      return { valid: false, status: 429, attemptsLeft: 0, message: 'Too many incorrect attempts. Please request a new verification code.' };
    }
    return { valid: false, status: 400, attemptsLeft: Math.max(0, MAX_OTP_ATTEMPTS - state.attempts), message: 'Invalid verification code. Please check and try again.' };
  }
  state.used = true; // Consume synchronously to prevent concurrent replay
  return { valid: true, cid: decoded.cid };
```
- **Why it exists**: Unverified or bot signups **never pollute MongoDB** with abandoned unverified accounts, and `binding` guarantees an attacker cannot verify OTP for `victim@mail.com` and swap in a different email/password at `/verify-otp`. Setting `state.used = true` synchronously prevents race-condition double submissions.
- **If removed**: Fake signups could squat emails in MongoDB, locking real owners out, or a single OTP could be replayed concurrently.

**Snippet 2 — Account Deletion OTP Binding & Single-Use Token (`Backend/services/accountDeletionService.js:77-82` & `Backend/controller/learnerController.js:1139-1184`):**
```js
// accountDeletionService.js
const hashDeleteOtp = (otp, learnerId) => {
  const secret = process.env.RESET_TOKEN_SECRET || process.env.JWT_SECRET || 'upskillr_deletion_secret_2026';
  return crypto.createHmac('sha256', secret)
    .update(`ACCOUNT_DELETION:${String(learnerId)}:${String(otp).trim()}`)
    .digest('hex');
};
```
- **Why it exists**: Binds the deletion OTP strictly to `ACCOUNT_DELETION` and the authenticated `learnerId`, then swaps the verified OTP for a 32-byte random `deletionToken` (SHA-256 hashed in MongoDB) before irreversible deletion begins.

### F. Technical Terms Used
- **CSPRNG (`crypto.randomInt`)**: Cryptographically secure random number generator suitable for security secrets/OTPs.
- **Stateless Challenge Token**: Signed payload (`verificationToken`) carrying hashed binding + OTP proof without DB persistence.
- **Registration Binding**: HMAC over `[email, fullName, password, role]` tying an OTP strictly to the exact signup inputs.
- **Anti-Enumeration**: Returning an identical `200` message on `/forgot-password` whether or not an email exists in MongoDB.
- **Single-Use Replay Guard**: `state.used = true` (signup), `resetPasswordOtp = null` (reset), and `deleteAccountAuthUsed: false -> true` (deletion).

### G. Example Scenario
Rahul fills out `/signup`. Express confirms `rahul@example.com` isn't taken, generates `482913` via `crypto.randomInt`, stores **nothing** in MongoDB, emails `482913`, and gives React the signed `verificationToken`. If Rahul mistypes the code 5 times, `state.attempts >= 5` locks `cid` with HTTP `429`. When he enters `482913` within 30 seconds, Express checks the HMAC proof, marks `cid` used, hashes his password with `bcryptjs`, creates his `Learner` document (`username: 'rahul'`, `isVerified: true`), sets the JWT cookie, and sends him straight to `/learner/dashboard`.

### H. Professor's Viva Questions
1. **Why doesn't UpSkillR save the user to MongoDB with `isVerified: false` on `/signup` before OTP verification?**
   Because unverified spam/abandoned signups would occupy real users' email addresses in `learners` and leak unverified accounts into DB queries. Our stateless signed challenge creates the MongoDB document **only after** the user proves email ownership via OTP.
2. **How do you prevent an attacker from brute-forcing a 6-digit OTP?**
   Three layers: (1) Short TTL (`30s` signup, `5m` deletion, `10m` reset), (2) Hard **5-attempt lockout** per challenge, and (3) IP + email sliding-window rate limiters returning `429` with `Retry-After`.
3. **Why use `crypto.timingSafeEqual` instead of `===` when checking OTP hashes?**
   Normal string `===` stops at the first mismatching character, subtly leaking timing differences; `timingSafeEqual` compares equal-length buffers in constant time.
4. **How is Signup OTP different from Forgot-Password OTP in your codebase?**
   Signup OTP uses a stateless signed `verificationToken` + in-memory `challengeState` (30s TTL) because no user exists in MongoDB yet. Forgot-Password OTP stores an HMAC hash directly in the user's MongoDB document (`resetPasswordOtp`, 10m TTL), supports anti-enumeration, sets `passwordChangedAt`, and clears existing cookies on reset.

### I. Limitations & Possible Improvements
- **In-memory signup `challengeState` (`statelessSignupOtp.js:15`)**: If the backend restarts or scales horizontally across multiple Node instances within 30s, active signup challenges lose attempt tracking (though Redis would share it cleanly).
- **Development OTP exposure in `learnerController.js:1004–1006`**: Account deletion returns `devOtp` in JSON if `!emailDelivered || NODE_ENV !== 'production'`. In production, returning `devOtp` on SMTP failure must be disabled (`!emailDelivered` branch should only run in non-production!).
- **Plaintext fallback in `resetPassword` (`authController.js:1314–1316`)**: Checks `user.resetPasswordOtp === cleanOtp` for backwards compatibility with legacy rows; once migrated, hashed-only verification is stricter.

---

## Topic 7: Video Streaming & Media Delivery

### A. Concept Name
**Adaptive Bitrate HTTP Live Streaming (HLS / `.m3u8` via Mux CDN + `hls.js`) with Cloudinary/Express MP4 Fallback & Anti-Skip Interval Tracking**

### B. Concept Description
- **Downloading vs. Streaming**: Downloading waits for (or fetches) an entire video file cleanly into storage; **streaming** sends small media slices continuously so playback starts immediately and jumping to 20:00 only fetches data around 20:00.
- **HTTP Range Requests (`Range` / `206 Partial Content` / `Content-Range`)**: For plain `.mp4` files, a browser sends `Range: bytes=1048576-2097151`, and the media server replies with **`206 Partial Content`** and `Content-Range: bytes 1048576-2097151/50000000`, enabling instant seeking without downloading the whole MP4.
- **Adaptive Bitrate Streaming (ABR) — HLS (`.m3u8`) vs. DASH**: Splits a video into tiny **2–10 second `.ts`/`.m4s` segments** at multiple resolutions (e.g. 360p, 720p, 1080p) indexed by an `.m3u8` manifest playlist. `hls.js` measures network speed and player dimensions (`capLevelToPlayerSize: true`) to automatically step quality up or down without buffering stalls. *(UpSkillR uses **HLS** via Mux; **DASH** `.mpd` is **not** used.)*

### C. Our Implementation in UpSkillR
> **Crucial Architecture Fact**: UpSkillR's Express backend **does NOT implement a custom HTTP `206 Partial Content` / `Content-Range` video streaming route**. Instead, video transcoding, HLS chunking, and byte-range serving are offloaded externally (with `express.static` handling local fallback files):
- **Primary Video Provider — Mux** ([mediaController.js](file:///c:/UpSkillR/Backend/controller/mediaController.js#L302-L613), `MUX_TOKEN_ID`, `MUX_TOKEN_SECRET`): Direct browser `PUT` upload → Mux transcodes into ABR HLS (`https://stream.mux.com/<playbackId>.m3u8`) + MP4 fallback (`capped-1080p.mp4`) + thumbnail (`image.mux.com`).
- **Secondary Fallback — Cloudinary Video → Local Disk** ([courseContentController.js](file:///c:/UpSkillR/Backend/controller/courseContentController.js#L1815-L1873)): `POST /api/courses/:courseId/curriculum/upload/video` (`multer.memoryStorage()`, `500MB` cap) uploads to Cloudinary `/video/upload` (`upskillr_course_videos`), falling back to `Backend/uploads/videos/` served by Express `express.static` (`server.js:38`), where Express's built-in `send` module handles HTTP `Range`/`206` automatically.
- **Frontend Player & Playback**: [VideoLesson.jsx](file:///c:/UpSkillR/Frontend/src/pages/CourseWorkspace/components/VideoLesson.jsx) (1,206 lines) uses **`hls.js` (`^1.7.4`)** for browsers with MSE, native `<video src>` HLS for Safari (`canPlayType('application/vnd.apple.mpegurl')`), or direct MP4 `<video src>` for Cloudinary/local/fallback URLs.
- **Access Control & Anti-Skip Rule**:
  - Public course APIs ([courseController.js:373-476](file:///c:/UpSkillR/Backend/controller/courseController.js#L373)) strip all curriculum items, Mux IDs, and video URLs.
  - `GET /api/courses/:courseId/learning` requires `protect`, `requireLearner`, and verified `Enrolment` (`403 NOT_ENROLLED` otherwise).
  - Watch progress syncs every `4000ms` (plus `pause`/`beforeunload`) to `POST /api/courses/:courseId/lessons/:lessonId/watch-progress`, storing merged watched intervals in `Enrolment.videoWatchData` and enforcing **>= 80% watched** (`400` rejection in `updateLessonProgress`) plus scrubber forward-seek clamping (`🔒 Unwatched`).

### D. Complete Execution Flow (Instructor Upload → Learner Playback)
1. **Instructor Upload (`DedicatedVideoUpload.jsx` / `DedicatedVideoEditor.jsx` / `DeviceFileUploader.jsx`)**:
   - React calls `POST /api/media/upload-credentials` (`{ type: 'video' }`).
   - `getUploadCredentials` requests a direct-upload URL from `https://api.mux.com/video/v1/uploads` (`playback_policy: ['public']`, `mp4_support: 'capped-1080p'`).
   - Browser `PUT`s raw video directly to Mux, then polls `GET /api/media/mux-upload/:uploadId` (or falls back to `POST .../curriculum/upload/video` → Cloudinary / local disk if Mux fails/is unconfigured).
   - Once `asset.status === 'ready'` (or updated via `POST /api/media/mux-webhook` or manual sync `GET /api/media/mux-asset/:assetId`), MongoDB stores `muxAssetId`, `muxPlaybackId`, `videoUrl`, `duration`, and `status` in `Course.modules[].lessons[].items[].video`.
2. **Learner Playback (`CourseWorkspacePage.jsx` → `VideoLesson.jsx`)**:
   - Workspace fetches `GET /api/courses/:courseId/learning` (backend verifies `Enrolment`).
   - `VideoLesson.jsx` resolves `primaryStreamUrl = https://stream.mux.com/${muxPlaybackId}.m3u8` and `fallbackMp4Url = .../capped-1080p.mp4` (or normalizes Cloudinary URLs).
   - `Hls.isSupported()` initializes `new Hls({ enableWorker: true, lowLatencyMode: true, backBufferLength: 90, capLevelToPlayerSize: true, autoStartLoad: true })`, loads `.m3u8`, and attaches to `<video>`. On Safari, `.m3u8` plays natively; for Cloudinary/local MP4, `<video src>` triggers CDN/Express `206 Partial Content` range requests.
   - `hls.js` auto-recovers `NETWORK_ERROR` (`startLoad`) / `MEDIA_ERROR` (`recoverMediaError`), or switches to `capped-1080p.mp4` via `setUsingFallbackMp4(true)` on fatal error.
   - Player controls provide Play/Pause (`Space`/`k`), scrub bar with unwatched seek lock (`ArrowLeft`/`j`, `ArrowRight`/`l`), speed (`0.5x`–`2x`), volume/mute (`M`), fullscreen (`F`), buffer progress bar, and instructor Markdown lesson notes.

### E. Actual Source Code

**Snippet 1 — Mux Direct Upload Credentials (`Backend/controller/mediaController.js`, lines 320–347):**
```js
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
            auth: { username: tokenId, password: tokenSecret },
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
```
- **Why it exists**: Large videos (up to 2GB) upload directly from the instructor's browser straight to Mux servers instead of saturating Express RAM/bandwidth, while requesting HLS + capped-1080p MP4 outputs.

**Snippet 2 — Adaptive HLS Playback, Safari Support & MP4 Fallback (`Frontend/src/pages/CourseWorkspace/components/VideoLesson.jsx`, lines 79–91, 440–492):**
```jsx
  if (muxPlaybackId) {
    provider = 'mux';
    primaryStreamUrl = `https://stream.mux.com/${muxPlaybackId}.m3u8`;
    fallbackMp4Url = `https://stream.mux.com/${muxPlaybackId}/capped-1080p.mp4`;
  } else if (cleanRawUrl.includes('cloudinary.com')) { ... }
// ...
    const isHlsStream = activeSource.includes('.m3u8') && !usingFallbackMp4;

    if (isHlsStream && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: true,
        backBufferLength: 90,
        capLevelToPlayerSize: true,
        autoStartLoad: true
      });
      hlsInstanceRef.current = hls;
      hls.loadSource(activeSource);
      hls.attachMedia(videoEl);
      hls.on(Hls.Events.MANIFEST_PARSED, () => { setIsLoading(false); setHasError(false); });
      hls.on(Hls.Events.ERROR, (event, data) => {
        if (data.fatal) {
          switch (data.type) {
            case Hls.ErrorTypes.NETWORK_ERROR: hls.startLoad(); break;
            case Hls.ErrorTypes.MEDIA_ERROR: hls.recoverMediaError(); break;
            default:
              hls.destroy();
              if (fallbackMp4Url && !usingFallbackMp4) setUsingFallbackMp4(true);
              else { setHasError(true); }
              break;
          }
        }
      });
    } else if (isHlsStream && videoEl.canPlayType('application/vnd.apple.mpegurl')) {
      videoEl.src = activeSource; videoEl.load();
    } else {
      videoEl.src = activeSource; videoEl.load();
    }
```
- **Why it exists**: Chromium/Firefox desktop browsers don't natively decode `.m3u8` in `<video>`, so `hls.js` uses Media Source Extensions (MSE) in a background Web Worker (`enableWorker: true`) and adapts bitrate to player size (`capLevelToPlayerSize: true`); Safari uses native Apple HLS; non-HLS MP4s play via standard progressive byte-range `<video>`.

**Snippet 3 — Anti-Skip Interval Sync (`VideoLesson.jsx`, lines 200–264):**
- Merges `[start, end]` watched intervals client-side and `POST`s `{ duration, currentTime, intervals }` every 4s to `/api/courses/:courseId/lessons/:lessonId/watch-progress`, where `courseController.updateVideoWatchProgress` validates intervals server-side against elapsed time and unlocks lesson completion at `>= 80%`.

### F. Technical Terms Used
- **HLS (HTTP Live Streaming / `.m3u8`)**: Apple streaming protocol using text manifests + segmented video chunks for adaptive quality.
- **ABR (Adaptive Bitrate)**: Switching segment resolution dynamically based on bandwidth and viewport size (`capLevelToPlayerSize`).
- **MSE (`hls.js`)**: Browser Media Source Extensions API letting JS feed video chunks into `<video>`.
- **Mux Direct Upload**: Presigned upload URL allowing direct client-to-Mux transfer bypassing Node memory.
- **HTTP `206 Partial Content`**: Byte-range response header (`Range` / `Content-Range`) used automatically by Mux/Cloudinary CDNs and `express.static` for MP4 seeking.

### G. Example Scenario
An instructor uploads a `1.2 GB` `.mp4` lesson. Express generates a Mux Direct Upload URL; Chrome `PUT`s the file directly to Mux. Mux transcodes it into multi-resolution HLS segments and sets `muxPlaybackId`. Later, an enrolled learner opens the lesson: `getEnrolledCourseLearning` verifies `Enrolment`, `VideoLesson.jsx` loads `https://stream.mux.com/<id>.m3u8` via `hls.js` at 720p/1080p matching screen size, blocks forward scrubbing past watched segments (`🔒 Unwatched`), and unlocks lesson completion once `watchPercentage >= 80`.

### H. Professor's Viva Questions
1. **Did you write an HTTP `206 Partial Content` `Range` handler in Express?**
   **No** — and we shouldn't claim we did. Express has no custom `206` video route. Mux delivers segmented HLS `.m3u8` over its CDN (or `capped-1080p.mp4` via CDN range requests), Cloudinary CDN handles range requests for Cloudinary videos, and Express's built-in `express.static` (`send`) handles range requests for local `/uploads/videos/` files.
2. **How do you play `.m3u8` HLS streams in Chrome/Edge if `<video src="...m3u8">` only works natively in Safari?**
   Using **`hls.js`** (`^1.7.4`), which detects `Hls.isSupported()`, parses `.m3u8` playlists in a Web Worker, fetches `.ts`/`.m4s` chunks, and appends them via browser Media Source Extensions (MSE), while falling back to `canPlayType('application/vnd.apple.mpegurl')` on Safari and `capped-1080p.mp4` on fatal errors.
3. **How do you prevent learners from dragging the progress bar to the end to unfairly earn certificates?**
   `VideoLesson.jsx` clamps scrubbing to `maxWatchedTimeRef` until `isCompleted`, merges unique contiguous intervals (`watchedIntervalsRef`), syncs to `/watch-progress`, and backend `updateLessonProgress` rejects completion with `400` unless `watchPercentage >= 80`.

### I. Limitations & Possible Improvements
- **Public playback URLs (`playback_policy: ['public']`)**: `getEnrolledCourseLearning` blocks unenrolled learners from seeing the URL, *but* once a `stream.mux.com/<id>.m3u8` or Cloudinary URL is retrieved, anyone with the raw URL can play it without a token. Mux Signed Playback (`playback_policy: ['signed']` + JWT playback tokens) would secure raw streams.
- **Unauthenticated Mux Webhook** (`mediaRoutes.js:14`, `mediaController.js:574`): `POST /api/media/mux-webhook` does not verify Mux's `mux-signature` header (`MUX_WEBHOOK_SECRET`), and won't match courses where polling timed out early and saved `uploadId` instead of `assetId`.
- **No manual resolution picker in `VideoLesson.jsx`**: Quality relies on `hls.js` automatic ABR (plus `DedicatedVideoEditor.jsx:896–932` calls undefined `handleQualityChange`/`handleSpeedChange` handlers in its preview UI).
- **Large in-memory fallback**: `courseRoutes.js:56–68` uses `multer.memoryStorage()` up to `500MB` if Mux fails.

---

## Topic 8: Non-Functional Requirements (NFR)

> **Engineer's Rule:** Using a technology does *not* automatically satisfy an NFR. Below is an honest, code-verified evaluation of **what UpSkillR implements** vs. **real architectural limitations** across all 10 categories.

### 1. Security
- **Implemented**:
  - `bcryptjs` (`^2.4.3`, cost `10`) password hashing; `jsonwebtoken` 7-day JWTs verified on **every request** alongside MongoDB existence, `pending_deletion`, and `passwordChangedAt` checks (`authMiddleware.js`).
  - RBAC guards (`requireAdmin`, `requireLearner`, `requireSubmittedInstructor` blocking paused/unapproved accounts) + IDOR ownership middleware (`ownershipMiddleware.js`: `verifyCourseOwnership`, `verifyLessonBelongsToCourse`, etc.) + answer-key sanitization (`sanitizeCourseForLearner`).
  - Cryptographic OTPs (`crypto.randomInt`), keyed HMAC-SHA256 hashing, `timingSafeEqual`, anti-enumeration generic `/forgot-password` responses, HMAC-signed OAuth `state`, sliding-window OTP rate limiters (`429` + `Retry-After`), `Cache-Control: no-store`, `etag: false`, and Multer MIME/size caps.
- **Limitations / Gaps**:
  - **Permissive CORS** (`server.js:23–30`): `else return callback(null, true)` allows *any* origin with `credentials: true`.
  - **Missing middleware**: No `helmet` security headers, no global `express-rate-limit` on `/login` or uploads, no `express-mongo-sanitize`, no `cookie-parser`, and rate limiters allow non-prod bypass via `x-test-suite: 'true'`.
  - **Hardcoded JWT/HMAC fallback secrets**, plaintext `!==` env comparison for admin password (`authController.js:811`), `secure: false` on OAuth callback cookies, unauthenticated `/preview-proxy` (`instructorApplicationRoutes.js:66`) & `/mux-webhook`, `50mb` JSON body limit (`server.js:34`), and missing `javascript:` URI filtering on Markdown links in `MarkdownRenderer.jsx` / `MarkdownEditor.jsx`.

### 2. Performance
- **Implemented**: **42** Mongoose `.index()` definitions across models, **181** `.lean()` read optimizations, **54** `Promise.all` parallel queries, server-side `.skip()`/`.limit()` pagination (`rankingUtils.js`, `adminController.js`), 15s TTL `courseCache` (`courseController.js:26`), Web-Worker ABR `hls.js` (`capLevelToPlayerSize: true`), `sharp` native image processing, `React.lazy` on Admin/Instructor dashboards, **215** memoization hooks (`useMemo`/`useCallback`/`memo`), and a 300ms loader threshold (`NavigationLoadingContext.jsx`).
- **Limitations / Gaps**: No `compression` (gzip/brotli) middleware in Express; `Socket.IO` is not used—notification/contest updates rely on `setInterval` polling (`NotificationBell.jsx` polls every 30s without `visibilityState` pause, though dashboard/course components do listen to `visibilitychange`); `courseCache` is process-local RAM; default Vite config has no custom `manualChunks` splitting (`App.jsx` statically imports most pages).

### 3. Scalability
- **Implemented**: Stateless JWT request authentication, stateless signup OTP verification (`statelessSignupOtp.js`), media/video offloading to **Mux** and **Cloudinary** CDNs (via direct upload signatures + `memoryStorage`), and indexed MongoDB Atlas collections.
- **Limitations / Gaps**: **Single-instance in-memory state** prevents clean horizontal multi-node scaling—rate-limit `Map`s, `challengeState`, `processedOAuthCodes`, `courseCache`, and the 6-hour `inactivityService` `setInterval` all live inside one Node process rather than Redis / distributed job locks.

### 4. Reliability & Availability
- **Implemented**: Non-blocking startup listener + `/health` probe (`server.js:53`), idempotent startup migrations (`runDbMigration`), resilient `DeletionJob` account-deletion pipeline (5m lock, 3× Cloudinary retry with backoff, resumable `retryDeletionJob`, 30d TTL index), atomic inactivity state updates gated by email confirmation, OAuth in-flight deduplication, `forgotPassword` rollback on SMTP failure, HLS network/media auto-recovery + MP4 fallback, and a 10s `NavigationLoadingContext` failsafe timer.
- **Limitations / Gaps**: **No `process.on('unhandledRejection' / 'uncaughtException' / 'SIGTERM')`** crash/graceful-shutdown handlers in `Backend/`, and **no React `ErrorBoundary`** in `Frontend/src/` (an unhandled component render error blanks the React root).

### 5. Maintainability
- **Implemented**: Clean MVC + Domain Services (`routes/` → `middleware/` → `controller/` → `services/` → `model/` → `utils/`), centralized shared logic (`rankingUtils.js` 5-level sequential ranking across quizzes/assessments/contests, `usernameGenerator.js`), domain-grouped React components (`learner/`, `instructor/`, `common/`), and global CSS tokens (`index.css`).
- **Limitations / Gaps**: Several large monolith files (`courseController.js` 4,629 lines, `authController.js` 2,614 lines, `AdminDashboard.css` 3,017 lines), manual regex SPA routing inside `App.jsx` (`832` lines) instead of `react-router-dom`, duplicate Markdown parsers, plain JS/JSX (no TypeScript), and no `npm test` script in `package.json`.

### 6. Usability
- **Implemented**: Global deduplicated `ToastContext` notifications, flicker-free Light/Dark `ThemeContext` (pre-paint inline `<script>` in `index.html` + cross-tab `storage` sync), `NavigationLoadingContext` feedback, granular validation/cooldown/attempt countdown messages, empty states, `NotFound` fallback, and pagination/filters.
- **Limitations / Gaps**: Manual `history.pushState` lacks automatic scroll-position restoration across all transitions.

### 7. Responsiveness
- **Implemented**: Documented `AGENTS.md` standard (`max-width: 1440px`, Desktop `>= 1024px` / `32px`, Tablet `768–1023px` / `24px`, Mobile `< 768px` / `16px`), reflected in `index.css:621–639`, `LearnerDashboard.css`, `HeroSection.css`, `CourseWorkspacePage.css`, and `AdminDashboard.css`, backed by **185 `@media` rules**, **38 `clamp()`** fluid styles, and **79 `minmax()`** grids.
- **Limitations / Gaps**: `index.css:464` retains `overflow-x: hidden` on `body`, `CourseWorkspacePage.css` locks `height: 100vh; overflow: hidden` on desktop, and a few CSS files use `1024px`/`768px`/`640px` thresholds slightly differing from `1023px`/`767px`.

### 8. Data Integrity
- **Implemented**: Strict schema enums & `immutable: true` roles; compound unique indexes on `Enrolment`, `Certificate`, `CourseReview`, `ContestResult`, `PointTransaction`; partial unique indexes in `Bookmark.js:139–152` (unique folder names with case-insensitive collation + strictly 1 bookmark per learner/resource regardless of `folderId`); atomic `$inc`/`$addToSet` & `E11000` race handling (`usernameGenerator.js`, `pointsService.js`); and `mongoose.startSession()` + `withTransaction()` across 12 collections during account deletion + post-delete orphan count checks.
- **Limitations / Gaps**: `runInTransaction()` falls back to non-transactional execution on standalone (non-replica-set) MongoDB; `Course.prerequisites` and `Enrolment`/`ContestResult` `answers` use `Schema.Types.Mixed`; a few point mutations use `.save()` instead of `$inc`.

### 9. Error Handling
- **Implemented**: Global Express JSON error middleware (`server.js:58–65`), consistent controller `try/catch` blocks returning `{ success: false, message }` with semantic HTTP codes (`400/401/403/404/410/429/500/502`), global `window.fetch` `401` interceptor (`App.jsx:218`), and HLS error/MP4 recovery UI (`VideoLesson.jsx`).
- **Limitations / Gaps**: `server.js:63` and `mediaController.js:391, 611` echo raw `err.message` in `500` responses; no React `ErrorBoundary`; several `catch (e) {}` blocks silently ignore non-JSON parse errors.

### 10. Accessibility
- **Implemented**: **543** `aria-*` attributes and **197** `role=` attributes (`ToastContext` uses `aria-live="assertive"` + `role="alert"`; `CourseCard` has `tabIndex={0}` + `Enter`/`Space` handling), semantic landmarks (`<main>`, `<nav>`, `<header>`, `<footer>`), **88** `:focus-visible` styles (`index.css:544–553`), **46** keyboard handlers (`Escape` dismissal, video shortcuts), `@media (prefers-reduced-motion: reduce)` (`index.css:516–541`), `color-scheme` dark/light integration, and `.btn { min-height: 44px }` (`229` `44px` rules).
- **Limitations / Gaps**: Secondary toolbar/tab controls (`28px` `.btn-collapse-sidebar`, `34px` workspace tabs & admin page buttons, `40px` workspace icon buttons) fall under the `44px` target guideline; no "Skip to main content" link; custom modals lack universal programmatic focus trapping.

---

## Part 4: Final Study Material & Architecture Pack

### 1. Complete Architecture Overview

UpSkillR follows a **Decoupled Three-Tier Client-Server + Cloud-Service Architecture**:
- **Presentation Tier (`Frontend/`, React 19 + Vite)**: Runs as a Single Page Application (`App.jsx` custom router), manages per-tab auth state in `sessionStorage` alongside browser-managed `HttpOnly` cookies, renders adaptive HLS streams via `hls.js`, and triggers secure same-origin `Blob` downloads.
- **Application & Security Tier (`Backend/`, Node.js + Express 5)**: Exposes domain REST endpoints (`/api/auth`, `/api/courses`, `/api/learners`, `/api/media`, `/api/certificates`, `/api/admin`, `/api/issues`, `/api/admin/contests`), enforces JWT + MongoDB liveness validation (`protect`), RBAC/ownership checks, stateless & stateful HMAC-OTP verification, Sharp/QR certificate generation, and `nodemailer` transactional emailing.
- **Data & Cloud External Tier**:
  - **MongoDB Atlas (`UpSkillr`)** via Mongoose (`25` schemas): stores users, courses, curriculum structure, enrolments, watch progress, attempts, contest results, bookmarks/notes, notifications, certificates, and deletion jobs.
  - **Cloudinary**: stores profile avatars, course thumbnails, resumes, certification PDFs, curriculum materials, video fallbacks, and generated PNG certificates via direct SHA-1 signed REST HTTP calls.
  - **Mux**: handles browser direct uploads (`PUT`), multi-bitrate transcoding, and global HLS (`.m3u8`) + MP4 delivery.
  - **Google & GitHub OAuth 2.0**: verify external identities via Authorization Code flow.
  - **Gmail SMTP (`smtp.gmail.com:465`)**: delivers OTPs and instructor lifecycle notifications.

#### System Architecture Diagram

```mermaid
flowchart TB
    Browser["React 19 SPA (Vite + sessionStorage + hls.js)"]
    Express["Express 5 API Server (JWT protect + RBAC + Ownership + Multer RAM)"]
    Mongo[("MongoDB Atlas (UpSkillr, 25 Collections)")]
    OAuth["Google & GitHub OAuth 2.0"]
    Gmail["Gmail SMTP (port 465 SSL via Nodemailer)"]
    Cloudinary["Cloudinary CDN (Images, PDFs, Certificates, Fallback Video)"]
    Mux["Mux Video Platform (Direct Upload & ABR HLS CDN)"]

    Browser <-->|"REST JSON + Bearer JWT / HttpOnly Cookie"| Express
    Browser -->|"Top-level Redirect (OAuth Login/Signup)"| OAuth
    OAuth -->|"Callback ?code & HMAC state"| Express
    Express <-->|"Token Exchange & UserInfo"| OAuth
    Express <-->|"Mongoose ODM (.lean / Transactions / Indexes)"| Mongo
    Express -->|"Pooled IPv4 TLS (OTPs & Alerts)"| Gmail
    Express -->|"SHA-1 Signed REST Upload / Destroy / Download"| Cloudinary
    Express -->|"Basic Auth Direct Upload URL & Status Poll"| Mux
    Browser -->|"Direct Video PUT Upload & .m3u8 Segment Stream"| Mux
    Browser <-->|"Direct Image Load / Public Media"| Cloudinary
```

#### Flow 1: OAuth + JWT Authentication Flow

```mermaid
sequenceDiagram
    participant U as Browser (React)
    participant E as Express (authController)
    participant P as Google / GitHub OAuth
    participant DB as MongoDB

    U->>E: GET /api/auth/google?action=signup&role=learner
    E->>E: Sign HMAC state {role, action, nonce, timestamp}
    E-->>U: 302 Redirect to OAuth Authorize URL
    U->>P: User consents on Provider
    P-->>U: 302 Callback ?code=...&state=...
    E->>E: Check dedup map + verifyOAuthState(state)
    E->>P: POST token exchange (code + client_secret)
    P-->>E: access_token
    E->>P: GET user profile (and /user/emails for GitHub)
    E->>DB: Lookup by providerId or {email, authProvider}
    E->>DB: Create verified Learner/InstructorApplication or verify login
    E-->>U: Set HttpOnly token cookie + 302 /dashboard
    U->>E: GET /api/auth/me (credentials: include)
    E->>DB: protect() checks JWT + DB doc exists + passwordChangedAt
    E-->>U: 200 {user, token} -> stored in sessionStorage
```

#### Flow 2: Cloudinary Media Upload & Certificate PDF Download Flow

```mermaid
sequenceDiagram
    participant U as Browser (React)
    participant E as Express (Controller + Multer/Sharp)
    participant C as Cloudinary CDN
    participant DB as MongoDB

    Note over U,DB: Upload Flow (Avatar / Thumbnail / PDF)
    U->>E: POST upload (FormData + Bearer JWT)
    E->>E: multer.memoryStorage() validates MIME & size in RAM
    E->>C: POST SHA-1 signed multipart upload (/auto/upload)
    C-->>E: {secure_url, public_id}
    E->>C: destroy previous public_id (if replacing)
    E->>DB: Save secure_url & public_id
    E-->>U: 200 OK {url}

    Note over U,DB: Certificate PDF Download Flow
    U->>E: GET /api/certificates/:id/download (Bearer JWT)
    E->>DB: protect() + requireLearner + verify cert.learnerId === req.user.id
    E->>C: Fetch PNG via HTTPS (or signed /download fallback)
    E->>E: Sharp RGB + zlib -> build %PDF-1.4 binary
    E-->>U: 200 application/pdf + Content-Disposition: attachment
    U->>U: Blob -> URL.createObjectURL -> hidden <a download> click
```

#### Flow 3: Stateless Signup OTP & Transactional Email Flow

```mermaid
flowchart LR
    A["User submits Signup Form"] --> B["POST /api/auth/signup validates input & DB email uniqueness"]
    B --> C["statelessSignupOtp creates crypto.randomInt OTP + signed verificationToken"]
    C --> D["Gmail SMTP sends 6-digit OTP email (await)"]
    D --> E["User enters 6-digit OTP within 30s (<= 5 attempts)"]
    E --> F["POST /api/auth/verify-otp checks binding + exp + timingSafeEqualHex"]
    F --> G["bcryptjs hashes password -> MongoDB creates verified account -> JWT issued"]
```

#### Flow 4: Video Upload & Adaptive HLS Streaming Flow

```mermaid
flowchart TD
    I["Instructor selects video (< 2GB)"] --> C1["POST /api/media/upload-credentials {type: 'video'}"]
    C1 -->|"MUX keys present"| M1["Browser PUT direct to Mux uploadUrl + polls /mux-upload/:id"]
    C1 -->|"MUX unavailable"| F1["POST /api/courses/:id/curriculum/upload/video -> Cloudinary / Local Disk"]
    M1 --> S["Save muxPlaybackId & muxAssetId in Course item"]
    F1 --> S
    L["Enrolled Learner opens lesson"] --> G["GET /api/courses/:courseId/learning verifies Enrolment"]
    G --> V["VideoLesson.jsx resolves .m3u8 + capped-1080p.mp4"]
    V -->|"MSE Supported"| H["hls.js (Web Worker + capLevelToPlayerSize)"]
    V -->|"Safari / Direct MP4"| N["Native <video src> (CDN / express.static Range 206)"]
    V -->|"Every 4s"| W["POST /watch-progress -> anti-skip 80% completion gate"]
```

---

### 2. Technology and Library Reference

| Technology / Library | Purpose | Where We Use It |
|---|---|---|
| **Express (`^5.2.1`)** | HTTP routing, JSON parsing, middleware pipeline, static file fallback | [Backend/server.js](file:///c:/UpSkillR/Backend/server.js), `Backend/routes/*.js` |
| **Mongoose (`^9.9.1`)** | MongoDB ODM schemas, unique/partial/TTL indexes, transactions, `.lean()` | `Backend/model/*.js` (25 models), `Backend/services/`, `Backend/controller/` |
| **Axios (`^1.19.0`)** | Server-side HTTP client for Google/GitHub OAuth, Cloudinary REST, Mux REST, Proxy fetch | [authController.js](file:///c:/UpSkillR/Backend/controller/authController.js), [mediaController.js](file:///c:/UpSkillR/Backend/controller/mediaController.js), [documentProxyHelper.js](file:///c:/UpSkillR/Backend/utils/documentProxyHelper.js) |
| **jsonwebtoken (`^9.0.2`)** | Signing and verifying 7-day `HS256` access tokens | [authController.js](file:///c:/UpSkillR/Backend/controller/authController.js), [authMiddleware.js](file:///c:/UpSkillR/Backend/middleware/authMiddleware.js) |
| **bcryptjs (`^2.4.3`)** | Salted password hashing (cost 10) and verification | [authController.js](file:///c:/UpSkillR/Backend/controller/authController.js), [learnerController.js](file:///c:/UpSkillR/Backend/controller/learnerController.js) |
| **Node `crypto` (Built-in)** | `randomInt` OTPs, HMAC-SHA256 state/OTPs, SHA-1 Cloudinary signatures, `timingSafeEqual` | `authController.js`, `statelessSignupOtp.js`, `accountDeletionService.js`, `mediaController.js`, `documentProxyHelper.js` |
| **Nodemailer (`^9.0.5`)** | Pooled Gmail SSL/TLS SMTP transport (`smtp.gmail.com:465`, IPv4) | [emailService.js](file:///c:/UpSkillR/Backend/services/emailService.js), `authController.js`, `accountDeletionService.js` |
| **Multer (`^2.2.0`)** | In-memory multipart file parsing (`memoryStorage`), MIME filter, size limits | [authRoutes.js](file:///c:/UpSkillR/Backend/routes/authRoutes.js), [courseRoutes.js](file:///c:/UpSkillR/Backend/routes/courseRoutes.js), [instructorApplicationRoutes.js](file:///c:/UpSkillR/Backend/routes/instructorApplicationRoutes.js) |
| **Sharp (`^0.35.5`)** | Raster image compositing (certificate PNG) & raw RGB extraction for PDF conversion | [certificateService.js](file:///c:/UpSkillR/Backend/services/certificateService.js), [certificatePdf.js](file:///c:/UpSkillR/Backend/utils/certificatePdf.js) |
| **QRCode (`^1.5.4`)** | Generates verification QR image buffer embedded on certificates | [certificateService.js](file:///c:/UpSkillR/Backend/services/certificateService.js) |
| **Node `zlib` (Built-in)** | `/FlateDecode` compression inside generated `%PDF-1.4` binary streams | [certificatePdf.js](file:///c:/UpSkillR/Backend/utils/certificatePdf.js) |
| **CORS (`^2.8.6`)** | Cross-origin credentials and exposing `Content-Disposition` header | [Backend/server.js](file:///c:/UpSkillR/Backend/server.js) |
| **React (`^19.2.8`) & Vite (`^8.2.0`)** | SPA UI rendering, context state, lazy-loaded dashboards, bundler | `Frontend/src/`, [Frontend/vite.config.js](file:///c:/UpSkillR/Frontend/vite.config.js) |
| **hls.js (`^1.7.4`)** | Client-side Adaptive Bitrate HLS (`.m3u8`) playback via MSE Web Worker | [VideoLesson.jsx](file:///c:/UpSkillR/Frontend/src/pages/CourseWorkspace/components/VideoLesson.jsx), [DedicatedVideoEditor.jsx](file:///c:/UpSkillR/Frontend/src/components/instructor/courses/CourseManager/CourseModules/DedicatedEditor/DedicatedVideoEditor.jsx) |
| **Lucide React (`^1.31.0`)** | UI vector icons across dashboards, player, modals, and auth forms | `Frontend/src/components/`, `Frontend/src/pages/` |
| **libphonenumber-js (`^1.13.12`)** | International phone formatting and validation on profiles/applications | `Frontend/src/` & `Backend/` |

---

### 3. Important Code Reference

| Feature | Important File | Function / Component | Responsibility |
|---|---|---|---|
| **OAuth 2.0** | `Backend/controller/authController.js` | `generateOAuthState` / `verifyOAuthState` | Signs & verifies HMAC-SHA256 `state` (`nonce`, 15m TTL) |
| **OAuth 2.0** | `Backend/controller/authController.js` | `googleOAuthRedirect` / `googleOAuthCallback` | Google code exchange, dedup cache, user lookup/creation, cookie set |
| **OAuth 2.0** | `Backend/controller/authController.js` | `githubOAuthRedirect` / `githubOAuthCallback` | GitHub code exchange + `/user/emails` fallback, cookie set |
| **OAuth 2.0** | `Frontend/src/components/authentication/login.jsx` | `handleGoogleOAuth` / `handleGithubOAuth` | Initiates browser top-level OAuth login redirect |
| **OAuth 2.0** | `Frontend/src/App.jsx` | `checkAuthStatus` | Hydrates `/dashboard` OAuth redirect via `/api/auth/me` |
| **JWT Auth** | `Backend/controller/authController.js` | `generateToken` | Signs 7-day JWT with user identity, role & `applicationStatus` |
| **JWT Auth** | `Backend/middleware/authMiddleware.js` | `protect`, `requireSubmittedInstructor` | Extracts JWT, verifies signature + live MongoDB status & `passwordChangedAt` |
| **JWT Auth** | `Backend/middleware/ownershipMiddleware.js` | `verifyCourseOwnership` | Prevents IDOR by verifying `course.instructorId === req.user.id` |
| **JWT Auth** | `Frontend/src/utils/authSession.js` & `App.jsx` | `clearAuthSession`, `handlePageShow`, wrapped `fetch` | Clears `sessionStorage`/cookies on logout/`401` and blocks bfcache restore |
| **Cloudinary** | `Backend/controller/mediaController.js` | `uploadBufferToCloudinary` / `deleteCloudinaryAsset` | Direct SHA-1 signed REST upload from RAM buffer and asset destruction |
| **Cloudinary** | `Backend/controller/mediaController.js` | `getUploadCredentials` | Issues signed client upload signatures for course materials or Mux upload URLs |
| **Cloudinary** | `Backend/services/accountDeletionService.js` | `executePermanentDeletion` | Strictly deletes learner Cloudinary avatars/certs with 3 retries + `DeletionJob` |
| **Documents** | `Backend/services/certificateService.js` | `issueCourseCertificate` | Renders template + SVG + QR PNG via `sharp`, uploads once to Cloudinary |
| **Documents** | `Backend/utils/certificatePdf.js` | `fetchCertificatePdfBuffer` / `convertImageBufferToPdfBuffer` | Converts PNG certificate losslessly to `%PDF-1.4` and sanitizes filename |
| **Documents** | `Backend/controller/certificateController.js` | `downloadCertificatePdf` | Enforces learner ownership and streams PDF `attachment` |
| **Documents** | `Backend/utils/documentProxyHelper.js` | `streamDocumentToResponse` | Proxies admin documents with signed Cloudinary download fallback |
| **Documents** | `Frontend/src/utils/certificateDownload.js` | `downloadCertificatePdf` | Fetches binary PDF via JWT and saves using same-origin `Blob` URL |
| **Email** | `Backend/services/emailService.js` | `getEmailTransporter` / `dispatchEmail` | Pooled Gmail SSL transport + HTML-escaped instructor emails |
| **Email** | `Backend/services/inactivityService.js` | `runInactivityCheck` | 6h scheduler sending warnings gated on SMTP delivery success |
| **OTP** | `Backend/utils/statelessSignupOtp.js` | `createSignupOtpChallenge` / `verifySignupOtpChallenge` | Stateless HMAC-bound 30s signup OTP challenge without pre-verify DB writes |
| **OTP** | `Backend/controller/authController.js` | `forgotPassword` / `resetPassword` | Anti-enumeration 10m reset OTP + `timingSafeEqual` + session invalidation |
| **OTP** | `Backend/controller/learnerController.js` | `requestDeleteAccountOtp` / `verifyDeleteAccountOtp` | 5m learner-bound deletion OTP → 15m single-use `deletionToken` |
| **Video** | `Backend/controller/mediaController.js` | `getMuxUploadStatus` / `muxWebhook` | Polls/receives Mux asset readiness (`m3u8` + `capped-1080p.mp4`) |
| **Video** | `Backend/controller/courseContentController.js` | `uploadVideoFromDevice` | Server fallback upload to Cloudinary `/video/upload` or local disk |
| **Video** | `Frontend/src/pages/CourseWorkspace/components/VideoLesson.jsx` | `hls.js` effect & `syncWatchProgress` | Adaptive HLS + Safari + MP4 fallback player & 80% anti-skip scrubber |
| **NFR** | `Backend/utils/rankingUtils.js` | `rankEntriesSequentially` | Deterministic 5-level sequential ranking shared across quizzes, assessments & contests |
| **NFR** | `Backend/model/Bookmark.js` | Partial unique indexes | Enforces unique folder names & no-duplicate-bookmark invariant |

---

### 4. Professor's Question Bank (80 Targeted Viva Q&As — 10 Per Feature)

#### Topic 1: OAuth Authentication (Google & GitHub) — 10 Q&As

1. **Q: Explain the difference between authentication and authorization using UpSkillR as an example.**
   **A:** Authentication answers "Who are you?"—Google (`openid email profile`) and GitHub prove Aarti owns `aarti@gmail.com`. Authorization answers "What are you allowed to do?"—Google/GitHub authorize UpSkillR to read only her email/profile, and UpSkillR's `requireLearner`/`requireAdmin` middleware authorizes which endpoints she can call.
2. **Q: Why did you use the Authorization Code flow instead of sending the Google token directly from React?**
   **A:** Sending profile JSON or tokens from React can be spoofed by anyone calling our backend API directly. Authorization Code flow gives the browser only a temporary one-time `code`, and our Express backend uses `GOOGLE_CLIENT_SECRET` privately server-to-server to fetch the verified user from Google.
3. **Q: Why does clicking "Continue with Google" use `window.location.href` instead of `fetch()`?**
   **A:** `/api/auth/google` responds with an HTTP `302` redirect to `accounts.google.com`. Browser `fetch()` cannot navigate a cross-origin interactive login screen and triggers CORS blocks, whereas `window.location.href` performs a full top-level navigation.
4. **Q: How does `verifyOAuthState` prevent CSRF and role-escalation attacks?**
   **A:** `generateOAuthState` embeds `{ role, action, nonce, timestamp }` signed with HMAC-SHA256 using `JWT_SECRET`. On return, `verifyOAuthState` checks the signature with `crypto.timingSafeEqual` and enforces a 15-minute TTL, while `googleOAuthRedirect` restricts `role` strictly to `'learner'` or `'instructor'` (never `'admin'`).
5. **Q: What security flaw exists right now inside `verifyOAuthState`?**
   **A:** Lines 1413–1422 of `authController.js` retain a fallback that calls `JSON.parse(stateStr)` if the state string doesn't have two dot-separated signed parts. In production, unsigned state should be rejected (`return null`) rather than parsed.
6. **Q: What happens if a user signed up with Email + Password (`local`) and later tries "Continue with Google" on Login?**
   **A:** Our callback searches by `{ googleId }` and `{ email, authProvider: 'google' }`. Since the account is `'local'`, it refuses automatic cross-provider linking, clears cookies, and redirects to `/login?error=provider_not_linked&provider=google`.
7. **Q: What happens if a brand-new user clicks "Continue with GitHub" on the Login page instead of Signup?**
   **A:** When `action === 'login'` and no matching account exists, `githubOAuthCallback` checks `findUserByEmail`, finds nothing, never auto-creates an account, and redirects to `/login?error=no_account&provider=github`.
8. **Q: Why does GitHub OAuth call two GitHub endpoints (`/user` and `/user/emails`) whereas Google calls one?**
   **A:** GitHub allows users to set their public profile email to private (`email: null`). `githubOAuthCallback` then calls `GET https://api.github.com/user/emails` (authorized by `scope=user:email`) to pick `primary && verified` (or falls back to `${login}@github.user`).
9. **Q: Why did you add `processedOAuthCodes` and `inflightOAuthExchanges` to Google OAuth, and what happens without them?**
   **A:** Google's authorization `code` is single-use. If a browser reloads or sends two parallel callback hits before the redirect completes, the second exchange returns `invalid_grant`. Caching the active exchange promise and resulting redirect URL for 2 minutes avoids false errors. (This dedup is currently missing on GitHub OAuth.)
10. **Q: Why doesn't your callback URL redirect straight to `/learner/dashboard?token=<jwt>`?**
    **A:** Passing JWTs in query parameters leaks them into browser history, server logs, and `Referer` headers. Instead, OAuth sets an `HttpOnly` cookie (`token`), redirects to `/dashboard`, and `App.jsx` hydrates `sessionStorage` via `GET /api/auth/me`.

#### Topic 2: JWT Authentication & Session Security — 10 Q&As

1. **Q: Walk through the three segments of an UpSkillR JWT.**
   **A:** Header (`{"alg":"HS256","typ":"JWT"}`), Payload (`{ id, email, role, fullName, isVerified, applicationStatus, iat, exp }` valid for `7d`), and Signature (`HMAC-SHA256` using `JWT_SECRET`). The Header and Payload are Base64URL-encoded (readable by anyone), while the Signature detects tampering.
2. **Q: Why does `protect()` in `authMiddleware.js` query MongoDB on every request if JWT is "stateless"?**
   **A:** Pure JWTs remain cryptographically valid until `exp` (`7d`) even if a user deletes their account or resets a stolen password. Querying `Learner`/`InstructorApplication`/`Instructor` with `.select('passwordChangedAt deletionStatus')` immediately blocks deleted accounts (`401 ACCOUNT_NOT_FOUND`), pending deletions (`403`), and pre-reset tokens (`401 PASSWORD_CHANGED`).
3. **Q: Notice `server.js` doesn't mount `cookie-parser`. How does `protect()` still read the `token` cookie?**
   **A:** In `authMiddleware.js:45–50`, when `Authorization: Bearer` and `req.cookies` aren't populated, `protect()` parses `req.headers.cookie` directly with a regex (`/(?:^|;\s*)(?:token|upskillr_token)=([^;]+)/`) and `decodeURIComponent`.
4. **Q: Why does UpSkillR use `sessionStorage` instead of `localStorage` for `upskillr_token`?**
   **A:** Closing a tab or browser clears `sessionStorage` automatically, limiting persistent token exposure, and `App.jsx` actively removes legacy `localStorage` auth keys on boot/login/logout so deleted sessions cannot linger across tabs.
5. **Q: Explain what happens when a user logs out or deletes their account and presses the browser Back button.**
   **A:** Authenticated API responses carry `Cache-Control: no-store, no-cache, must-revalidate, private` (`applyNoStoreHeaders`) and `etag: false`. In React, `popstate` and `pageshow` (`event.persisted` bfcache restore) check `sessionStorage` and trigger `revalidateSession()` against `/api/auth/me`. When the backend returns `401`, `clearAuthSession()` wipes client state and redirects to `/login`.
6. **Q: How does `App.jsx` handle a token expiring mid-session while the user is clicking around the dashboard?**
   **A:** `App.jsx:218–239` wraps `window.fetch` globally. Any HTTP `401` on non-credential `API_BASE` calls clears React user state, calls `clearAuthSession()`, and replaces the URL with `/login` if currently on a protected route (`isProtectedPath`).
7. **Q: How is Admin authentication handled differently inside `authMiddleware.js`?**
   **A:** If `decoded.role === 'admin'`, `decoded.id === 'admin'`, and `decoded.email` matches `process.env.ADMIN_EMAIL`, `protect()` constructs `req.user` directly from environment metadata without querying a MongoDB `Admin` collection.
8. **Q: What happens if a paused instructor tries to upload a new lesson using a valid JWT?**
   **A:** `protect()` attaches `req.user.accountStatus = 'paused'`. Then `requireSubmittedInstructor` (`authMiddleware.js:205–275`) rejects the request with HTTP `403` (`isPaused: true`), blocking curriculum modifications until an admin resumes the account.
9. **Q: How do you prevent IDOR (Insecure Direct Object Reference) attacks on instructor course endpoints?**
   **A:** We never trust `instructorId` from `req.body` or params alone. `verifyCourseOwnership` (`ownershipMiddleware.js`) checks valid ObjectId format and ensures `course.instructorId.toString() === req.user.id.toString()` (returning `403` otherwise).
10. **Q: What is the biggest limitation of your current JWT logout implementation, and how would you improve it?**
    **A:** Because there is no server-side token blocklist (like Redis) and no refresh-token rotation, logging out clears cookies and `sessionStorage`, but an attacker who previously extracted the raw Bearer token could still use it until the 7-day `exp` (unless password changes or account deletion occurs). Moving to 15-minute access tokens + rotating refresh tokens or a Redis blocklist solves this.

#### Topic 3: Cloudinary — Image and File Storage — 10 Q&As

1. **Q: Why did you choose Cloudinary instead of storing uploaded files in MongoDB or `Backend/uploads/`?**
   **A:** MongoDB enforces a 16MB document cap and slows down when holding binary blobs, while local disk uploads fail across ephemeral cloud containers or horizontal nodes. Cloudinary provides scalable CDN object storage and leaves MongoDB lightweight with HTTPS URL strings.
2. **Q: Did you use the official `cloudinary` npm package? How do uploads actually work in `mediaController.js`?**
   **A:** No, `cloudinary` is not in `package.json`. We parse `CLOUDINARY_URL` (or `CLOUDINARY_API_KEY`/`SECRET`/`CLOUD_NAME`), compute a SHA-1 signature over `folder=...&timestamp=...<apiSecret>` with Node's `crypto`, wrap the RAM buffer in `FormData`/`Blob`, and `axios.post` directly to Cloudinary's REST API.
3. **Q: Why does Multer use `multer.memoryStorage()` instead of `multer.diskStorage()`?**
   **A:** `memoryStorage()` holds the validated upload bytes in `req.file.buffer` in RAM and streams straight to Cloudinary without creating temporary local files or requiring disk cleanup code (apart from local video fallback).
4. **Q: Why must we store BOTH `secure_url` (e.g. `Course.thumbnail`) and `public_id` (`Course.thumbnail_public_id`) in MongoDB?**
   **A:** `secure_url` is given to browsers to render images directly from Cloudinary's CDN; `public_id` is required when calling Cloudinary's signed `/destroy` API or generating signed `/download` URLs.
5. **Q: Why does `deleteCloudinaryAsset` retry with `resourceType = 'raw'` if `'image'` returns `'not found'`?**
   **A:** Uploads sent to `/auto/upload` (like certain PDFs or non-image documents) can be stored by Cloudinary under `'raw'` rather than `'image'`. Falling back ensures assets are genuinely destroyed without manual `resource_type` guesswork.
6. **Q: What happens if a learner who signed up with Google (whose `avatar` points to `googleusercontent.com`) removes or changes their photo, or deletes their account?**
   **A:** `extractCloudinaryPublicId` checks `isCloudinaryUrl(url)`. Since `googleusercontent.com` is not a Cloudinary domain, it returns `null` and `deleteCloudinaryAsset` safely returns `{ ok: true, skipped: true, reason: 'non_cloudinary_asset' }` instead of throwing an error.
7. **Q: How does `getUploadCredentials` support direct uploads without exposing `CLOUDINARY_API_SECRET`?**
   **A:** The backend generates only a short-lived SHA-1 `signature` for a fixed `folder` + `timestamp`, plus public `apiKey` and `cloudName`. Because `apiSecret` is never sent to React, attackers cannot forge signatures for other folders or `/destroy` calls.
8. **Q: Explain what happens in `accountDeletionService.js` if Cloudinary is down during learner account deletion.**
   **A:** `executePermanentDeletion` puts Cloudinary deletion *before* MongoDB wipe (with 3 retry attempts and backoff). If strict asset deletion still fails, MongoDB deletion aborts and saves a `DeletionJob` (`pendingAssetCleanup`) so `retryDeletionJob()` can finish cleanly later without orphaned cloud files.
9. **Q: Where do uploaded files currently get orphaned in Cloudinary in UpSkillR?**
   **A:** Replacing/removing instructor resumes (`uploadResume`/`removeResume`), updating non-video curriculum items (`updateContentItem`), updating notes (`updateNote`), and `deleteLessonResource` currently overwrite/delete the MongoDB reference without calling `deleteCloudinaryAsset`.
10. **Q: Identify one Multer mismatch bug you discovered during your repository audit.**
    **A:** In `courseRoutes.js:43–54`, `resourceUpload` strictly accepts `.pdf` (`application/pdf`), yet `NotesResourcesEditor.jsx` and `DedicatedQuizEditor.jsx` post images to `/curriculum/upload/resource`, which Multer rejects. Similarly, `resumeUpload` only allows `.pdf` while UI inputs list `.pdf,.doc,.docx`.

#### Topic 4: Document Generation & Download — 10 Q&As

1. **Q: Explain the difference between Certificate Generation and Certificate Downloading in UpSkillR.**
   **A:** Generation (`certificateService.js`) runs once upon 100% completion: it builds an SVG + QR code + `GreatVibes` signature over `certificate_template_raw.png` using `sharp`, uploads the `1024×682` PNG to Cloudinary, and stores the URL in `Certificate`. Downloading (`certificateController.js` + `certificatePdf.js`) runs whenever the learner clicks **Download**: it checks ownership, fetches the PNG, wraps it losslessly into a `%PDF-1.4` binary, and streams it with download headers.
2. **Q: Why did opening the Cloudinary URL directly fail as a proper download feature?**
   **A:** First, `certificateImageUrl` is a PNG, not a PDF. Second, modern browsers ignore `<a download>` on cross-origin URLs (`res.cloudinary.com`), opening a new preview tab instead of saving a file locally. Third, direct Cloudinary URLs cannot enforce backend user ownership checks.
3. **Q: How does `certificatePdf.js` create a valid PDF without headless Chrome or `pdfkit`?**
   **A:** It uses `sharp` to flatten transparency to white RGB raw pixels, compresses the RGB stream with `zlib.deflateSync` (`/FlateDecode`), and assembles the 5 standard `%PDF-1.4` objects (`Catalog`, `Pages`, `Page`, `XObject /Image`, content stream) plus `xref` table and `%%EOF`.
4. **Q: How do you guarantee Learner A cannot download Learner B's certificate by guessing its Mongo ID or `UPSK-...` ID?**
   **A:** `GET /api/certificates/:id/download` runs `protect` + `requireLearner`, fetches the certificate, and explicitly verifies `String(cert.learnerId) === String(req.user.id)`, returning HTTP `403` on mismatch.
5. **Q: Explain what each response header in `downloadCertificatePdf` does.**
   **A:** `Content-Type: application/pdf` identifies the format; `Content-Disposition: attachment; filename="Certificate_..."` triggers saving with the sanitized course filename instead of inline tab display; `Access-Control-Expose-Headers: Content-Disposition` lets browser `fetch()` read that filename cross-origin; `X-Content-Type-Options: nosniff` prevents MIME sniffing; `Cache-Control: private, no-store` prevents shared caching.
6. **Q: How does `buildCertificatePdfFilename` ensure safe filenames across Windows/macOS/Linux?**
   **A:** It replaces non-alphanumeric characters in `courseNameSnapshot` with `_`, trims leading/trailing underscores, truncates to 80 chars, and prefixes `Certificate_` + `.pdf` (e.g., `Certificate_Web_Development.pdf`).
7. **Q: How does `certificateDownload.js` download the file cleanly with a JWT and without opening a new tab?**
   **A:** Standard `<a href>` navigation cannot attach `Authorization: Bearer` headers. So `downloadCertificatePdf` calls `fetch()` with the JWT + `credentials: 'include'`, validates `response.ok` and `content-type`, creates a same-origin `Blob` URL (`window.URL.createObjectURL`), clicks an invisible `<a download={filename}>`, and cleans up with `URL.revokeObjectURL` after 1500ms.
8. **Q: What does `documentProxyHelper.js` do if Cloudinary returns HTTP `401` on a private/ACL-restricted PDF?**
   **A:** `fetchRemoteBufferWithCloudinaryFallback` catches the direct fetch error, calls `buildCloudinarySignedDownloadUrl` to generate a SHA-1 signed `/download` API URL, and tries both `'raw'` and `'image'` resource types automatically.
9. **Q: How does `documentProxyHelper.js` handle local `/uploads/` paths safely without allowing directory traversal attacks?**
   **A:** It resolves the path with `path.resolve(uploadsRoot, relPath)` and verifies `resolvedPath.startsWith(uploadsRoot + path.sep)`, returning `403` if a caller tries `../` traversal.
10. **Q: What security gap exists right now in `/api/instructor/application/preview-proxy`?**
    **A:** In `instructorApplicationRoutes.js:66`, `GET /preview-proxy` is mounted *before* `router.use(protect, requireInstructor)` and accepts any `http(s)://` `url` query parameter, creating an unauthenticated open-proxy/SSRF vector. Moving it below `protect` and whitelisting Cloudinary/`/uploads/` fixes it.

#### Topic 5: Email Functionality — 10 Q&As

1. **Q: Which email library and SMTP provider does UpSkillR use, and what env variables configure it?**
   **A:** UpSkillR uses `nodemailer` (`^9.0.5`) connected to Gmail SMTP (`smtp.gmail.com:465`, SSL/TLS) configured via `EMAIL_USER` and `EMAIL_PASS` (16-character App Password) plus `FRONTEND_URL` for dashboard links.
2. **Q: Why does `createTransport` set `pool: true`, `port: 465`, `secure: true`, and `family: 4`?**
   **A:** `pool: true` (`maxConnections: 3`, `maxMessages: 100`) reuses persistent TLS connections instead of re-handshaking per email; port `465` uses immediate SSL; `family: 4` forces IPv4 DNS resolution so Node on Windows doesn't hang on IPv6 lookup timeouts.
3. **Q: List all categories of emails UpSkillR sends (and name one module you might assume sends email but doesn't).**
   **A:** UpSkillR sends 11 email flows: Signup OTP, Dormant Login OTP, Forgot-Password OTP, OAuth-only reset advisory, Learner Deletion OTP, Instructor Application Approval/Rejection/Changes-Requested, Admin Direct Message (only when instructor is paused) + Retry, Instructor Pause/Resume Notice, and 6h Inactivity Warnings (1/2 and 2/2). **Course notifications/announcements** (`notificationController.js` / `announcementController.js`) stay in MongoDB only and do *not* send email.
4. **Q: How are emails sent — synchronously (`await`) or asynchronously fire-and-forget — and why?**
   **A:** All 11 email calls use **synchronous `await`** (`await transporter.sendMail(...)`). For OTPs and inactivity warnings, we need immediate SMTP success/failure feedback so failed deliveries can roll back OTP cooldowns or avoid advancing inactivity pause states.
5. **Q: How does `emailService.js` stop HTML injection inside admin messages or user names?**
   **A:** `escapeHtml()` replaces `&`, `<`, `>`, `"`, and `'` with HTML entities before interpolating `fullName`, `reason`, `instructions`, `subject`, and `message` into HTML email strings, and also provides a `text` plain-text fallback.
6. **Q: Why does `authController.js` attach `X-Priority: 1`, `X-MSMail-Priority: High`, and `Importance: high` to OTP emails?**
   **A:** Signup OTPs expire in 30 seconds, so marking them high priority signals mail providers not to batch or delay inbox delivery.
7. **Q: What happens in `forgotPassword` if Gmail SMTP fails after generating the reset OTP?**
   **A:** Lines 1191–1205 of `authController.js` catch the SMTP error and restore `previousChallenge` (or reset `resetPasswordOtp`/`Expires`/`Cooldown` back to null) so the user isn't blocked by a 60-second resend cooldown for an email they never received.
8. **Q: What happens if Gmail fails when an admin approves an instructor application vs. sends a message to a paused instructor?**
   **A:** Application approval still saves the DB approval and returns `emailSent: false, emailError` to the admin UI. For direct messages (`sendMessageToInstructor`), `InstructorMessage` saves with `emailStatus: 'failed'`, allowing the admin to trigger `POST .../retry-email` later.
9. **Q: How does `inactivityService.js` prevent unfairly pausing an instructor if Gmail was temporarily down?**
   **A:** Before moving `inactivityMonitoring.warningsSent` from `0 → 1` or `1 → 2`, it checks `if (!emailRes?.success) continue;`, leaving the warning count unchanged and retrying on the next 6-hour run.
10. **Q: Notice a maintainability/security inconsistency across your three Nodemailer transporters—what is it?**
    **A:** `emailService.js`, `authController.js`, and `accountDeletionService.js` each create separate transporters. Specifically, `getDeleteMailTransporter()` in `accountDeletionService.js` does not pool connections, does not strip spaces from `EMAIL_PASS`, and `sendDeletionOtpEmail` does not HTML-escape `name`.

#### Topic 6: Email Verification Code / OTP — 10 Q&As

1. **Q: Why did UpSkillR choose a stateless OTP mechanism (`statelessSignupOtp.js`) for Signup instead of writing an unverified `User` record to MongoDB?**
   **A:** Storing unverified accounts lets attackers spam fake signups with real users' emails (blocking real users with duplicate-email errors) and requires cleanup cron jobs. Stateless signed `verificationToken` ensures a MongoDB document is created **only after** OTP verification passes.
2. **Q: How is a 6-digit OTP generated securely, and why not `Math.random()`?**
   **A:** `crypto.randomInt(100000, 1000000).toString()` uses Node's OS-backed cryptographic PRNG (CSPRNG), avoiding predictable internal states of `Math.random()`.
3. **Q: Explain what `binding` inside `statelessSignupOtp.js` prevents.**
   **A:** `binding = HMAC-SHA256(SIGNUP_OTP_SECRET, [email, fullName, password, role])` binds the OTP challenge to the exact signup inputs. Without it, someone could verify an OTP sent to their own email, then submit a victim's email or `role: 'instructor'` in the `/verify-otp` payload.
4. **Q: How are OTPs protected at rest in MongoDB for Forgot Password and Account Deletion?**
   **A:** Never stored raw in new challenges! Forgot-password uses `HMAC-SHA256(RESET_TOKEN_SECRET, otp)` (`hashOtp`), and account deletion uses `HMAC-SHA256(secret, "ACCOUNT_DELETION:" + learnerId + ":" + otp)` (`hashDeleteOtp`), preventing rainbow-table lookup or cross-learner replay if MongoDB leaks.
5. **Q: Compare the lifetimes (TTLs) and resend cooldowns across Signup, Deletion, and Reset OTPs.**
   **A:** Signup OTP: **30s TTL** / **30s cooldown**; Account Deletion OTP: **5m TTL** / **60s cooldown**; Forgot-Password OTP: **10m TTL** / **60s cooldown**. All three enforce a **maximum of 5 failed attempts** plus IP/email sliding-window rate limits (`429`).
6. **Q: How does `statelessSignupOtp.js` prevent one valid OTP from being submitted twice in parallel?**
   **A:** `challengeState` (`Map` keyed by `cid`) sets `state.used = true` synchronously right after verification passes (before any `await` bcrypt or DB calls), so the second concurrent request immediately fails with `400`.
7. **Q: Why does Account Deletion use a two-step OTP → `deletionToken` exchange instead of deleting the account inside `verifyDeleteAccountOtp`?**
   **A:** `verifyDeleteAccountOtp` clears the OTP and issues a 32-byte random `deletionToken` (SHA-256 hashed in `deleteAccountAuthToken`, 15m TTL) so the frontend can ask for explicit final confirmation before `confirmDeleteAccount` atomically consumes `deleteAccountAuthUsed: false -> true` and wipes 12 collections.
8. **Q: What happens on `POST /api/auth/forgot-password` if someone probes whether `ceo@company.com` has an UpSkillR account?**
   **A:** Whether the email does not exist, belongs to an OAuth-only user (who receives an advisory email instead of an OTP), or is `pending_deletion`, the API returns the exact same generic HTTP `200` message (**anti-enumeration**).
9. **Q: What happens when a user enters the wrong Reset Password OTP 5 times?**
   **A:** On attempt `>= 5`, `resetPassword` clears `resetPasswordOtp`, `resetPasswordExpires`, `resetPasswordAttempts`, and `resetPasswordCooldown` in MongoDB and forces the user to request a fresh challenge.
10. **Q: Identify two weaknesses in the current OTP code.**
    **A:** (1) `challengeState` in `statelessSignupOtp.js` is in-memory RAM only, so multi-instance deployments or server restarts within 30s drop attempt tracking; (2) `learnerController.js:1004` returns `devOtp` in JSON if `!emailDelivered`, even when `NODE_ENV === 'production'`, which should be restricted strictly to non-production.

#### Topic 7: Video Streaming & Media Delivery — 10 Q&As

1. **Q: Does UpSkillR stream video bytes through Express using HTTP `206 Partial Content`?**
   **A:** **No.** Express has no custom `Range`/`206` video controller. Mux serves ABR HLS (`.m3u8` + chunks) and MP4 range requests from Mux CDN; Cloudinary videos stream via Cloudinary CDN; and local disk fallbacks in `/uploads/videos` use `express.static` (whose built-in `send` module handles HTTP `Range`/`206`).
2. **Q: How does `hls.js` achieve adaptive bitrate streaming, and what happens on Apple Safari?**
   **A:** When `Hls.isSupported()` is true, `VideoLesson.jsx` instantiates `Hls` with `enableWorker: true` and `capLevelToPlayerSize: true`, fetching `.m3u8` manifests and feeding segments into browser MSE, automatically switching bitrates based on throughput and viewport size. On Safari, `canPlayType('application/vnd.apple.mpegurl')` lets `<video src>` decode `.m3u8` natively.
3. **Q: Walk through the two-tier video upload pipeline from `DedicatedVideoUpload.jsx` to MongoDB.**
   **A:** React calls `POST /api/media/upload-credentials` (`{ type: 'video' }`). If Mux env keys work, browser `PUT`s raw video straight to Mux's direct upload URL and polls `/mux-upload/:uploadId` until `ready` (`muxPlaybackId` + `m3u8`). If Mux fails/is unconfigured, React posts `FormData` to `/api/courses/:courseId/curriculum/upload/video` → `uploadVideoFromDevice` uploads to Cloudinary `/video/upload`, falling back to `Backend/uploads/videos/` on error.
4. **Q: What happens if a video stream encounters a temporary network drop or switches to `capped-1080p.mp4`?**
   **A:** `VideoLesson.jsx:460–482` listens to `Hls.Events.ERROR`: fatal `NETWORK_ERROR` calls `hls.startLoad()`, fatal `MEDIA_ERROR` calls `hls.recoverMediaError()`, and other fatal errors destroy `hls` and flip `usingFallbackMp4 = true` to load `https://stream.mux.com/${muxPlaybackId}/capped-1080p.mp4`.
5. **Q: How do you hide video URLs from unenrolled visitors?**
   **A:** Public endpoints (`getPublicCourseById` → `sanitizeCourseForPublicOverview`) completely strip curriculum `items` and video fields. Only `GET /api/courses/:courseId/learning` returns normalized video URLs, and it enforces `protect`, `requireLearner`, and `Enrolment.findOne({ learnerId, courseId })` (`403 NOT_ENROLLED`).
6. **Q: How does the anti-skip 80% watch-time rule work across frontend and backend?**
   **A:** `VideoLesson.jsx` clamps scrubbing (`maxWatchedTimeRef`) on incomplete lessons, merges watched `[start, end]` intervals client-side, and syncs every `4000ms` to `POST .../watch-progress`. Backend `updateVideoWatchProgress` validates interval progression against server wall-clock elapsed time and stores `Enrolment.videoWatchData`; `updateLessonProgress` rejects completion (`400`) below `80%`.
7. **Q: What happens if an instructor closes the upload tab before Mux finishes transcoding?**
   **A:** The course saves `status: 'processing'` and `muxAssetId` (or `uploadId`). Later, either Mux calls `POST /api/media/mux-webhook` (`video.asset.ready`) to update `muxPlaybackId` & `status: 'ready'`, or the instructor clicks manual sync calling `GET /api/media/mux-asset/:assetId` (which even resolves `uploadId` → `asset_id`!).
8. **Q: What security risk exists in `POST /api/media/mux-webhook`?**
   **A:** `muxWebhook()` (`mediaController.js:574–613`) reads `req.body` without verifying Mux's cryptographic `mux-signature` header (`MUX_WEBHOOK_SECRET`), meaning unauthenticated requests could craft fake `video.asset.ready` payloads.
9. **Q: Once an enrolled learner fetches `/learning`, is the `.m3u8` stream URL itself protected against URL sharing?**
   **A:** No—Mux uploads are created with `playback_policy: ['public']`, and Cloudinary/`/uploads/videos/` URLs are unsigned. Switching Mux to `playback_policy: ['signed']` with short-lived JWT playback tokens would lock streams to authenticated sessions.
10. **Q: Which video controls are actually implemented in `VideoLesson.jsx`, and what isn't?**
    **A:** Implemented: Play/Pause (`Space`/`k`), guarded scrub bar + ±5s/±10s seek (`ArrowLeft`/`j`, `ArrowRight`/`l`), volume/mute (`M`), playback speed (`0.5x`–`2x`), fullscreen (`F`), buffer indicator, retry/MP4 fallback, and instructor Markdown notes. Not implemented: manual resolution selector in `VideoLesson.jsx` (ABR only) or timestamped video bookmarks.

#### Topic 8: Non-Functional Requirements (NFR) — 10 Q&As

1. **Q: How do you prove UpSkillR prevents duplicate records and race conditions at the database level rather than only in JavaScript?**
   **A:** Across 25 Mongoose models, UpSkillR defines **42** schema indexes—including compound unique indexes on `Enrolment` (`learnerId+courseId`), `Certificate`, `CourseReview`, `ContestResult`, `PointTransaction` (preventing double streak/completion rewards via `E11000`), and partial unique indexes in `Bookmark.js` ensuring unique case-insensitive folder names and strictly one bookmark per learner+resource regardless of folder changes.
2. **Q: Why does a learner deletion require a `DeletionJob` pipeline with MongoDB transactions instead of a simple `Learner.findByIdAndDelete`?**
   **A:** Deleting a user spans Cloudinary assets (avatars/certificates) plus 12 MongoDB collections (anonymizing Q&A to `'Learner'`, recalculating course ratings, removing enrolments/bookmarks/points/results). `DeletionJob` + `runInTransaction()` + 3-attempt Cloudinary retry ensures atomic consistency and lets failed cloud cleanups resume cleanly via `retryDeletionJob()`.
3. **Q: Which parts of UpSkillR help performance on heavy read endpoints like Dashboards and Leaderboards?**
   **A:** `181` `.lean()` queries (skipping Mongoose document hydration overhead), `54` `Promise.all` parallel fan-outs, server-side `.skip()/.limit()` pagination (`rankingUtils.js`, `adminController.js`), a 15s TTL `courseCache` for public catalogs, and `React.lazy` on Admin/Instructor dashboards.
4. **Q: Why does your system currently NOT scale cleanly across 5 horizontally load-balanced Node servers?**
   **A:** Rate-limiters (`ipOtpAttempts`, `emailOtpAttempts`), `processedOAuthCodes`, signup OTP `challengeState`, `courseCache`, and `startInactivityScheduler` (`setInterval`) all store state in single-process JS `Map`s/timers. Moving them to Redis + a distributed job queue would make the backend truly horizontally scalable.
5. **Q: What security header, CORS, and middleware gaps would a security audit immediately flag in `Backend/server.js`?**
   **A:** (1) `cors` callback line 29 unconditionally runs `callback(null, true)` allowing any origin with `credentials: true`; (2) `helmet` and `compression` are not installed; (3) no global `express-rate-limit` middleware guards `/login` or large uploads; (4) `express.json({ limit: '50mb' })` is overly generous.
6. **Q: What happens if a React UI component throws a runtime JavaScript exception during rendering?**
   **A:** Currently there is **no `ErrorBoundary`** (`getDerivedStateFromError` / `componentDidCatch`) in `Frontend/src/`, so an unhandled render error crashes the React component tree instead of showing a graceful fallback card. Similarly, `Backend/` lacks `unhandledRejection` / `uncaughtException` process handlers.
7. **Q: How does UpSkillR maintain consistent fairness across Quizzes, Assessments, and Weekly Contests?**
   **A:** `Backend/utils/rankingUtils.js` centralizes deterministic sequential ranking (`1, 2, 3...`, no shared ranks) ordered strictly by `isDisqualified ASC → marks DESC → timeTakenSeconds ASC → backend submittedAt ASC → fallbackId ASC`, applied before pagination across all three categories.
8. **Q: How does UpSkillR address Usability and Theme Consistency without FOUC (Flash of Unstyled Content)?**
   **A:** `Frontend/index.html:11–30` runs a small synchronous inline script reading `localStorage` theme preference *before* React mounts to set the `.dark` class pre-paint, while `ThemeContext.jsx` syncs across tabs via `storage` events and `ToastContext.jsx` deduplicates toast spam.
9. **Q: How is Responsiveness implemented and enforced across the codebase?**
   **A:** `AGENTS.md` defines `max-width: 1440px` and breakpoints (`>=1024px` 32px, `768–1023px` 24px, `<768px` 16px). CSS uses `185` `@media` rules, `38` `clamp()` fluid rules, and `79` `minmax()` grids (`index.css`, `HeroSection.css`, `AdminDashboard.css`). One gap: `index.css:464` still applies `overflow-x: hidden` on `body`.
10. **Q: What Accessibility (a11y) features are verified in the UI, and what falls short?**
    **A:** Verified: `543` `aria-*` attributes, `197` `role=` tags (`aria-live="assertive"` on toasts), `88` `:focus-visible` outlines (`index.css:544–553`), `46` keyboard handlers (`Enter`/`Space`/`Escape`/player shortcuts), `prefers-reduced-motion`, and `.btn { min-height: 44px }`. Shortfalls: secondary workspace/admin toolbar buttons (`28px–40px`) are under `44px`, no skip-to-content link, and modals lack universal focus traps.

---

### 5. Cross-Feature Integration Questions (Viva Panel Favorites)

1. **Q: How does Google OAuth integrate with JWT Authentication and MongoDB liveness checks?**
   **A:** `googleOAuthCallback` authenticates the user via Google's `code` + `userinfo`, creates or matches their `Learner`/`InstructorApplication` document, signs a 7-day JWT via `generateToken`, and stores it in an `HttpOnly` `token` cookie before redirecting to `/dashboard`. React then calls `GET /api/auth/me` (`credentials: 'include'`), where `protect()` verifies the JWT signature **and** checks MongoDB existence, setting `sessionStorage` (`upskillr_token`, `upskillr_user`) for all subsequent API calls.
2. **Q: How does JWT Authentication protect Certificate Downloads stored on Cloudinary?**
   **A:** Certificates are stored as PNGs on Cloudinary, which cannot verify UpSkillR user permissions. React calls `GET /api/certificates/:id/download` with the learner's JWT (`Authorization: Bearer` + cookie). `protect` + `requireLearner` verify the account exists, `downloadCertificatePdf` verifies `cert.learnerId === req.user.id` (`403` otherwise), fetches the PNG server-side (using signed Cloudinary `/download` fallback if needed), converts it to `%PDF-1.4`, and streams it as a same-origin `Blob` download.
3. **Q: How do Cloudinary and MongoDB work together during Course Creation and Course Deletion?**
   **A:** On creation/update, Express uploads thumbnails (`course_thumbnails`) and videos/PDFs (`upskillr_course_materials`) to Cloudinary, receiving lightweight `{ secure_url, public_id }` references saved inside MongoDB `Course`. On `deleteCourse` (`courseController.js:834–885`), Express deletes the thumbnail, notes, and video assets from Cloudinary/Mux **and** deletes the MongoDB document so neither orphaned files nor dead links remain.
4. **Q: How does Email Verification prevent unauthorized or spam account creation before MongoDB writes?**
   **A:** `manualSignUp` validates form fields, confirms the email isn't registered, and delegates to `createSignupOtpChallenge` (`statelessSignupOtp.js`) + `sendVerificationOtpEmail` without creating any MongoDB document. Only when the user submits the 6-digit OTP within 30 seconds (with HMAC `binding` ensuring inputs didn't change) does `verifyOtp` hash the password and insert the verified user into MongoDB.
5. **Q: How does the Video Player retrieve content securely from enrollment through adaptive playback?**
   **A:** React calls `GET /api/courses/:courseId/learning` (protected by `protect` + `requireLearner` + `Enrolment.findOne`). Backend returns normalized curriculum items with `muxPlaybackId` / `videoUrl`. `VideoLesson.jsx` constructs `https://stream.mux.com/${muxPlaybackId}.m3u8` + `capped-1080p.mp4` fallback and hands them to `hls.js` (or Safari native HLS / HTML5 `<video>`), while syncing watched intervals back to MongoDB `Enrolment.videoWatchData`.
6. **Q: What happens across the system if Cloudinary or Gmail SMTP becomes unavailable?**
   **A:**
   - *If Cloudinary fails*: `updateCourseThumbnail`, `uploadProfilePhoto`, and `uploadResourceFromDevice` reject with HTTP `502`; `uploadVideoFromDevice` falls back to `Backend/uploads/videos/`; `createCourse` falls back to base64 `data:` URI; and `accountDeletionService` retries 3 times before aborting MongoDB deletion into a resumable `DeletionJob` (`pendingAssetCleanup`).
   - *If Gmail SMTP fails*: `forgotPassword` rolls back OTP cooldown so users aren't locked out; `inactivityService` halts `warningsSent` escalation until email succeeds; `sendMessageToInstructor` records `emailStatus: 'failed'` for manual retry; and `signup` throws HTTP `500` in production (logging dev OTPs locally in development).
7. **Q: How do you protect sensitive API endpoints against both unauthorized users and logged-in users accessing someone else's data?**
   **A:** Two layers: **Authentication + RBAC** (`protect` verifies JWT + DB existence + `passwordChangedAt` + `pending_deletion`, followed by `requireLearner`/`requireSubmittedInstructor`/`requireAdmin`) plus **Resource Ownership Checks** (IDOR protection: `verifyCourseOwnership` checks `course.instructorId === req.user.id`, `downloadCertificatePdf` checks `cert.learnerId === req.user.id`, `libraryController` scopes queries by `learnerId: req.user.id`, and `getEnrolledCourseLearning` checks `Enrolment`).
8. **Q: How do expired JWTs, expired OTPs, and browser Back-button caches interact after logout or password reset?**
   **A:** Resetting password sets `passwordChangedAt = new Date()` and clears cookies; any older JWT sent later fails `decoded.iat < passwordChangedAt` (`401 PASSWORD_CHANGED`), triggering `App.jsx`'s global `window.fetch` `401` interceptor to run `clearAuthSession()` and redirect to `/login`. Meanwhile `Cache-Control: no-store` + `pageshow` (`event.persisted`) ensure pressing Back forces revalidation via `/api/auth/me` rather than exposing cached dashboard data. Expired OTPs (`30s`/`5m`/`10m`) return `400` (`isExpired: true`) requiring a fresh challenge.

---

### 6. Quick Revision Notes (Last-Minute Exam & Viva Sheet)

#### 1. OAuth Authentication (Google & GitHub)
- **One-sentence concept**: Delegated login using OAuth 2.0 Authorization Code flow where Google/GitHub verify identity and Express exchanges a single-use code with `client_secret` behind the scenes.
- **Why we use it**: Passwordless social login/signup without storing external passwords or leaking secrets to React.
- **5-step flow**: Browser redirect → Backend signs HMAC `state` & redirects to Provider → Provider callback with `?code&state` → Express verifies `state` + exchanges code for profile/email → Backend issues JWT `HttpOnly` cookie, redirects `/dashboard` → `/api/auth/me`.
- **Key files**: [authController.js](file:///c:/UpSkillR/Backend/controller/authController.js), [authRoutes.js](file:///c:/UpSkillR/Backend/routes/authRoutes.js), [login.jsx](file:///c:/UpSkillR/Frontend/src/components/authentication/login.jsx), [signup.jsx](file:///c:/UpSkillR/Frontend/src/components/authentication/signup.jsx), [App.jsx](file:///c:/UpSkillR/Frontend/src/App.jsx).
- **Top 3 viva Qs**: (1) Why `window.location.href` vs `fetch`? (2) Why doesn't local login auto-link with Google? (3) Why does GitHub make an extra `/user/emails` call?

#### 2. JWT Authentication
- **One-sentence concept**: Signed `HS256` 7-day access token (`Header.Payload.Signature`) carrying user claims, paired with per-request MongoDB existence checks.
- **Why we use it**: Stateless API scalability paired with immediate revocation on password change or account deletion.
- **5-step flow**: Login/OAuth issues JWT + `HttpOnly` cookie → React stores `upskillr_token` in `sessionStorage` → Requests send `Bearer` + cookie → `protect()` checks signature, DB presence, `deletionStatus`, `passwordChangedAt` → RBAC/ownership allows response (`no-store`).
- **Key files**: [authMiddleware.js](file:///c:/UpSkillR/Backend/middleware/authMiddleware.js), [ownershipMiddleware.js](file:///c:/UpSkillR/Backend/middleware/ownershipMiddleware.js), [authSession.js](file:///c:/UpSkillR/Frontend/src/utils/authSession.js), [App.jsx](file:///c:/UpSkillR/Frontend/src/App.jsx).
- **Top 3 viva Qs**: (1) How is deleted user access blocked immediately after pressing Back? (2) Why `sessionStorage` + `HttpOnly` cookie instead of `localStorage`? (3) How does `protect()` parse cookies without `cookie-parser`?

#### 3. Cloudinary Media Storage
- **One-sentence concept**: External CDN object storage accessed via SHA-1 signed REST APIs from `multer.memoryStorage()` RAM buffers without writing files to server disk.
- **Why we use it**: Avoids MongoDB's 16MB limit and ephemeral container disk loss while delivering optimized CDN URLs.
- **5-step flow**: User selects file → Multer buffers & validates MIME/size in RAM → Backend signs timestamp/folder with `apiSecret` & `POST`s to Cloudinary → Cloudinary returns `secure_url` & `public_id` → MongoDB saves references & destroys old `public_id`.
- **Key files**: [mediaController.js](file:///c:/UpSkillR/Backend/controller/mediaController.js), [courseRoutes.js](file:///c:/UpSkillR/Backend/routes/courseRoutes.js), [accountDeletionService.js](file:///c:/UpSkillR/Backend/services/accountDeletionService.js).
- **Top 3 viva Qs**: (1) Difference between `secure_url` and `public_id`? (2) Why does `deleteCloudinaryAsset` retry `'raw'`? (3) How do you avoid deleting Google OAuth avatars?

#### 4. Document Generation & Download
- **One-sentence concept**: On-demand `sharp` + `qrcode` certificate PNG compositing, lossless `%PDF-1.4` packaging, and authenticated `Content-Disposition: attachment` Blob streaming.
- **Why we use it**: Cross-origin Cloudinary URLs open preview tabs instead of downloading PDFs and cannot check learner ownership.
- **5-step flow**: Learner clicks Download → `certificateDownload.js` fetches `/api/certificates/:id/download` with JWT → Backend checks `cert.learnerId === req.user.id` → Fetches Cloudinary PNG & builds `%PDF-1.4` (`zlib`) → Browser saves via same-origin `Blob` URL.
- **Key files**: [certificateService.js](file:///c:/UpSkillR/Backend/services/certificateService.js), [certificatePdf.js](file:///c:/UpSkillR/Backend/utils/certificatePdf.js), [certificateController.js](file:///c:/UpSkillR/Backend/controller/certificateController.js), [documentProxyHelper.js](file:///c:/UpSkillR/Backend/utils/documentProxyHelper.js), [certificateDownload.js](file:///c:/UpSkillR/Frontend/src/utils/certificateDownload.js).
- **Top 3 viva Qs**: (1) Why expose `Content-Disposition` in CORS? (2) Generation vs Download difference? (3) How does `documentProxyHelper` recover from Cloudinary `401`?

#### 5. Email Functionality
- **One-sentence concept**: Synchronous transactional email dispatch via pooled IPv4 `nodemailer` over Gmail SSL (`smtp.gmail.com:465`).
- **Why we use it**: Reliable inbox delivery for OTPs, OAuth advisories, instructor application decisions, and automated 6h inactivity warnings.
- **5-step flow**: Event triggers controller/service → Template sanitizes inputs with `escapeHtml()` → `getEmailTransporter()` reuses pooled port-465 socket → `await transporter.sendMail()` → Caller handles success/failure cleanly (rollback/retry/non-fatal).
- **Key files**: [emailService.js](file:///c:/UpSkillR/Backend/services/emailService.js), [authController.js](file:///c:/UpSkillR/Backend/controller/authController.js), [inactivityService.js](file:///c:/UpSkillR/Backend/services/inactivityService.js), [adminInstructorController.js](file:///c:/UpSkillR/Backend/controller/adminInstructorController.js).
- **Top 3 viva Qs**: (1) Why `family: 4` & `pool: true`? (2) What happens if SMTP fails during `forgotPassword` or `inactivityService`? (3) Do course notifications send emails?

#### 6. Email Verification Code / OTP
- **One-sentence concept**: CSPRNG (`crypto.randomInt`) 6-digit OTPs hashed with keyed HMAC-SHA256, bounded TTLs, 5-attempt lockouts, and single-use consumption.
- **Why we use it**: Confirms real email ownership before creating accounts, resetting passwords, or permanently wiping learner data.
- **5-step flow**: Form submit → Rate limit & validation → Generate CSPRNG OTP & HMAC challenge → Email OTP → Verify timing-safe hash, expiry & attempt limit before executing DB mutation.
- **Key files**: [statelessSignupOtp.js](file:///c:/UpSkillR/Backend/utils/statelessSignupOtp.js), [authController.js](file:///c:/UpSkillR/Backend/controller/authController.js), [learnerController.js](file:///c:/UpSkillR/Backend/controller/learnerController.js), [accountDeletionService.js](file:///c:/UpSkillR/Backend/services/accountDeletionService.js).
- **Top 3 viva Qs**: (1) Why is Signup OTP stateless (no DB write until verified)? (2) What does registration `binding` prevent? (3) Compare Signup OTP vs Forgot-Password OTP.

#### 7. Video Streaming & Media Delivery
- **One-sentence concept**: Dual-tier video pipeline preferring Mux direct uploads + Adaptive Bitrate HLS (`.m3u8` via `hls.js`) with Cloudinary/local MP4 fallback and 80% anti-skip enforcement.
- **Why we use it**: Avoids buffering Express RAM on 2GB video uploads and delivers adaptive mobile/desktop quality with strict watch tracking.
- **5-step flow**: `POST /upload-credentials` returns Mux URL (or Cloudinary fallback) → Browser uploads directly → `muxPlaybackId` saved in `Course` → Enrolled learner fetches `/learning` → `VideoLesson.jsx` plays `.m3u8` via `hls.js` + syncs watched intervals.
- **Key files**: [mediaController.js](file:///c:/UpSkillR/Backend/controller/mediaController.js), [courseContentController.js](file:///c:/UpSkillR/Backend/controller/courseContentController.js), [courseController.js](file:///c:/UpSkillR/Backend/controller/courseController.js), [VideoLesson.jsx](file:///c:/UpSkillR/Frontend/src/pages/CourseWorkspace/components/VideoLesson.jsx).
- **Top 3 viva Qs**: (1) Does Express handle `206 Partial Content` directly? (2) How do Chrome vs Safari decode `.m3u8`? (3) How does the 80% anti-skip scrubber work?

#### 8. Non-Functional Requirements (NFR)
- **One-sentence concept**: Architectural quality attributes covering security, performance, scalability, reliability, maintainability, usability, responsiveness, data integrity, error handling, and accessibility.
- **Why we use it**: Ensures UpSkillR is safe against IDOR/tampering, resilient against partial failures, fast on DB reads, and usable across desktop/tablet/mobile browsers.
- **5-step summary**: Unique DB indexes + transactions protect integrity → `protect` + RBAC + ownership enforce security → `.lean()` + `Promise.all` + Mux/Cloudinary optimize speed → `DeletionJob` + retries handle failures → CSS breakpoints (`1440px`/`1023px`/`767px`) + `:focus-visible` ensure UI quality.
- **Key files**: [server.js](file:///c:/UpSkillR/Backend/server.js), [authMiddleware.js](file:///c:/UpSkillR/Backend/middleware/authMiddleware.js), [rankingUtils.js](file:///c:/UpSkillR/Backend/utils/rankingUtils.js), [Bookmark.js](file:///c:/UpSkillR/Backend/model/Bookmark.js), [index.css](file:///c:/UpSkillR/Frontend/src/index.css), [AGENTS.md](file:///c:/UpSkillR/AGENTS.md).
- **Top 3 viva Qs**: (1) What prevents multi-node horizontal scaling today? (2) Name three real security gaps found in our audit (CORS, `helmet`, `preview-proxy` / `mux-webhook`). (3) How do partial unique indexes protect `bookmarks`?
