const mongoose = require('mongoose');

const adminActivitySchema = new mongoose.Schema(
  {
    adminName: { type: String, required: true, default: 'Administrator' },
    action: { type: String, required: true, trim: true },
    type: {
      type: String,
      required: true,
      enum: ['Instructor', 'Student', 'Application', 'Course', 'Configuration', 'System'],
      default: 'System'
    },
    target: { type: String, required: true, trim: true }
  },
  { timestamps: true }
);

adminActivitySchema.index({ createdAt: -1 });

module.exports = mongoose.model('AdminActivity', adminActivitySchema, 'admin_activities');
