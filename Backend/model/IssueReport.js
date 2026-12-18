const mongoose = require('mongoose');

const issueReportSchema = new mongoose.Schema(
  {
    learnerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Learner',
      required: true,
      index: true
    },
    instructorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Instructor',
      required: true,
      index: true
    },
    courseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Course',
      required: true,
      index: true
    },
    itemType: {
      type: String,
      enum: ['quiz', 'assessment', 'course'],
      default: 'quiz'
    },
    itemId: {
      type: String,
      default: ''
    },
    itemTitle: {
      type: String,
      default: '',
      trim: true
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000
    },
    status: {
      type: String,
      enum: ['Pending', 'In Progress', 'Completed'],
      default: 'Pending',
      index: true
    },
    isReadByInstructor: {
      type: Boolean,
      default: false,
      index: true
    }
  },
  { timestamps: true }
);

issueReportSchema.index({ instructorId: 1, isReadByInstructor: 1 });
issueReportSchema.index({ instructorId: 1, status: 1, createdAt: -1 });
issueReportSchema.index({ learnerId: 1, createdAt: -1 });

module.exports = mongoose.model('IssueReport', issueReportSchema, 'issue_reports');
