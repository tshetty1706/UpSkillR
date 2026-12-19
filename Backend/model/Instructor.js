const mongoose = require('mongoose');

const instructorSchema = new mongoose.Schema({
  applicationId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'InstructorApplication',
    required: true,
    unique: true
  },
  role: {
    type: String,
    default: 'instructor',
    immutable: true
  },
  isVerified: {
    type: Boolean,
    default: true
  },
  avatar: {
    type: String,
    default: ''
  },
  avatarPublicId: {
    type: String,
    default: ''
  },
  isApproved: {
    type: Boolean,
    default: true
  },
  accountStatus: {
    type: String,
    enum: ['active', 'paused'],
    default: 'active'
  },
  pausedAt: {
    type: Date,
    default: null
  },
  pausedBy: {
    type: String,
    default: ''
  },
  pauseReason: {
    type: String,
    default: ''
  },
  approvedAt: {
    type: Date,
    default: null
  },
  approvedBy: {
    type: String,
    default: ''
  },
  lastContentActivityAt: {
    type: Date,
    default: null
  },
  inactivityMonitoring: {
    warningsSent: { type: Number, enum: [0, 1, 2], default: 0 },
    warning1SentAt: { type: Date, default: null },
    warning2SentAt: { type: Date, default: null },
    scheduledPauseAt: { type: Date, default: null },
    lastWarningAt: { type: Date, default: null },
    status: { type: String, enum: ['active', 'warning_1', 'warning_2', 'paused'], default: 'active' },
    lastCheckedAt: { type: Date, default: null }
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

instructorSchema.index({ isApproved: 1, createdAt: -1 });
instructorSchema.index({ accountStatus: 1 });

const { stripInternalSchemaFields } = require('../utils/serializers');
instructorSchema.set('toJSON', { transform: stripInternalSchemaFields });

module.exports = mongoose.model('Instructor', instructorSchema, 'instructors');
