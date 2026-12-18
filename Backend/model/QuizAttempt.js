const mongoose = require('mongoose');

const quizAnswerSchema = new mongoose.Schema({
  questionId: { type: mongoose.Schema.Types.ObjectId, required: true },
  questionText: { type: String, required: true },
  questionType: {
    type: String,
    enum: ['mcq', 'multiple_choice', 'multiple_response', 'true_false', 'short_answer', 'long_answer'],
    required: true
  },
  options: [{ type: String }],
  optionImages: [{ type: String }],
  studentAnswer: { type: mongoose.Schema.Types.Mixed, default: '' },
  correctAnswer: { type: mongoose.Schema.Types.Mixed, default: '' },
  isCorrect: { type: Boolean, default: false },
  isAnswered: { type: Boolean, default: false },
  marksAwarded: { type: Number, default: 0 },
  maxMarks: { type: Number, default: 1 },
  feedback: { type: String, default: '' }
});

const quizGradeRecordSchema = new mongoose.Schema({
  score: { type: Number, required: true },
  maxScore: { type: Number, required: true },
  gradeResult: {
    type: String,
    enum: ['passed', 'failed', 'pending'],
    default: 'pending'
  },
  recordedBy: { type: String, default: 'Instructor' },
  recordedByRole: { type: String, default: 'instructor' },
  timestamp: { type: Date, default: Date.now },
  reason: { type: String, default: 'Initial grading' },
  feedback: { type: String, default: '' }
});

/**
 * Single consolidated collection for ALL quiz attempts (1st official attempt + all retakes).
 * Database unique partial index guarantees at most one official attempt per
 * (courseId, quizId, learnerId) even under concurrent submissions.
 */
const quizAttemptSchema = new mongoose.Schema({
  courseId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Course',
    required: true,
    index: true
  },
  moduleId: {
    type: mongoose.Schema.Types.ObjectId,
    default: null
  },
  lessonId: {
    type: mongoose.Schema.Types.ObjectId,
    default: null
  },
  quizId: {
    type: mongoose.Schema.Types.ObjectId,
    required: true,
    index: true
  },
  quizTitle: {
    type: String,
    default: 'Quiz'
  },
  learnerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Learner',
    required: true,
    index: true
  },
  learnerName: {
    type: String,
    required: true,
    trim: true
  },
  learnerEmail: {
    type: String,
    required: true,
    trim: true
  },
  startedAt: {
    type: Date,
    default: Date.now
  },
  submittedAt: {
    type: Date,
    default: null
  },
  attemptNumber: {
    type: Number,
    required: true,
    min: 1,
    default: 1
  },
  attemptType: {
    type: String,
    enum: ['OFFICIAL', 'RETAKE'],
    default: 'OFFICIAL',
    index: true
  },
  timeTakenSeconds: {
    type: Number,
    default: 0
  },
  durationMinutes: {
    type: Number,
    default: 0
  },
  isFirstAttempt: {
    type: Boolean,
    default: false
  },
  isOfficial: {
    type: Boolean,
    default: false,
    index: true
  },
  correctCount: {
    type: Number,
    default: 0
  },
  incorrectCount: {
    type: Number,
    default: 0
  },
  unansweredCount: {
    type: Number,
    default: 0
  },
  totalQuestions: {
    type: Number,
    default: 0
  },
  status: {
    type: String,
    enum: ['in_progress', 'submitted', 'graded', 'pending_review', 'expired'],
    default: 'in_progress',
    index: true
  },
  submittedDueToViolation: {
    type: Boolean,
    default: false
  },
  violationReason: {
    type: String,
    enum: ['TAB_SWITCH', 'FULLSCREEN_EXIT', 'PAGE_HIDDEN', 'REPEATED_COPY_ATTEMPT', null],
    default: null
  },
  copyWarnings: {
    type: Number,
    default: 0
  },
  violationTimestamp: {
    type: Date,
    default: null
  },
  totalScore: {
    type: Number,
    default: 0
  },
  maxScore: {
    type: Number,
    default: 0
  },
  percentage: {
    type: Number,
    default: 0
  },
  gradeResult: {
    type: String,
    enum: ['passed', 'failed', 'pending'],
    default: 'pending'
  },
  generalFeedback: {
    type: String,
    default: ''
  },
  maxAttempts: {
    type: Number,
    default: 3
  },
  cooldownUntil: {
    type: Date,
    default: null
  },
  extraAttemptsGranted: {
    type: Number,
    default: 0
  },
  manuallyMarkedComplete: {
    type: Boolean,
    default: false
  },
  appealStatus: {
    type: String,
    enum: ['none', 'pending', 'approved', 'rejected'],
    default: 'none'
  },
  appealMessage: {
    type: String,
    default: ''
  },
  appealedAt: {
    type: Date,
    default: null
  },
  auditLog: [
    {
      action: { type: String, required: true },
      performedBy: { type: String, default: 'Instructor' },
      performedByRole: { type: String, default: 'instructor' },
      reason: { type: String, required: true },
      timestamp: { type: Date, default: Date.now }
    }
  ],
  answers: [quizAnswerSchema],
  gradeRecords: [quizGradeRecordSchema]
}, {
  timestamps: true
});

// Prevent duplicate official quiz attempts for the same learner & quiz
quizAttemptSchema.index(
  { courseId: 1, quizId: 1, learnerId: 1 },
  {
    unique: true,
    partialFilterExpression: { isOfficial: true }
  }
);

// Prevent duplicate attempt numbers per learner & quiz
quizAttemptSchema.index(
  { courseId: 1, quizId: 1, learnerId: 1, attemptNumber: 1 },
  { unique: true }
);

quizAttemptSchema.index({ quizId: 1, learnerId: 1, status: 1 });
quizAttemptSchema.index({ quizId: 1, isOfficial: 1, status: 1, totalScore: -1 });
quizAttemptSchema.index({ courseId: 1, learnerId: 1 });
quizAttemptSchema.index({ courseId: 1, status: 1, submittedAt: 1 });
quizAttemptSchema.index({ quizId: 1, status: 1, submittedAt: -1 });

module.exports = mongoose.model('QuizAttempt', quizAttemptSchema, 'quiz_attempts');
