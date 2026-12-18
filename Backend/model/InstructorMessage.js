const mongoose = require('mongoose');

const instructorMessageSchema = new mongoose.Schema(
  {
    instructorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Instructor',
      required: true,
      index: true
    },
    senderRole: {
      type: String,
      enum: ['admin', 'instructor'],
      default: 'admin',
      index: true
    },
    senderName: {
      type: String,
      default: 'Administrator',
      trim: true
    },
    senderEmail: {
      type: String,
      default: '',
      trim: true
    },
    subject: {
      type: String,
      default: '',
      trim: true
    },
    message: {
      type: String,
      required: [true, 'Message content is required'],
      trim: true
    },
    isReadByInstructor: {
      type: Boolean,
      default: false,
      index: true
    },
    readAt: {
      type: Date,
      default: null
    },
    deletedByAdmin: {
      type: Boolean,
      default: false,
      index: true
    },
    deletedByInstructor: {
      type: Boolean,
      default: false,
      index: true
    },
    emailStatus: {
      type: String,
      enum: ['not_applicable', 'sent', 'failed'],
      default: 'not_applicable'
    },
    emailError: {
      type: String,
      default: ''
    },
    emailSentAt: {
      type: Date,
      default: null
    }
  },
  { timestamps: true }
);

instructorMessageSchema.index({ instructorId: 1, createdAt: -1 });
instructorMessageSchema.index({ senderRole: 1, deletedByAdmin: 1, createdAt: -1 });
instructorMessageSchema.index({ instructorId: 1, deletedByInstructor: 1, isReadByInstructor: 1, createdAt: -1 });
instructorMessageSchema.index({ instructorId: 1, deletedByAdmin: 1, createdAt: -1 });

module.exports = mongoose.model('InstructorMessage', instructorMessageSchema, 'instructor_messages');
