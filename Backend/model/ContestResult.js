const mongoose = require('mongoose');

/**
 * Dedicated collection (`contest_results`) for Weekly Contest participation,
 * grading, security violations, rankings, and reward allocation.
 * Strictly separated from course module `QuizAttempt` (`quiz_attempts`).
 */
const contestResultSchema = new mongoose.Schema(
  {
    contestId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'WeeklyContest',
      required: true,
      index: true
    },
    contestQuizId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true
    },
    contestTitle: {
      type: String,
      default: '',
      trim: true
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
      default: '',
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
    timeTakenSeconds: {
      type: Number,
      default: 0,
      min: 0
    },
    totalScore: {
      type: Number,
      default: 0,
      min: 0
    },
    maxScore: {
      type: Number,
      default: 0,
      min: 0
    },
    percentage: {
      type: Number,
      default: 0,
      min: 0,
      max: 100
    },
    passed: {
      type: Boolean,
      default: false
    },
    status: {
      type: String,
      enum: ['in_progress', 'submitted', 'graded', 'disqualified'],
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
      default: 0,
      min: 0
    },
    violationTimestamp: {
      type: Date,
      default: null
    },
    finalRank: {
      type: Number,
      default: null,
      min: 1
    },
    rewardPointsAwarded: {
      type: Number,
      default: 0,
      min: 0
    },
    answers: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    },
    migratedFromQuizAttemptId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null
    }
  },
  {
    timestamps: true
  }
);

// Prevent duplicate contest results for the same learner in a contest
contestResultSchema.index({ contestId: 1, learnerId: 1 }, { unique: true });

// Efficient contest ranking and leaderboard queries
contestResultSchema.index({
  contestId: 1,
  status: 1,
  submittedDueToViolation: 1,
  totalScore: -1,
  timeTakenSeconds: 1,
  submittedAt: 1
});

// Efficient learner contest history queries
contestResultSchema.index({ learnerId: 1, status: 1, submittedAt: -1 });

// Efficient finalized rank queries
contestResultSchema.index({ contestId: 1, finalRank: 1 });

module.exports = mongoose.model('ContestResult', contestResultSchema, 'contest_results');
