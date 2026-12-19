const express = require('express');
const router = express.Router();
const multer = require('multer');
const authController = require('../controller/authController');
const { protect, requireInstructor } = require('../middleware/authMiddleware');

// Multer Storage Setup for Profile Photos (In-Memory Buffer, Zero Local Disk Storage)
const photoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB limit
  fileFilter: (req, file, cb) => {
    const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (allowed.includes(file.mimetype.toLowerCase())) {
      cb(null, true);
    } else {
      cb(new Error('Invalid image file format. Only JPG, PNG, and WEBP images are allowed.'));
    }
  }
});

// Manual Authentication Routes
router.post('/signup', authController.manualSignUp);
router.post('/login', authController.manualLogin);
router.post('/logout', authController.logout);
router.get('/logout', authController.logout);

// Email Verification (Resend OTP) Routes
router.post('/send-otp', authController.sendOtp);
router.post('/verify-otp', authController.verifyOtp);
router.post('/verify-login-otp', authController.verifyLoginOtp);

// Password Reset (Option B: 6-Digit Email OTP) Routes
router.post('/forgot-password', authController.forgotPassword);
router.post('/reset-password', authController.resetPassword);

// Google OAuth Routes
router.get('/google', authController.googleOAuthRedirect);
router.get('/google/callback', authController.googleOAuthCallback);

// GitHub OAuth Routes
router.get('/github', authController.githubOAuthRedirect);
router.get('/github/callback', authController.githubOAuthCallback);
router.post('/oauth/exchange', authController.exchangeOAuthCode);

// User Profile & Account Settings Routes
router.get('/me', protect, authController.getCurrentUser);
router.get('/instructor/profile', protect, requireInstructor, authController.getInstructorProfileAndApplication);
router.put('/profile', protect, authController.updateProfile);
router.post('/change-password', protect, authController.changePassword);
router.post('/profile/upload/photo', protect, photoUpload.single('file'), authController.uploadProfilePhoto);
router.delete('/profile/upload/photo', protect, authController.removeProfilePhoto);

// Public list of instructors & specific instructor profile by ID
router.get('/instructors', authController.getInstructors);
router.get('/instructors/:id', authController.getPublicInstructorById);

module.exports = router;
