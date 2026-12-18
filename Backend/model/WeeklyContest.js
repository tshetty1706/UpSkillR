const mongoose = require('mongoose');

const contestQuestionSchema = new mongoose.Schema({
  questionText: { type: String, required: true, trim: true },
  options: { type: [String], required: true },
  correctOptionIndex: { type: Number, required: true, min: 0 },
  marks: { type: Number, default: 1, min: 1 }
});

const weeklyContestSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    category: { type: String, default: 'General', trim: true },
    coverImage: { type: String, default: '' },
    questions: { type: [contestQuestionSchema], default: [] },
    startTime: { type: Date, default: null },
    endTime: { type: Date, default: null },
    durationMinutes: { type: Number, default: 60, min: 15 },
    timezone: { type: String, default: 'Asia/Kolkata' },
    status: {
      type: String,
      enum: ['DRAFT', 'SCHEDULED', 'LIVE', 'COMPLETED', 'CANCELLED'],
      default: 'DRAFT',
      index: true
    },
    rewards: {
      first: { type: Number, default: 20, min: 0 },
      second: { type: Number, default: 10, min: 0 },
      third: { type: Number, default: 5, min: 0 }
    },
    rewardsProcessed: { type: Boolean, default: false }
  },
  { timestamps: true }
);

weeklyContestSchema.index({ status: 1, startTime: 1, endTime: 1 });
weeklyContestSchema.index({ status: 1, createdAt: -1 });
weeklyContestSchema.index({ status: 1, rewardsProcessed: 1 });
weeklyContestSchema.index({ status: 1, endTime: -1 });

module.exports = mongoose.model('WeeklyContest', weeklyContestSchema, 'weekly_contests');
