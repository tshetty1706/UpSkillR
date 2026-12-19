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
    select: false,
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
    select: false,
    default: null
  },
  githubId: {
    type: String,
    select: false,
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
    select: false,
    default: null
  },
  otpExpiresAt: {
    type: Date,
    select: false,
    default: null
  },
  otpPurpose: {
    type: String,
    enum: ['signup', 'login', null],
    select: false,
    default: null
  },
  otpAttempts: {
    type: Number,
    select: false,
    default: 0
  },
  otpChallengeId: {
    type: String,
    select: false,
    default: null
  },
  otpResendCooldownUntil: {
    type: Date,
    select: false,
    default: null
  },
  resetPasswordOtp: {
    type: String,
    select: false,
    default: null
  },
  resetPasswordExpires: {
    type: Date,
    select: false,
    default: null
  },
  resetPasswordAttempts: {
    type: Number,
    select: false,
    default: 0
  },
  resetPasswordCooldown: {
    type: Date,
    select: false,
    default: null
  },
  deleteAccountOtp: {
    type: String,
    select: false,
    default: null
  },
  deleteAccountOtpExpires: {
    type: Date,
    select: false,
    default: null
  },
  deleteAccountOtpAttempts: {
    type: Number,
    select: false,
    default: 0
  },
  deleteAccountOtpCooldown: {
    type: Date,
    select: false,
    default: null
  },
  deleteAccountOtpPurpose: {
    type: String,
    select: false,
    default: 'ACCOUNT_DELETION'
  },
  deleteAccountAuthToken: {
    type: String,
    select: false,
    default: null
  },
  deleteAccountAuthExpires: {
    type: Date,
    select: false,
    default: null
  },
  deleteAccountAuthUsed: {
    type: Boolean,
    select: false,
    default: false
  },
  deletionStatus: {
    type: String,
    enum: ['active', 'pending_deletion', 'deleted', null],
    select: false,
    default: 'active'
  },
  passwordChangedAt: {
    type: Date,
    select: false,
    default: null
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

const { stripInternalSchemaFields } = require('../utils/serializers');
learnerSchema.set('toJSON', { transform: stripInternalSchemaFields });
learnerSchema.set('toObject', { transform: (_doc, ret) => { delete ret.__v; return ret; } });

learnerSchema.index({ lastCheckInDate: -1, createdAt: -1 });
learnerSchema.index({ createdAt: -1 });

module.exports = mongoose.model('Learner', learnerSchema, 'learners');
