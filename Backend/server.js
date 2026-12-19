require('dotenv').config();
// Server configuration for UpSkillR backend (updated photo select)
const express = require('express');
const mongoose = require('mongoose');
const { mongooseQueryTimingPlugin } = require('./utils/mongooseTiming');
const { requestTimingMiddleware } = require('./middleware/requestTiming');
const { logMissingMuxSigningKeys, logMissingMuxWebhookSecret } = require('./utils/videoSecurity');

mongoose.plugin(mongooseQueryTimingPlugin);
if (process.env.NODE_ENV !== 'production' && process.env.MONGOOSE_DEBUG === 'true') {
  mongoose.set('debug', true);
}

const cors = require('cors');
const compression = require('compression');
const path = require('path');
const { getAllowedCorsOrigins } = require('./utils/authCookie');
const authRoutes = require('./routes/authRoutes');
const courseRoutes = require('./routes/courseRoutes');
const instructorApplicationRoutes = require('./routes/instructorApplicationRoutes');
const learnerRoutes = require('./routes/learnerRoutes');
const mediaRoutes = require('./routes/mediaRoutes');
const certificateRoutes = require('./routes/certificateRoutes');
const adminRoutes = require('./routes/adminRoutes');
const issueRoutes = require('./routes/issueRoutes');
const adminContestRoutes = require('./routes/adminContestRoutes');
const cronRoutes = require('./routes/cronRoutes');

const app = express();
app.set('trust proxy', 1);
app.set('etag', 'weak');
const PORT = process.env.PORT || 5000;

// CORS configuration supporting explicit allowlist (Vercel frontend, local dev) with credentials
const corsOptions = {
  origin: (origin, callback) => {
    if (!origin) {
      return callback(null, true);
    }

    const cleanOrigin = String(origin).trim().replace(/\/+$/, '');
    const allowedOrigins = getAllowedCorsOrigins();

    if (allowedOrigins.includes(cleanOrigin)) {
      return callback(null, true);
    }

    if (
      process.env.NODE_ENV !== 'production' &&
      (cleanOrigin.startsWith('http://localhost:') || cleanOrigin.startsWith('http://127.0.0.1:'))
    ) {
      return callback(null, true);
    }

    return callback(new Error(`Origin ${cleanOrigin} not allowed by CORS`), false);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Timezone', 'Cache-Control', 'Pragma', 'Range'],
  exposedHeaders: ['Content-Disposition', 'Content-Range', 'Accept-Ranges', 'Content-Length'],
  optionsSuccessStatus: 204
};

// Middleware: disable gzip/brotli compression for video proxy routes (media is already compressed)
app.use(compression({
  threshold: 1024,
  filter: (req, res) => {
    const u = req.originalUrl || req.url || '';
    if (u.includes('/video/') || u.includes('/videos/')) {
      return false;
    }
    return compression.filter(req, res);
  }
}));
app.use(cors(corsOptions));
app.options(/.*/, cors(corsOptions));
app.use(express.json({
  limit: '50mb',
  verify: (req, res, buf) => {
    if (req.originalUrl && req.originalUrl.startsWith('/api/media/mux-webhook')) {
      req.rawBody = Buffer.from(buf);
    }
  }
}));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use(requestTimingMiddleware);

// Block public static access to course videos — served only via authenticated Range route
app.use('/uploads/videos', (req, res) => {
  return res.status(403).json({
    success: false,
    message: 'Direct access to course videos is forbidden. Use the authenticated playback endpoint.'
  });
});

// Serve static uploads (profile photos & resumes) with browser caching
app.use('/uploads', express.static(path.join(__dirname, 'uploads'), {
  maxAge: '7d',
  etag: true
}));

// Health check endpoint (must respond immediately without touching MongoDB)
app.get('/health', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    status: 'ok',
    dbReady: mongoose.connection.readyState === 1,
    message: 'UpSkillr Backend API is running smoothly'
  });
});

