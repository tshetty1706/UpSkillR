const crypto = require('crypto');

const SIGNUP_OTP_SECRET =
  process.env.SIGNUP_OTP_SECRET ||
  process.env.RESET_TOKEN_SECRET ||
  process.env.JWT_SECRET ||
  'upskillr_jwt_secret_key_2026_super_secure';

const OTP_TTL_MS = 30 * 1000;
const RESEND_COOLDOWN_MS = 30 * 1000;
const MAX_OTP_ATTEMPTS = 5;
const CHALLENGE_TRACKER_RETENTION_MS = 10 * 60 * 1000;

// Ephemeral challenge state keyed ONLY by opaque random UUID (zero PII or registration fields)
const challengeState = new Map();

const pruneExpiredChallenges = () => {
  const now = Date.now();
  for (const [cid, entry] of challengeState.entries()) {
    if (!entry || now > entry.retainUntil) {
      challengeState.delete(cid);
    }
  }
};

const timingSafeEqualHex = (hexA, hexB) => {
  if (typeof hexA !== 'string' || typeof hexB !== 'string') return false;
  if (hexA.length !== hexB.length || hexA.length === 0) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(hexA, 'utf8'), Buffer.from(hexB, 'utf8'));
  } catch {
    return false;
  }
};

const hashIdentifier = (value) => {
  return crypto
    .createHmac('sha256', SIGNUP_OTP_SECRET)
    .update(String(value || ''))
    .digest('hex');
};

const validateSignupPayload = ({ fullName, email, password, role }) => {
  if (typeof fullName !== 'string' || !fullName.trim()) {
    return { valid: false, status: 400, message: 'Please provide full name, email, and password.' };
  }
  if (typeof email !== 'string' || !email.trim()) {
    return { valid: false, status: 400, message: 'Please provide full name, email, and password.' };
  }
  if (typeof password !== 'string' || !password) {
    return { valid: false, status: 400, message: 'Please provide full name, email, and password.' };
  }

  const trimmedName = fullName.trim();
  const normalizedEmail = email.toLowerCase().trim();
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(normalizedEmail)) {
    return { valid: false, status: 400, message: 'Please provide a valid email address.' };
  }

  if (password.length < 8) {
    return { valid: false, status: 400, message: 'Password must be at least 8 characters long.' };
  }

  if (role !== undefined && role !== 'learner' && role !== 'instructor') {
    return { valid: false, status: 400, message: 'Invalid account role selected.' };
  }

  const normalizedRole = role === 'instructor' ? 'instructor' : 'learner';

  return {
    valid: true,
    fullName: trimmedName,
    email: normalizedEmail,
    password,
    role: normalizedRole
  };
};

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

const signTokenPayload = (payloadObj) => {
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SIGNUP_OTP_SECRET)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
};

const verifyTokenSignature = (token) => {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', SIGNUP_OTP_SECRET)
    .update(payloadB64)
    .digest('base64url');

  if (!timingSafeEqualHex(sigB64, expectedSig)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!parsed || parsed.v !== 1 || parsed.purpose !== 'signup' || !parsed.cid) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
};

const createSignupOtpChallenge = ({ fullName, email, password, role }) => {
  pruneExpiredChallenges();

  const otpCode = crypto.randomInt(100000, 1000000).toString();
  const cid = crypto.randomUUID();
  const now = Date.now();
  const exp = now + OTP_TTL_MS;
  const resendAt = now + RESEND_COOLDOWN_MS;
  const binding = computeRegistrationBinding({ fullName, email, password, role });
  const otpProof = computeOtpProof({ cid, otp: otpCode, binding, iat: now, exp });

  const verificationToken = signTokenPayload({
    v: 1,
    purpose: 'signup',
    cid,
    binding,
    iat: now,
    exp,
    resendAt,
    otpProof
  });

  challengeState.set(cid, {
    attempts: 0,
    used: false,
    retainUntil: now + CHALLENGE_TRACKER_RETENTION_MS
  });

  return {
    otpCode,
    challengeId: cid,
    verificationToken,
    expiresInSeconds: Math.floor(OTP_TTL_MS / 1000)
  };
};

