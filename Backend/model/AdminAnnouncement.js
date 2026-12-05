const mongoose = require('mongoose');

const adminAnnouncementSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    message: { type: String, required: true, trim: true },
    category: { type: String, default: '' },
    coverImage: { type: String, default: '' },
    audience: { type: String, default: 'All users' },
    adminName: { type: String, default: 'Administrator' },
    adminEmail: { type: String, default: '' }
  },
  { timestamps: true }
);

adminAnnouncementSchema.index({ createdAt: -1 });

module.exports = mongoose.model('AdminAnnouncement', adminAnnouncementSchema, 'admin_announcements');
