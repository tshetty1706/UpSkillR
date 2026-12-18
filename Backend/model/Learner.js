const mongoose = require('mongoose');

const learnerSchema = new mongoose.Schema({
  fullName: {
    type: String,
    required: [true, 'Full name is required'],
    trim: true
  },
  email: {
    type: String,
    required: [true, 'Email is required'],
    unique: true,
    lowercase: true,
    trim: true
  },
  password: {
    type: String,
    required: function () {
      return this.authProvider === 'local';
    }
  },
  role: {
    type: String,
    default: 'learner',
    immutable: true
  },
  authProvider: {
    type: String,
    enum: ['local', 'google', 'github'],
    default: 'local'
  },
  googleId: {
    type: String,
    default: null
  },
  githubId: {
    type: String,
    default: null
  },
  avatar: {
    type: String,
    default: ''
  },
  avatarPublicId: {
    type: String,
    default: ''
  },
  username: {
    type: String,
    unique: true,
    sparse: true,
    trim: true,
    lowercase: true
  },
  usernameLastChangedAt: {
    type: Date,
    default: null
  },
  bio: {
    type: String,
    default: '',
    trim: true,
    maxLength: 300
  },
  learningGoal: {
    type: String,
    default: '',
    trim: true
  },
  learningInterests: [{
    type: String
  }],
  socialLinks: {
    github: {
      type: String,
      default: '',
      trim: true
    },
    linkedin: {
      type: String,
      default: '',
      trim: true
    },
    leetcode: {
      type: String,
      default: '',
      trim: true
    },
    instagram: {
      type: String,
      default: '',
      trim: true
    },
    facebook: {
      type: String,
      default: '',
      trim: true
    },
    codeforces: {
      type: String,
      default: '',
      trim: true
    },
    geeksforgeeks: {
      type: String,
      default: '',
      trim: true
    },
    hackerrank: {
      type: String,
      default: '',
      trim: true
    }
  },
  education: [
    {
      institution: { type: String, required: true, trim: true },
      degree: { type: String, required: true, trim: true },
      fieldOfStudy: { type: String, default: '', trim: true },
      startDate: { type: String, default: '', trim: true },
      endDate: { type: String, default: '', trim: true },
      current: { type: Boolean, default: false },
      description: { type: String, default: '', trim: true }
    }
  ],
  experience: [
    {
      role: { type: String, required: true, trim: true },
      company: { type: String, required: true, trim: true },
      employmentType: { type: String, default: '', trim: true },
      startDate: { type: String, default: '', trim: true },
      endDate: { type: String, default: '', trim: true },
      current: { type: Boolean, default: false },
      location: { type: String, default: '', trim: true },
      description: { type: String, default: '', trim: true }
    }
  ],
  points: {
    type: Number,
    default: 0
  },
  currentStreak: {
    type: Number,
    default: 0
  },
  longestStreak: {
    type: Number,
    default: 0
  },
  lastCheckInDate: {
    type: Date,
    default: null
  },
  badges: [
    {
      badgeId: {
        type: String,
        required: true
      },
      name: {
        type: String,
        required: true
      },
      category: {
        type: String,
        default: 'streak'
      },
      threshold: {
        type: Number,
        required: true
      },
      unlockedAt: {
        type: Date,
        default: Date.now
      }
    }
  ],
  isVerified: {
    type: Boolean,
    default: false
  },
  verificationOtp: {
    type: String,
    default: null
  },
  otpExpiresAt: {
    type: Date,
    default: null
  },
  otpPurpose: {
    type: String,
    enum: ['signup', 'login', null],
    default: null
  },
  otpAttempts: {
    type: Number,
    default: 0
  },
  otpChallengeId: {
    type: String,
    default: null
  },
  otpResendCooldownUntil: {
    type: Date,
    default: null
  },
  resetPasswordOtp: {
    type: String,
    default: null
  },
  resetPasswordExpires: {
    type: Date,
    default: null
  },
  resetPasswordAttempts: {
    type: Number,
    default: 0
  },
  resetPasswordCooldown: {
    type: Date,
    default: null
  },
  deleteAccountOtp: {
    type: String,
    default: null
  },
  deleteAccountOtpExpires: {
    type: Date,
    default: null
  },
  deleteAccountOtpAttempts: {
    type: Number,
    default: 0
  },
  deleteAccountOtpCooldown: {
    type: Date,
    default: null
  },
  deleteAccountOtpPurpose: {
    type: String,
    default: 'ACCOUNT_DELETION'
  },
  deleteAccountAuthToken: {
    type: String,
    default: null
  },
  deleteAccountAuthExpires: {
    type: Date,
    default: null
  },
  deleteAccountAuthUsed: {
    type: Boolean,
    default: false
  },
  deletionStatus: {
    type: String,
    enum: ['active', 'pending_deletion', 'deleted', null],
    default: 'active'
  },
  passwordChangedAt: {
    type: Date,
    default: null
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

learnerSchema.index({ lastCheckInDate: -1, createdAt: -1 });
learnerSchema.index({ createdAt: -1 });

module.exports = mongoose.model('Learner', learnerSchema, 'learners');
