const mongoose = require('mongoose');

const certificateFileSchema = new mongoose.Schema(
  {
    url: { type: String, default: '' },
    publicId: { type: String, default: '' },
    originalName: { type: String, default: '' },
    size: { type: Number, default: 0 },
    mimeType: { type: String, default: '' }
  },
  { _id: false }
);

const activityLogEntrySchema = new mongoose.Schema(
  {
    action: { type: String, required: true, trim: true },
    details: { type: String, default: '', trim: true },
    actorName: { type: String, default: 'System', trim: true },
    actorRole: { type: String, default: 'system', trim: true },
    statusAfter: { type: String, default: '', trim: true },
    createdAt: { type: Date, default: Date.now }
  },
  { _id: true }
);

const emailNotificationEntrySchema = new mongoose.Schema(
  {
    type: { type: String, required: true, trim: true },
    recipient: { type: String, default: '', trim: true },
    subject: { type: String, default: '', trim: true },
    status: { type: String, enum: ['sent', 'failed'], required: true },
    error: { type: String, default: '' },
    messageId: { type: String, default: '' },
    sentAt: { type: Date, default: Date.now }
  },
  { _id: true }
);

const certificationSchema = new mongoose.Schema(
  {
    name: { type: String, default: '' },
    issuingOrganization: { type: String, default: '' },
    issueDate: { type: String, default: '' },
    expirationDate: { type: String, default: '' },
    doesNotExpire: { type: Boolean, default: false },
    credentialId: { type: String, default: '' },
    credentialUrl: { type: String, default: '' },
    certificateFile: { type: certificateFileSchema, default: () => ({}) }
  },
  { _id: true }
);

const instructorApplicationSchema = new mongoose.Schema(
  {
    instructorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Instructor',
      unique: true,
      sparse: true
    },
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
      default: 'instructor',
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
    designation: {
      type: String,
      default: ''
    },
    bio: {
      type: String,
      default: ''
    },
    keySkills: {
      type: [String],
      default: []
    },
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
    passwordChangedAt: {
      type: Date,
      select: false,
      default: null
    },
    applicationStatus: {
      type: String,
      enum: ['not_started', 'draft', 'submitted', 'pending', 'changes_requested', 'approved', 'rejected'],
      default: 'not_started'
    },
    currentSection: {
      type: Number,
      default: 1
    },
    // 1. Personal Information (Application-specific onboarding details)
    personalInfo: {
      phone: { type: String, default: '' },
      country: { type: String, default: 'India' },
      countryCode: { type: String, default: '+91' },
      professionalTitle: { type: String, default: '' },
      professionalTitleOther: { type: String, default: '' },
      location: { type: String, default: '' },
      languagesKnown: { type: [String], default: [] }
    },
    // 2. Professional Information (Application-specific background details)
    professionalInfo: {
      currentRole: { type: String, default: '' },
      organization: { type: String, default: '' },
      yearsOfExperience: { type: String, default: '' },
      linkedinUrl: { type: String, default: '' },
      websiteUrl: { type: String, default: '' }
    },
    // 3. Education
    education: {
      degree: { type: String, default: '' },
      degreeOther: { type: String, default: '' },
      fieldOfStudy: { type: String, default: '' },
      fieldOfStudyOther: { type: String, default: '' },
      institution: { type: String, default: '' },
      graduationYear: { type: String, default: '' }
    },
    // 4. Teaching Experience
    teachingExperience: {
      priorExperience: { type: String, default: '' },
      targetStudentLevel: { type: String, default: '' },
      preferredTeachingStyle: { type: String, default: '' },
      preferredTeachingStyles: { type: [String], default: [] },
      preferredTeachingStyleOther: { type: String, default: '' },
      primaryTeachingStyle: { type: String, default: '' },
      primaryTeachingStyles: { type: [String], default: [] },
      primaryTeachingStyleOther: { type: String, default: '' },
      sampleVideoLinks: { type: [String], default: [] },
      sampleVideoUrl: { type: String, default: '' }
    },
    // 5. Courses & Expertise
    coursesExpertise: {
      primaryCategory: { type: String, default: '' },
      primaryCategoryOther: { type: String, default: '' },
      proposedCourseTitle: { type: String, default: '' },
      proposedCourseDesc: { type: String, default: '' },
      targetAudience: { type: String, default: '' },
      certifications: { type: [certificationSchema], default: [] }
    },
    // 6. Documents
    documents: {
      idDocumentRef: { type: String, default: '' },
      resume: {
        url: { type: String, default: '' },
        publicId: { type: String, default: '' },
        originalName: { type: String, default: '' },
        size: { type: Number, default: 0 },
        mimeType: { type: String, default: '' }
      },
      additionalNotes: { type: String, default: '' }
    },
    submittedAt: {
      type: Date,
      default: null
    },
    resubmittedAt: {
      type: Date,
      default: null
    },
    reviewNotes: {
      type: String,
      default: ''
    },
    rejectionReason: {
      type: String,
      default: ''
    },
    rejectedAt: {
      type: Date,
      default: null
    },
    rejectedBy: {
      type: String,
      default: ''
    },
    changesRequestedReason: {
      type: String,
      default: ''
    },
    changesRequestedAt: {
      type: Date,
      default: null
    },
    changesRequestedBy: {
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
    activityLog: {
      type: [activityLogEntrySchema],
      default: []
    },
    emailNotifications: {
      type: [emailNotificationEntrySchema],
      default: []
    }
  },
  { timestamps: true }
);

instructorApplicationSchema.index({ applicationStatus: 1, submittedAt: -1, updatedAt: -1 });
instructorApplicationSchema.index({ applicationStatus: 1, approvedAt: -1, updatedAt: -1 });
instructorApplicationSchema.index({ applicationStatus: 1, updatedAt: -1 });

const { stripInternalSchemaFields } = require('../utils/serializers');
instructorApplicationSchema.set('toJSON', { transform: stripInternalSchemaFields });

module.exports = mongoose.model(
  'InstructorApplication',
  instructorApplicationSchema,
  'instructorApplications'
);