// Readiness guard: if a request hits an API route during initial MongoDB cold start,
// wait briefly for the active connection handshake or fail fast with 503 + Retry-After.
let dbConnectPromise = null;
app.use('/api', async (req, res, next) => {
  if (mongoose.connection.readyState === 1) {
    return next();
  }
  if (dbConnectPromise) {
    try {
      await Promise.race([
        dbConnectPromise,
        new Promise((resolve) => setTimeout(resolve, 2500))
      ]);
    } catch (_) {
      // Handled by readyState check below
    }
  }
  if (mongoose.connection.readyState === 1) {
    return next();
  }
  res.setHeader('Retry-After', '2');
  return res.status(503).json({
    success: false,
    code: 'DB_WARMING_UP',
    message: 'Server is waking up and connecting to the database. Please retry in a couple of seconds.'
  });
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/courses', courseRoutes);
app.use('/api/learners', learnerRoutes);
app.use('/api/instructor/application', instructorApplicationRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api/certificates', certificateRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/issues', issueRoutes);
app.use('/api/admin/contests', adminContestRoutes);
app.use('/api/cron', cronRoutes);

// Routes above, /health already mounted before DB readiness guard

// Global JSON error handling middleware
app.use((err, req, res, next) => {
  console.error('Express request error:', err.message);
  const status = err.status || err.statusCode || 500;
  res.status(status).json({
    success: false,
    message: err.message || 'Internal server error occurred.'
  });
});

// Database Migration Helper to merge singular collections to plural
const runDbMigration = async () => {
  try {
    const db = mongoose.connection.db;
    const collections = await db.listCollections().toArray();
    const collectionNames = collections.map(c => c.name);

    // 1. Migrate 'learner' to 'learners'
    if (collectionNames.includes('learner')) {
      const learnerColl = db.collection('learner');
      const learnersColl = db.collection('learners');
      const count = await learnerColl.countDocuments();
      if (count > 0) {
        console.log(`[MIGRATION] Found ${count} documents in singular 'learner' collection. Migrating to 'learners'...`);
        const docs = await learnerColl.find({}).toArray();
        for (const doc of docs) {
          const exists = await learnersColl.findOne({ email: doc.email });
          if (!exists) {
            await learnersColl.insertOne(doc);
          }
        }
        console.log(`[MIGRATION] Completed migration of 'learner' to 'learners'.`);
      }
      await learnerColl.drop();
      console.log(`[MIGRATION] Dropped singular 'learner' collection.`);
    }

    // 2. Migrate 'instructor' to 'instructors'
    if (collectionNames.includes('instructor')) {
      const instructorColl = db.collection('instructor');
      const instructorsColl = db.collection('instructors');
      const count = await instructorColl.countDocuments();
      if (count > 0) {
        console.log(`[MIGRATION] Found ${count} documents in singular 'instructor' collection. Migrating to 'instructors'...`);
        const docs = await instructorColl.find({}).toArray();
        for (const doc of docs) {
          const exists = await instructorsColl.findOne({ email: doc.email });
          if (!exists) {
            await instructorsColl.insertOne(doc);
          }
        }
        console.log(`[MIGRATION] Completed migration of 'instructor' to 'instructors'.`);
      }
      await instructorColl.drop();
      console.log(`[MIGRATION] Dropped singular 'instructor' collection.`);
    }

    // 3. Migrate legacy contest attempts out of QuizAttempt into dedicated ContestResult collection
    try {
      const { migrateContestAttemptsToContestResults } = require('./services/contestMigrationService');
      const migrationRes = await migrateContestAttemptsToContestResults();
      if (migrationRes.migrated > 0 || migrationRes.removedFromQuizAttempt > 0) {
        console.log('[MIGRATION] Migrated WeeklyContest results to ContestResult:', migrationRes);
      }
    } catch (migErr) {
      console.warn('[MIGRATION WARNING] ContestResult migration warning:', migErr.message);
    }

    // 4. Backfill unique usernames for existing learners that currently lack one (idempotent)
    try {
      const { backfillMissingLearnerUsernames } = require('./utils/usernameGenerator');
      const usernameBackfill = await backfillMissingLearnerUsernames();
      if (usernameBackfill.updated > 0) {
        console.log('[MIGRATION] Backfilled missing learner usernames:', usernameBackfill);
      }
    } catch (userMigErr) {
      console.warn('[MIGRATION WARNING] Learner username backfill warning:', userMigErr.message);
    }

    // 5. Ensure unified `bookmarks` collection (folders, bookmarks, personal notes) & drop obsolete collections if present
    try {
      const bookmarksCol = db.collection('bookmarks');
      const currentColls = (await db.listCollections().toArray()).map(c => c.name);
      await bookmarksCol.updateMany({ type: { $exists: false } }, { $set: { type: 'bookmark' } });
      await bookmarksCol.updateMany({ color: { $exists: true } }, { $unset: { color: '' } });

      if (currentColls.includes('bookmark_folders')) {
        const oldFolders = await db.collection('bookmark_folders').find({}).toArray();
        for (const f of oldFolders) {
          await bookmarksCol.updateOne(
            { _id: f._id },
            {
              $setOnInsert: {
                _id: f._id,
                type: 'folder',
                learnerId: f.learnerId,
                name: f.name,
                description: f.description || '',
                createdAt: f.createdAt || new Date(),
                updatedAt: f.updatedAt || new Date()
              }
            },
            { upsert: true }
          );
        }
        const folderIds = oldFolders.map(f => f._id);
        const migrated = folderIds.length === 0 ? 0 : await bookmarksCol.countDocuments({ _id: { $in: folderIds }, type: 'folder' });
        if (migrated === folderIds.length) {
          await db.dropCollection('bookmark_folders');
        }
      }

      if (currentColls.includes('personal_notes')) {
        const oldNotes = await db.collection('personal_notes').find({}).toArray();
        for (const n of oldNotes) {
          await bookmarksCol.updateOne(
            { _id: n._id },
            {
              $setOnInsert: {
                _id: n._id,
                type: 'note',
                learnerId: n.learnerId,
                title: n.title,
                content: n.content,
                courseId: n.courseId || null,
                courseTitle: n.courseTitle || '',
                moduleId: n.moduleId ?? null,
                moduleTitle: n.moduleTitle || '',
                lessonId: n.lessonId ?? null,
                lessonTitle: n.lessonTitle || '',
                folderId: n.folderId || null,
                url: n.url || '',
                createdAt: n.createdAt || new Date(),
                updatedAt: n.updatedAt || new Date()
              }
            },
            { upsert: true }
          );
        }
        const noteIds = oldNotes.map(n => n._id);
        const migratedNotes = noteIds.length === 0 ? 0 : await bookmarksCol.countDocuments({ _id: { $in: noteIds }, type: 'note' });
        if (migratedNotes === noteIds.length) {
          await db.dropCollection('personal_notes');
        }
      }
    } catch (libMigErr) {
      console.warn('[MIGRATION WARNING] Unified bookmarks migration warning:', libMigErr.message);
    }
  } catch (error) {
    console.error('[MIGRATION ERROR] Database migration failed:', error);
  }
};

// Start HTTP server immediately so port 5000 accepts requests without connection drops
app.listen(PORT, () => {
  console.log(`UpSkillR Backend Server running on http://localhost:${PORT}`);
  logMissingMuxSigningKeys('startup', true);
  logMissingMuxWebhookSecret('startup', true);
});

const MONGO_URL = process.env.MONGO_URL;

if (!MONGO_URL) {
  console.error('CRITICAL: MONGO_URL environment variable is missing in .env file!');
} else {
  dbConnectPromise = mongoose
    .connect(MONGO_URL, {
      dbName: 'UpSkillr',
      maxPoolSize: Number(process.env.MONGO_MAX_POOL_SIZE) || 20,
      minPoolSize: 2,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
      maxIdleTimeMS: 60000,
      autoIndex: process.env.NODE_ENV !== 'production'
    })
    .then(async () => {
      console.log('Successfully connected to MongoDB Atlas database (UpSkillr)!');
      setImmediate(async () => {
        await runDbMigration();
        const { startInactivityScheduler } = require('./services/inactivityService');
        startInactivityScheduler();
      });
    })
    .catch((err) => {
      console.error('MongoDB Atlas Connection Failure:', err.message);
    });
}
