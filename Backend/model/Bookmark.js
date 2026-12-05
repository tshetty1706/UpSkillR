const mongoose = require('mongoose');

const bookmarkSchema = new mongoose.Schema({
  type: {
    type: String,
    enum: ['folder', 'bookmark'],
    default: 'bookmark',
    required: true,
    index: true
  },
  learnerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Learner',
    required: true,
    index: true
  },
  // ─── Folder-specific fields (type === 'folder') ───
  name: {
    type: String,
    required: function () { return this.type === 'folder'; },
    trim: true,
    maxlength: 100
  },
  description: {
    type: String,
    default: '',
    trim: true,
    maxlength: 300
  },
  color: {
    type: String,
    default: '#10b981'
  },
  // ─── Bookmark-specific fields (type === 'bookmark') ───
  resourceType: {
    type: String,
    enum: ['course', 'lesson', 'video', 'article', 'note', 'quiz'],
    default: 'course',
    required: function () { return this.type !== 'folder'; },
    index: true
  },
  courseId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Course',
    required: function () { return this.type !== 'folder'; },
    index: true
  },
  resourceId: {
    type: String,
    default: null
  },
  moduleId: {
    type: mongoose.Schema.Types.Mixed,
    default: null
  },
  moduleTitle: {
    type: String,
    default: '',
    trim: true
  },
  lessonId: {
    type: mongoose.Schema.Types.Mixed,
    default: null
  },
  lessonTitle: {
    type: String,
    default: '',
    trim: true
  },
  title: {
    type: String,
    required: function () { return this.type !== 'folder'; },
    trim: true
  },
  courseTitle: {
    type: String,
    default: '',
    trim: true
  },
  courseThumbnail: {
    type: String,
    default: ''
  },
  category: {
    type: String,
    default: 'General'
  },
  contentPreview: {
    type: String,
    default: '',
    trim: true
  },
  duration: {
    type: String,
    default: ''
  },
  totalMarks: {
    type: Number,
    default: null
  },
  totalQuestions: {
    type: Number,
    default: null
  },
  folderId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Bookmark',
    default: null,
    index: true
  },
  url: {
    type: String,
    default: ''
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date,
    default: Date.now
  }
});

// Unified indexes
bookmarkSchema.index({ learnerId: 1, type: 1 });
bookmarkSchema.index({ learnerId: 1, folderId: 1 });
bookmarkSchema.index(
  { learnerId: 1, name: 1 },
  { unique: true, partialFilterExpression: { type: 'folder' } }
);
bookmarkSchema.index(
  { learnerId: 1, courseId: 1, resourceId: 1, resourceType: 1 },
  { unique: true, partialFilterExpression: { type: 'bookmark' } }
);

module.exports = mongoose.model('Bookmark', bookmarkSchema, 'bookmarks');
