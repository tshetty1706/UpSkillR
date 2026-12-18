const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const mongoose = require('mongoose');

// Load all models so Mongoose registers every schema index
const models = [
  require('../model/AdminAnnouncement'),
  require('../model/Announcement'),
  require('../model/AssessmentAttempt'),
  require('../model/Bookmark'),
  require('../model/Certificate'),
  require('../model/ContestResult'),
  require('../model/Course'),
  require('../model/CourseOverview'),
  require('../model/CourseQuestion'),
  require('../model/CourseReview'),
  require('../model/CourseView'),
  require('../model/DeletionJob'),
  require('../model/Enrolment'),
  require('../model/InactivityConfig'),
  require('../model/Instructor'),
  require('../model/InstructorApplication'),
  require('../model/InstructorMessage'),
  require('../model/IssueReport'),
  require('../model/Learner'),
  require('../model/LearnerActivity'),
  require('../model/Notification'),
  require('../model/PointTransaction'),
  require('../model/QuizAttempt'),
  require('../model/WeeklyContest')
];

async function ensureAllIndexes() {
  const mongoUrl = process.env.MONGO_URL || process.env.MONGO_URI;
  if (!mongoUrl) {
    throw new Error('MONGO_URL environment variable is required.');
  }

  await mongoose.connect(mongoUrl, {
    dbName: 'UpSkillr',
    maxPoolSize: 5,
    autoIndex: false
  });

  console.log(`Connected to MongoDB Atlas (UpSkillr). Creating/verifying indexes for ${models.length} models...`);

  for (const Model of models) {
    const start = Date.now();
    await Model.createIndexes();
    console.log(`  ✓ ${Model.collection.name} (${Date.now() - start} ms)`);
  }

  await mongoose.disconnect();
  console.log('All indexes ensured successfully.');
}

if (require.main === module) {
  ensureAllIndexes().catch((err) => {
    console.error('Failed to ensure indexes:', err);
    process.exit(1);
  });
}

module.exports = { ensureAllIndexes };
