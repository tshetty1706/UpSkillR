const jwt = require('jsonwebtoken');
const { Instructor, Learner } = require('../model/User');
const InstructorApplication = require('../model/InstructorApplication');
const { clearAuthCookies } = require('../utils/authCookie');

const JWT_SECRET = process.env.JWT_SECRET || 'upskillr_jwt_secret_key_2026_super_secure';

const applyNoStoreHeaders = (res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
};

/**
 * Protect middleware: validates JWT token and establishes authenticated user.
 *
 * Requirements:
 * - Missing token -> 401
 * - Invalid, expired, or malformed token -> 401
 * - Establishes normalized req.user
 * - Verifies user account still exists in MongoDB on every request
 * - Checks passwordChangedAt to invalidate tokens issued before password reset
 * - Never trusts client-supplied user identity
 */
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
    return res.status(401).json({
      success: false,
      code: 'AUTH_TOKEN_MISSING',
      message: 'Unauthorized. Access token missing or empty.'
    });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);

    if (!decoded || !decoded.id) {
      clearAuthCookies(res);
      return res.status(401).json({
        success: false,
        code: 'INVALID_TOKEN_PAYLOAD',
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

    // Verify user exists in the matching role collection and has not been deleted
    // Use .lean() and cache decoded DB records on req._authContext so downstream
    // middleware/controllers (requireSubmittedInstructor, getCurrentUser) avoid repeat queries.
    let user = null;
    const authContext = {};
    if (decoded.role === 'learner') {
      user = await Learner.findById(decoded.id)
        .select('passwordChangedAt deletionStatus')
        .lean();
      authContext.learnerDoc = user;
    } else if (decoded.role === 'instructor') {
      const appDoc = await InstructorApplication.findById(decoded.id)
        .select('passwordChangedAt instructorId applicationStatus changesRequestedReason rejectionReason')
        .lean();
      if (appDoc) {
        user = appDoc;
        authContext.applicationDoc = appDoc;
        if (appDoc.instructorId) {
          authContext.instructorDoc = await Instructor.findById(appDoc.instructorId)
            .select('accountStatus isApproved applicationId pauseReason')
            .lean();
        }
      } else {
        const inst = await Instructor.findById(decoded.id)
          .select('accountStatus isApproved applicationId pauseReason')
          .lean();
        if (inst) {
          authContext.instructorDoc = inst;
          if (inst.applicationId) {
            authContext.applicationDoc = await InstructorApplication.findById(inst.applicationId)
              .select('passwordChangedAt instructorId applicationStatus changesRequestedReason rejectionReason')
              .lean();
          }
          user = {
            _id: inst._id,
            passwordChangedAt: authContext.applicationDoc?.passwordChangedAt,
            accountStatus: inst.accountStatus
          };
        }
      }
    } else {
      user = await Learner.findById(decoded.id)
        .select('passwordChangedAt deletionStatus')
        .lean();
      if (!user) {
        user = await InstructorApplication.findById(decoded.id)
          .select('passwordChangedAt instructorId applicationStatus')
          .lean();
        if (user) authContext.applicationDoc = user;
      }
      if (!user) {
        user = await Instructor.findById(decoded.id)
          .select('accountStatus isApproved applicationId')
          .lean();
        if (user) authContext.instructorDoc = user;
      }
    }

    if (!user) {
      clearAuthCookies(res);
      return res.status(401).json({
        success: false,
        code: 'ACCOUNT_NOT_FOUND',
        message: 'Unauthorized. Account not found or has been permanently deleted.'
      });
    }

    if (user.deletionStatus === 'pending_deletion' && !req.originalUrl?.includes('/delete-account/confirm')) {
      clearAuthCookies(res);
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_PENDING_DELETION',
        message: 'This account is pending deletion and cannot perform operations.'
      });
    }

    if (user.passwordChangedAt && decoded.iat) {
      const changedTimestamp = parseInt(user.passwordChangedAt.getTime() / 1000, 10);
      if (decoded.iat < changedTimestamp) {
        clearAuthCookies(res);
        return res.status(401).json({
          success: false,
          code: 'PASSWORD_CHANGED',
          message: 'Your password was recently changed. Please log in again.'
        });
      }
    }

    // Establish normalized authenticated user
    req.token = token;
    req._authContext = authContext;
    req.user = {
      id: decoded.id.toString(),
      _id: decoded.id.toString(),
      email: decoded.email,
      role: decoded.role,
      fullName: decoded.fullName,
      isVerified: decoded.isVerified,
      applicationStatus: decoded.applicationStatus,
      accountStatus: decoded.role === 'instructor'
        ? (authContext.instructorDoc?.accountStatus || user.accountStatus || 'active')
        : undefined,
      iat: decoded.iat
    };

    next();
  } catch (error) {
    clearAuthCookies(res);
    return res.status(401).json({
      success: false,
      code: 'INVALID_OR_EXPIRED_TOKEN',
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
 * Require Approved Active Instructor role authorization for Course/Dashboard operations.
 * Validates role === 'instructor', verifies in DB that accountStatus !== 'paused',
 * and verifies applicationStatus === 'approved'.
 */
const requireSubmittedInstructor = async (req, res, next) => {
  if (!req.user || req.user.role !== 'instructor') {
    return res.status(403).json({
      success: false,
      message: 'Access denied. Only registered instructors can perform this action.'
    });
  }

  try {
    let instructor = req._authContext?.instructorDoc || null;
    let application = req._authContext?.applicationDoc || null;

    if (!instructor && !application) {
      const [directInst, directApp] = await Promise.all([
        Instructor.findById(req.user.id).select('accountStatus isApproved applicationId').lean(),
        InstructorApplication.findById(req.user.id).select('applicationStatus instructorId').lean()
      ]);
      instructor = directInst;
      application = directApp;
    }
    if (!application && instructor?.applicationId) {
      application = await InstructorApplication.findById(instructor.applicationId)
        .select('applicationStatus instructorId')
        .lean();
    }
    if (!instructor && application?.instructorId) {
      instructor = await Instructor.findById(application.instructorId)
        .select('accountStatus isApproved applicationId')
        .lean();
    }

    if (!instructor && !application) {
      return res.status(401).json({
        success: false,
        message: 'Instructor account not found.'
      });
    }

    if (instructor && instructor.accountStatus === 'paused') {
      return res.status(403).json({
        success: false,
        isPaused: true,
        accountStatus: 'paused',
        message: 'Your instructor account has temporarily been paused by the administrator. Please contact the admin for further assistance.'
      });
    }

    const applicationStatus = instructor?.isApproved
      ? 'approved'
      : (application ? application.applicationStatus : 'not_started');
    if (!instructor?.isApproved && applicationStatus !== 'approved') {
      return res.status(403).json({
        success: false,
        message: 'Access denied. Your instructor application must be approved by an administrator before accessing dashboard features.',
        applicationStatus
      });
    }
    req.user.applicationStatus = applicationStatus;
    req.user.accountStatus = instructor?.accountStatus || 'active';

    // Track course-content mutations (videos, PDFs, resources, lessons, quizzes, assessments)
    if (
      ['POST', 'PUT', 'PATCH'].includes(req.method) &&
      req.baseUrl === '/api/courses' &&
      !req.originalUrl.includes('/notifications') &&
      !req.originalUrl.includes('/messages')
    ) {
      res.on('finish', () => {
        if (res.statusCode >= 200 && res.statusCode < 400) {
          const { recordInstructorContentActivity } = require('../services/inactivityService');
          recordInstructorContentActivity(req.user.id, req.params?.courseId || req.params?.id || null);
        }
      });
    }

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
