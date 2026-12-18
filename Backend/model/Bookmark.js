const mongoose = require('mongoose');

const bookmarkSchema = new mongoose.Schema({
  type: {
    type: String,
    enum: ['folder', 'bookmark', 'note'],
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
    default: function () { return this.type === 'folder' ? '' : undefined; },
    trim: true,
    maxlength: 300
  },

  // ─── Shared Title / Folder / Course / Lesson / Navigation fields ───
  title: {
    type: String,
    required: function () { return this.type === 'bookmark' || this.type === 'note'; },
    trim: true,
    maxlength: 300
  },
  content: {
    type: String,
    required: function () { return this.type === 'note'; }
  },
  courseId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Course',
    required: function () { return this.type === 'bookmark'; },
    default: function () { return this.type === 'note' ? null : undefined; },
    index: true
  },
  courseTitle: {
    type: String,
    default: function () { return this.type !== 'folder' ? '' : undefined; },
    trim: true
  },
  moduleId: {
    type: mongoose.Schema.Types.Mixed,
    default: function () { return this.type !== 'folder' ? null : undefined; }
  },
  moduleTitle: {
    type: String,
    default: function () { return this.type !== 'folder' ? '' : undefined; },
    trim: true
  },
  lessonId: {
    type: mongoose.Schema.Types.Mixed,
    default: function () { return this.type !== 'folder' ? null : undefined; }
  },
  lessonTitle: {
    type: String,
    default: function () { return this.type !== 'folder' ? '' : undefined; },
    trim: true
  },
  folderId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Bookmark',
    default: function () { return this.type !== 'folder' ? null : undefined; },
    index: true
  },
  url: {
    type: String,
    default: function () { return this.type !== 'folder' ? '' : undefined; }
  },

  // ─── Bookmark-specific metadata (type === 'bookmark') ───
  resourceType: {
    type: String,
    enum: ['course', 'lesson', 'video', 'article', 'note', 'quiz'],
    default: function () { return this.type === 'bookmark' ? 'course' : undefined; },
    required: function () { return this.type === 'bookmark'; },
    index: true
  },
  resourceId: {
    type: String,
    default: function () { return this.type === 'bookmark' ? null : undefined; }
  },
  courseThumbnail: {
    type: String,
    default: function () { return this.type === 'bookmark' ? '' : undefined; }
  },
  category: {
    type: String,
    default: function () { return this.type === 'bookmark' ? 'General' : undefined; }
  },
  contentPreview: {
    type: String,
    default: function () { return this.type === 'bookmark' ? '' : undefined; },
    trim: true
  },
  duration: {
    type: String,
    default: function () { return this.type === 'bookmark' ? '' : undefined; }
  },
  totalMarks: {
    type: Number,
    default: function () { return this.type === 'bookmark' ? null : undefined; }
  },
  totalQuestions: {
    type: Number,
    default: function () { return this.type === 'bookmark' ? null : undefined; }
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

// Unified ownership, folder lookup, and note retrieval indexes
bookmarkSchema.index({ learnerId: 1, type: 1 });
bookmarkSchema.index({ learnerId: 1, type: 1, folderId: 1 });
bookmarkSchema.index({ learnerId: 1, type: 1, courseId: 1, updatedAt: -1 });
bookmarkSchema.index({ learnerId: 1, type: 1, updatedAt: -1 });
bookmarkSchema.index({ learnerId: 1, folderId: 1 });

// Unique folder name per learner (partial index scoped strictly to type === 'folder')
bookmarkSchema.index(
  { learnerId: 1, name: 1 },
  {
    unique: true,
    partialFilterExpression: { type: 'folder' },
    collation: { locale: 'en', strength: 2 }
  }
);

// Strictly one bookmark record per learner + resource regardless of folderId
bookmarkSchema.index(
  { learnerId: 1, courseId: 1, resourceId: 1, resourceType: 1 },
  { unique: true, partialFilterExpression: { type: 'bookmark' } }
);

// Full-text search index supporting personal notes (and titles)
bookmarkSchema.index({ learnerId: 1, title: 'text', content: 'text' });

module.exports = mongoose.model('Bookmark', bookmarkSchema, 'bookmarks');
