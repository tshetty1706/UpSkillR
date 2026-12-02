const jwt = require('jsonwebtoken');
const { Instructor, Learner } = require('../model/User');
const InstructorApplication = require('../model/InstructorApplication');

const JWT_SECRET = process.env.JWT_SECRET || 'upskillr_jwt_secret_key_2026_super_secure';

/**
 * Protect middleware: validates JWT token and establishes authenticated user.
 *
 * Requirements:
 * - Missing token -> 401
 * - Invalid, expired, or malformed token -> 401
 * - Establishes normalized req.user
 * - Checks passwordChangedAt to invalidate tokens issued before password reset
 * - Never trusts client-supplied user identity
 */
const protect = async (req, res, next) => {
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
    return res.status(401).json({
      success: false,
      message: 'Unauthorized. Access token missing or empty.'
    });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);

    if (!decoded || !decoded.id) {
      return res.status(401).json({
        success: false,
        message: 'Unauthorized. Invalid token payload.'
      });
    }

    if (decoded.role === 'admin' && decoded.id === 'admin' && process.env.ADMIN_EMAIL && decoded.email === process.env.ADMIN_EMAIL.toLowerCase().trim()) {
      req.token = token;
      req.user = {
        id: 'admin',
        _id: 'admin',
        email: decoded.email,
        role: 'admin',
        fullName: 'Administrator',
        username: process.env.ADMIN_USERNAME || 'UpskillrAdmin',
        isVerified: true,
        iat: decoded.iat
      };
      return next();
    }

    // Verify user exists and token has not been revoked by password reset or account deletion
    let user = await Learner.findById(decoded.id).select('passwordChangedAt deletionStatus');
    if (!user) {
      user = await Instructor.findById(decoded.id).select('passwordChangedAt');
    }

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Unauthorized. Account not found or has been permanently deleted.'
      });
    }

    if (user.deletionStatus === 'pending_deletion' && !req.originalUrl?.includes('/delete-account/confirm')) {
      return res.status(403).json({
        success: false,
        message: 'This account is pending deletion and cannot perform operations.'
      });
    }

    if (user.passwordChangedAt && decoded.iat) {
      const changedTimestamp = parseInt(user.passwordChangedAt.getTime() / 1000, 10);
      if (decoded.iat < changedTimestamp) {
        return res.status(401).json({
          success: false,
          message: 'Your password was recently changed. Please log in again.'
        });
      }
    }

    // Establish normalized authenticated user
    req.token = token;
    req.user = {
      id: decoded.id.toString(),
      _id: decoded.id.toString(),
      email: decoded.email,
      role: decoded.role,
      fullName: decoded.fullName,
      isVerified: decoded.isVerified,
      applicationStatus: decoded.applicationStatus,
      iat: decoded.iat
    };

    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: 'Invalid or expired token. Please log in again.'
    });
  }
};

/**
 * Generic RoleCheck middleware factory
 * @param {...string} roles - Allowed roles e.g. ('instructor')
 */
const requireRole = (...roles) => {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `Access denied. Required role: ${roles.join(' or ')}.`
      });
    }
    next();
  };
};

/**
 * Require Instructor role authorization
 */
const requireInstructor = requireRole('instructor');

/**
 * Require Learner role authorization
 */
const requireLearner = requireRole('learner');

/**
 * Require Admin role authorization
 */
const requireAdmin = requireRole('admin');

/**
 * Require Submitted Instructor role authorization for Course/Dashboard operations.
 * Validates role === 'instructor' AND verifies in DB that applicationStatus === 'submitted'.
 */
const requireSubmittedInstructor = async (req, res, next) => {
  if (!req.user || req.user.role !== 'instructor') {
    return res.status(403).json({
      success: false,
      message: 'Access denied. Only registered instructors can perform this action.'
    });
  }

  try {
    const application = await InstructorApplication.findOne({ instructorId: req.user.id });
    const applicationStatus = application ? application.applicationStatus : 'not_started';
    if (applicationStatus !== 'submitted') {
      return res.status(403).json({
        success: false,
        message: 'Access denied. Instructor application must be submitted before accessing dashboard features.',
        applicationStatus
      });
    }
    req.user.applicationStatus = applicationStatus;
    next();
  } catch (error) {
    console.error('requireSubmittedInstructor DB check error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server authorization check failed.'
    });
  }
};

module.exports = {
  protect,
  requireRole,
  requireInstructor,
  requireLearner,
  requireAdmin,
  requireSubmittedInstructor
};