const validateSignupResendChallenge = ({ verificationToken, fullName, email, password, role }) => {
  pruneExpiredChallenges();

  const decoded = verifyTokenSignature(verificationToken);
  if (!decoded) {
    return {
      allowed: false,
      status: 400,
      message: 'Invalid or expired verification session. Please restart registration.'
    };
  }

  const state = challengeState.get(decoded.cid);
  if (state?.used) {
    return {
      allowed: false,
      status: 400,
      message: 'This verification session is no longer valid. Please restart registration.'
    };
  }

  const expectedBinding = computeRegistrationBinding({ fullName, email, password, role });
  if (!timingSafeEqualHex(decoded.binding, expectedBinding)) {
    return {
      allowed: false,
      status: 400,
      message: 'Registration details do not match this verification session. Please restart registration.'
    };
  }

  const now = Date.now();
  if (decoded.resendAt && now < decoded.resendAt) {
    const retryAfter = Math.max(1, Math.ceil((decoded.resendAt - now) / 1000));
    return {
      allowed: false,
      status: 429,
      retryAfter,
      message: `Please wait ${retryAfter} seconds before requesting a new code.`
    };
  }

  // Invalidate superseded challenge immediately
  if (state) {
    state.used = true;
  } else {
    challengeState.set(decoded.cid, {
      attempts: 0,
      used: true,
      retainUntil: now + CHALLENGE_TRACKER_RETENTION_MS
    });
  }

  return { allowed: true };
};

const verifySignupOtpChallenge = ({
  verificationToken,
  challengeId,
  otp,
  fullName,
  email,
  password,
  role
}) => {
  pruneExpiredChallenges();

  const decoded = verifyTokenSignature(verificationToken);
  if (!decoded) {
    return {
      valid: false,
      status: 400,
      message: 'Invalid or expired verification session. Please sign up again.'
    };
  }

  if (challengeId && decoded.cid !== challengeId) {
    return {
      valid: false,
      status: 400,
      message: 'This verification challenge is no longer valid. Please use the newest code sent to your email.'
    };
  }

  const now = Date.now();
  let state = challengeState.get(decoded.cid);
  if (!state) {
    state = {
      attempts: 0,
      used: false,
      retainUntil: now + CHALLENGE_TRACKER_RETENTION_MS
    };
    challengeState.set(decoded.cid, state);
  }

  if (state.used) {
    return {
      valid: false,
      status: 400,
      message: 'This verification session has already been used or replaced. Please sign up again.'
    };
  }

  if (state.attempts >= MAX_OTP_ATTEMPTS) {
    return {
      valid: false,
      status: 429,
      message: 'Too many incorrect attempts. Please request a new verification code.'
    };
  }

  const expectedBinding = computeRegistrationBinding({ fullName, email, password, role });
  if (!timingSafeEqualHex(decoded.binding, expectedBinding)) {
    return {
      valid: false,
      status: 400,
      message: 'Submitted registration details do not match the verification request.'
    };
  }

  if (!decoded.exp || now > decoded.exp) {
    return {
      valid: false,
      status: 400,
      isExpired: true,
      message: 'Verification code has expired. Please request a new code.'
    };
  }

  const cleanOtp = String(otp || '').trim();
  const expectedOtpProof = computeOtpProof({
    cid: decoded.cid,
    otp: cleanOtp,
    binding: expectedBinding,
    iat: decoded.iat,
    exp: decoded.exp
  });

  if (!timingSafeEqualHex(decoded.otpProof, expectedOtpProof)) {
    state.attempts += 1;
    if (state.attempts >= MAX_OTP_ATTEMPTS) {
      state.used = true;
      return {
        valid: false,
        status: 429,
        attemptsLeft: 0,
        message: 'Too many incorrect attempts. Please request a new verification code.'
      };
    }
    return {
      valid: false,
      status: 400,
      attemptsLeft: Math.max(0, MAX_OTP_ATTEMPTS - state.attempts),
      message: 'Invalid verification code. Please check and try again.'
    };
  }

  // Consume synchronously to prevent concurrent replay
  state.used = true;
  return { valid: true, cid: decoded.cid };
};

module.exports = {
  OTP_TTL_MS,
  RESEND_COOLDOWN_MS,
  MAX_OTP_ATTEMPTS,
  hashIdentifier,
  validateSignupPayload,
  createSignupOtpChallenge,
  validateSignupResendChallenge,
  verifySignupOtpChallenge
};
