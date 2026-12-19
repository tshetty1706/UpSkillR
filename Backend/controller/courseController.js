const Course = require('../model/Course');
const CourseOverview = require('../model/CourseOverview');
const CourseQuestion = require('../model/CourseQuestion');
const Notification = require('../model/Notification');
const CourseView = require('../model/CourseView');
const CourseReview = require('../model/CourseReview');
const Enrolment = require('../model/Enrolment');
const QuizAttempt = require('../model/QuizAttempt');
const AssessmentAttempt = require('../model/AssessmentAttempt');
const Announcement = require('../model/Announcement');
const { Instructor, Learner } = require('../model/User');
const InstructorApplication = require('../model/InstructorApplication');
const { resolveSafeAvatarUrl } = require('../utils/documentProxyHelper');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const fs = require('fs');
const path = require('path');
const { uploadBufferToCloudinary, deleteCloudinaryAsset, deleteMuxAsset } = require('./mediaController');
const { notifyStudentsOnNewContent } = require('./notificationController');
const { fetchAndFormatCourseReviews } = require('../utils/reviewIdentity');
const { sanitizeCourseQuestionsForDisplay } = require('../utils/qaAuthorDisplay');
const { isCourseCertificateEnabled, syncCourseCertificateFields } = require('../utils/courseCertificate');
const { appCache } = require('../utils/memoryCache');
const { runInBackground } = require('../utils/asyncSideEffects');
const {
  isMuxSigningConfigured,
  logMissingMuxSigningKeys,
  isMockPlaybackId,
  redactVideoSecrets
} = require('../utils/videoSecurity');
const { buildVideoProxyUrls } = require('../utils/videoProxy');
const JWT_SECRET = process.env.JWT_SECRET || 'upskillr_jwt_secret_key_2026_super_secure';

// Fast In-Memory Cache for Course Catalog & Overview (TTL: 45s)
const courseCache = {
  published: null,
  publishedExpiry: 0,
  overviews: new Map(),
  invalidateAll() {
    this.published = null;
    this.publishedExpiry = 0;
    this.overviews.clear();
    appCache.invalidatePrefix('admin:overview:');
  },
  invalidateCourse(courseId) {
    this.published = null;
    this.publishedExpiry = 0;
    if (courseId) this.overviews.delete(String(courseId));
    appCache.invalidatePrefix('admin:overview:');
  }
};
exports.courseCache = courseCache;

// Cache local /uploads/videos filenames for 60s to avoid sync fs.readdirSync inside loops
let cachedVideoDirFiles = null;
let cachedVideoDirExpiry = 0;
const getCachedLocalVideoFiles = (uploadDir) => {
  const now = Date.now();
  if (cachedVideoDirFiles && now < cachedVideoDirExpiry) {
    return cachedVideoDirFiles;
  }
  try {
    if (!fs.existsSync(uploadDir)) {
      cachedVideoDirFiles = [];
    } else {
      cachedVideoDirFiles = fs.readdirSync(uploadDir);
    }
  } catch (e) {
    cachedVideoDirFiles = [];
  }
  cachedVideoDirExpiry = now + 60000;
  return cachedVideoDirFiles;
};

// Helper to normalize video item metadata into opaque reverse-proxy URLs.
// The browser NEVER receives provider URLs, playback IDs, asset IDs, or upstream tokens.
const normalizeVideoContentItem = (item, options = {}) => {
  if (!item) return item;
  const { courseId = '', lessonId = '' } = options;
  const itemObj = item.toObject ? item.toObject() : { ...item };
  if (String(itemObj.type || '').toLowerCase() !== 'video') {
    // Strip empty Mongoose default video subdocument & provider IDs from non-video items (articles, quizzes, PDFs)
    delete itemObj.video;
    delete itemObj.videoDetails;
    delete itemObj.muxAssetId;
    delete itemObj.muxPlaybackId;
    delete itemObj.muxSignedPlaybackId;
    delete itemObj.muxPublicPlaybackId;
    delete itemObj.uploadId;
    delete itemObj.cloudinaryPublicId;
    delete itemObj.cloudinaryUrl;
    return itemObj;
  }

  const rawVideo = itemObj.video || itemObj.videoDetails || {};
  const v = { ...rawVideo };

  // 1. Detect provider strictly on server (never return provider identifiers to client)
  const rawSignedId = (v.muxSignedPlaybackId || '').trim();
  const rawPlaybackId = (v.muxPlaybackId || itemObj.muxPlaybackId || '').trim();
  const isSignedPolicy = v.playbackPolicy === 'signed' || Boolean(rawSignedId && !isMockPlaybackId(rawSignedId));
  const activeMuxId = isSignedPolicy
    ? (!isMockPlaybackId(rawSignedId) ? rawSignedId : (!isMockPlaybackId(rawPlaybackId) ? rawPlaybackId : ''))
    : (!isMockPlaybackId(rawPlaybackId) ? rawPlaybackId : '');

  let rawUrl = (v.videoUrl || v.url || v.fileUrl || itemObj.fileUrl || itemObj.mediaUrl || '').trim();
  if (rawUrl.startsWith('blob:')) rawUrl = '';

  const cloudinaryPublicId = (v.cloudinaryPublicId || (v.muxAssetId && String(v.muxAssetId).includes('/') ? v.muxAssetId : '')).trim();
  const fileName = (v.fileName || itemObj.fileName || '').trim();
  const uploadDir = path.join(__dirname, '..', 'uploads', 'videos');

  const findLocalVideoFilename = (preferredBasename = '') => {
    const files = getCachedLocalVideoFiles(uploadDir);
    if (!files || files.length === 0) return '';
    if (preferredBasename && files.includes(preferredBasename)) return preferredBasename;
    if (fileName) {
      if (files.includes(fileName)) return fileName;
      const matched = files.find(f => f.endsWith(`_${fileName}`) || f.toLowerCase() === fileName.toLowerCase());
      if (matched) return matched;
    }
    return '';
  };

  let localFileFound = '';
  if (!rawUrl && !activeMuxId && !cloudinaryPublicId && fileName) {
    localFileFound = findLocalVideoFilename();
  }
  if (!activeMuxId && rawUrl && rawUrl.includes('/uploads/videos/')) {
    const requestedFile = path.basename(rawUrl.split(/[?#]/)[0]);
    localFileFound = findLocalVideoFilename(requestedFile);
    if (!localFileFound) rawUrl = '';
  }

  let detectedProvider = 'none';
  let status = v.status || 'unavailable';

  if (activeMuxId) {
    detectedProvider = 'mux';
    if (isSignedPolicy && !isMuxSigningConfigured()) {
      logMissingMuxSigningKeys('normalizeVideoContentItem-signed');
      status = 'signing_unavailable';
    } else {
      if (!isMuxSigningConfigured()) {
        logMissingMuxSigningKeys('normalizeVideoContentItem-legacy-public');
      }
      status = 'ready';
    }
  } else if (cloudinaryPublicId || rawUrl.includes('cloudinary.com')) {
    detectedProvider = 'cloudinary';
    status = 'ready';
  } else if (localFileFound || v.provider === 'local' || v.deliveryType === 'local') {
    detectedProvider = localFileFound ? 'local' : 'none';
    status = localFileFound ? 'ready' : 'unavailable';
  } else {
    status = (v.status === 'processing') ? 'processing' : 'unavailable';
  }

  const effectiveCourseId = String(courseId || itemObj.courseId || '');
  const effectiveLessonId = String(lessonId || itemObj._id || '');
  const effectiveItemId = String(itemObj._id || '');

  const rawThumb = (v.thumbnailUrl || itemObj.thumbnailUrl || '').trim();
  const hasInlineThumb = rawThumb.startsWith('data:image/');

  let hlsUrl = '';
  let mp4Url = '';
  let videoUrl = '';
  let thumbnailUrl = hasInlineThumb ? rawThumb : '';

  if (status === 'ready' && detectedProvider !== 'none' && effectiveCourseId && effectiveLessonId) {
    const proxy = buildVideoProxyUrls({
      courseId: effectiveCourseId,
      lessonId: effectiveLessonId,
      itemId: effectiveItemId,
      provider: detectedProvider,
      hasInlineThumb
    });
    hlsUrl = proxy.hlsUrl;
    mp4Url = proxy.mp4Url;
    videoUrl = proxy.videoUrl;
    if (!hasInlineThumb && detectedProvider === 'mux') {
      thumbnailUrl = proxy.thumbnailUrl;
    }
  }

  const durationSec = Number(v.duration) || Number(v.durationSeconds) || 0;
  const providerType = detectedProvider === 'mux' ? 'hls' : (detectedProvider === 'none' ? 'none' : 'mp4');

  // Strict opaque video object — NO provider URLs, NO playback IDs, NO asset IDs, NO upstream tokens
  const opaqueVideo = {
    hasVideo: status === 'ready' && detectedProvider !== 'none',
    providerType,
    videoUrl,
    url: videoUrl,
    fileUrl: videoUrl,
    mp4Url,
    hlsUrl,
    thumbnailUrl,
    status,
    duration: durationSec,
    allowScrubAhead: v.allowScrubAhead !== false,
    watchedThresholdPercent: Number(v.watchedThresholdPercent) || 90,
    allowFreePreview: Boolean(v.allowFreePreview),
    addToLessonNotes: Boolean(v.addToLessonNotes),
    fileName
  };

  itemObj.video = opaqueVideo;
  itemObj.videoDetails = { ...opaqueVideo };
  itemObj.fileUrl = videoUrl;
  itemObj.mediaUrl = videoUrl;
  // Ensure no provider identifiers leak on top-level item fields either
  delete itemObj.muxAssetId;
  delete itemObj.muxPlaybackId;
  delete itemObj.muxSignedPlaybackId;
  delete itemObj.muxPublicPlaybackId;
  delete itemObj.uploadId;
  delete itemObj.cloudinaryPublicId;
  delete itemObj.cloudinaryUrl;

  return itemObj;
};
exports.normalizeVideoContentItem = normalizeVideoContentItem;

const normalizeCourseVideosForPreview = (courseObj) => {
  if (!courseObj || !Array.isArray(courseObj.modules)) return courseObj;
  const cid = String(courseObj._id || '');
  courseObj.modules = courseObj.modules.map((mod) => ({
    ...mod,
    lessons: (mod.lessons || []).map((les) => ({
      ...les,
      items: (les.items || []).map((item) => normalizeVideoContentItem(item, { courseId: cid, lessonId: les._id }))
    }))
  }));
  return courseObj;
};
exports.normalizeCourseVideosForPreview = normalizeCourseVideosForPreview;

const stripHeavyItemContent = (item) => {
  if (!item) return item;
  const copy = { ...item };
  const rawMd = copy.markdownContent || copy.content || copy.bodyMarkdown || '';
  if (typeof rawMd === 'string' && rawMd.trim().length > 0) {
    copy.hasMarkdownContent = true;
  }
  delete copy.markdownContent;
  delete copy.content;
  delete copy.bodyMarkdown;
  if (copy.quiz && typeof copy.quiz === 'object') {
    const qCount = Array.isArray(copy.quiz.questions) ? copy.quiz.questions.length : (copy.quiz.questionCount || 0);
    copy.quiz = {
      ...copy.quiz,
      questionCount: qCount
    };
    delete copy.quiz.questions;
  }
  return copy;
};

// Helper to sanitize and map published course content (modules, lessons, items, notes) for learner/public retrieval
const sanitizeCourseForLearner = (course, { includeMarkdown = true, includeQuizQuestions = true } = {}) => {
  if (!course) return null;
  const courseObj = course.toObject ? course.toObject() : { ...course };
  const isCoursePublished = (courseObj.status === 'published' || courseObj.state === 'published' || courseObj.status === 'completed' || courseObj.state === 'completed');

  // 1. Gather all published notes from course.notes, and any mod/lesson notes
  const rawCourseNotes = Array.isArray(courseObj.notes) ? courseObj.notes : [];
  const publishedCourseNotes = rawCourseNotes.filter(
    n => isCoursePublished || (n.state === 'published' || n.status === 'published')
  );

  // 2. Filter modules (only include published modules for learners)
  const rawModules = Array.isArray(courseObj.modules) ? courseObj.modules : [];
  const publishedModules = rawModules
    .filter(m => m.state === 'published' || m.status === 'published')
    .map(mod => {
      const modObj = { ...mod };

      // Map module-level notes
      const modDirectNotes = (modObj.notes || []).filter(n => isCoursePublished || n.state === 'published' || n.status === 'published');
      const modAttachedNotes = publishedCourseNotes.filter(
        n => (n.scope === 'module' || n.attachableType === 'module') &&
          String(n.moduleId || n.attachableId) === String(modObj._id)
      );
      const modNotesMap = new Map();
      [...modDirectNotes, ...modAttachedNotes].forEach(n => modNotesMap.set(String(n._id || n.title), includeMarkdown ? n : stripHeavyItemContent(n)));
      modObj.notes = Array.from(modNotesMap.values());

      // Filter lessons
      const rawLessons = Array.isArray(modObj.lessons) ? modObj.lessons : [];
      modObj.lessons = rawLessons
        .filter(l => isCoursePublished || l.state === 'published' || l.status === 'published' || !l.state || (Array.isArray(l.items) && l.items.some(i => i.state === 'published' || i.status === 'published')))
        .map(les => {
          const lesObj = { ...les };

          // Items (videos, quizzes, articles, etc.)
          const rawItems = Array.isArray(lesObj.items) ? lesObj.items : (Array.isArray(lesObj.contentItems) ? lesObj.contentItems : []);
          lesObj.items = rawItems
            .filter(i => isCoursePublished || (i.state === 'published' || i.status === 'published'))
            .map((item) => {
              const normalized = normalizeVideoContentItem(item, { courseId: courseObj._id, lessonId: lesObj._id });
              if (!includeMarkdown || !includeQuizQuestions) {
                return stripHeavyItemContent(normalized);
              }
              return normalized;
            });
          lesObj.contentItems = lesObj.items;

          // Lesson-level notes
          const lesDirectNotes = (lesObj.notes || []).filter(n => isCoursePublished || n.state === 'published' || n.status === 'published');
          const lesAttachedNotes = publishedCourseNotes.filter(
            n => (n.scope === 'lesson' || n.attachableType === 'lesson') &&
              String(n.lessonId || n.attachableId) === String(lesObj._id)
          );
          const lesNotesMap = new Map();
          [...lesDirectNotes, ...lesAttachedNotes].forEach(n => lesNotesMap.set(String(n._id || n.title), includeMarkdown ? n : stripHeavyItemContent(n)));
          lesObj.notes = Array.from(lesNotesMap.values());

          return lesObj;
        });

      return modObj;
    });

  courseObj.modules = publishedModules;
  courseObj.moduleCount = publishedModules.length;
  courseObj.modulesCount = publishedModules.length;
  courseObj.notes = includeMarkdown ? publishedCourseNotes : publishedCourseNotes.map(stripHeavyItemContent);

  // Sanitize courseAssessments strictly: expose published metadata only, NEVER questions or answer keys
  const rawAssessments = Array.isArray(courseObj.courseAssessments) ? courseObj.courseAssessments : [];
  courseObj.courseAssessments = rawAssessments
    .filter(a => a && a.state === 'published')
    .map(a => {
      const qs = Array.isArray(a.questions) ? a.questions : [];
      const computedTotal = qs.length > 0
        ? qs.reduce((sum, q) => sum + (Number(q.marks) > 0 ? Number(q.marks) : 1), 0)
        : (Number(a.totalMarks) > 0 ? Number(a.totalMarks) : 0);
      const durationMinutes = Number(a.durationMinutes) || Number(a.timeLimit) || 45;
      return {
        _id: a._id,
        title: a.title,
        description: a.description || '',
        instructions: a.instructions || '',
        state: a.state,
        assessmentType: a.assessmentType || 'graded',
        timeLimit: durationMinutes,
        durationMinutes,
        passThresholdPercent: Number(a.passThresholdPercent ?? 70),
        countsTowardCertificate: Boolean(a.countsTowardCertificate),
        shuffleQuestions: Boolean(a.shuffleQuestions),
        shuffleOptions: Boolean(a.shuffleOptions),
        resultVisibility: a.resultVisibility || 'immediate',
        requiredModuleIds: Array.isArray(a.requiredModuleIds) ? a.requiredModuleIds : [],
        questionCount: qs.length,
        totalMarks: computedTotal,
        createdAt: a.createdAt,
        updatedAt: a.updatedAt
      };
    });

  // Normalize instructor information
  if (courseObj.instructorId && typeof courseObj.instructorId === 'object') {
    const inst = courseObj.instructorId;
    const instName = inst.fullName || inst.name || courseObj.instructorName;
    const instDesignation = inst.designation || inst.specialization || 'Software Engineer';
    const instAvatar = inst.avatar || courseObj.instructorAvatar || null;
    const instBio = inst.bio || '';

    courseObj.instructorName = instName;
    courseObj.instructorAvatar = instAvatar;
    courseObj.instructorDesignation = instDesignation;
    courseObj.instructor = {
      _id: inst._id,
      name: instName,
      fullName: instName,
      avatar: instAvatar,
      designation: instDesignation,
      bio: instBio
    };
  } else if (!courseObj.instructor && courseObj.instructorName) {
    courseObj.instructor = {
      name: courseObj.instructorName,
      fullName: courseObj.instructorName,
      avatar: courseObj.instructorAvatar || null,
      designation: courseObj.instructorDesignation || 'Software Engineer'
    };
  }

  syncCourseCertificateFields(courseObj, isCourseCertificateEnabled(courseObj));
  delete courseObj.thumbnail_public_id;
  delete courseObj.__v;

  return courseObj;
};
exports.sanitizeCourseForLearner = sanitizeCourseForLearner;

const resolveInstructorAvatarForCourse = async (courseObj) => {
  if (!courseObj) return courseObj;
  const rawInstId =
    (courseObj.instructor && courseObj.instructor._id) ||
    (typeof courseObj.instructorId === 'object' ? courseObj.instructorId?._id : courseObj.instructorId);

  let instDoc = null;
  let appDoc = null;

  if (rawInstId) {
    [instDoc, appDoc] = await Promise.all([
      Instructor.findById(rawInstId).select('_id fullName avatar designation').lean(),
      InstructorApplication.findOne({ instructorId: rawInstId }).select('avatar').lean()
    ]);
  }

  const freshName = instDoc?.fullName || (rawInstId ? 'Former instructor' : (courseObj.instructorName || 'Former instructor'));
  const freshDesignation = instDoc?.designation || courseObj.instructorDesignation || 'Course Instructor';
  const rawAvatar = instDoc?.avatar || appDoc?.avatar || '';
  const safeAvatar = rawAvatar ? await resolveSafeAvatarUrl(rawAvatar) : '';

  courseObj.instructorName = freshName;
  courseObj.instructorDesignation = freshDesignation;
  courseObj.instructorAvatar = safeAvatar;
  courseObj.instructor = {
    _id: instDoc?._id || rawInstId || null,
    fullName: freshName,
    name: freshName,
    avatar: safeAvatar,
    profilePhoto: safeAvatar,
    designation: freshDesignation
  };

  if (courseObj.instructorId && typeof courseObj.instructorId === 'object') {
    courseObj.instructorId = {
      _id: courseObj.instructorId._id || rawInstId || null,
      fullName: freshName,
      avatar: safeAvatar,
      designation: freshDesignation
    };
  }

  return courseObj;
};

/**
 * Sanitizes course structure strictly for public/prospective learners on Course Overview.
 * Returns only published module and lesson structural hierarchy (titles, durations, descriptions, order).
 * Strictly removes all private learning materials: quiz items, video URLs/mux IDs, PDF/article notes,
 * and assessment questions.
 */
const sanitizeCourseForPublicOverview = (course) => {
  if (!course) return null;
  const courseObj = course.toObject ? course.toObject() : { ...course };

  const rawModules = Array.isArray(courseObj.modules) ? courseObj.modules : [];
  let totalLessons = 0;
  let totalDurationMins = 0;
  const publishedModules = rawModules
    .filter((m) => m.state === 'published' || m.status === 'published')
    .map((mod) => {
      const rawLessons = Array.isArray(mod.lessons) ? mod.lessons : [];
      const publishedLessons = rawLessons
        .filter((l) => l.state === 'published' || l.status === 'published')
        .map((les) => {
          totalLessons += 1;
          const rawItems = Array.isArray(les.items) ? les.items : [];
          let lessonDurationMins = 0;
          rawItems.forEach((item) => {
            if (item && (item.state === 'published' || item.status === 'published' || !item.state)) {
              const d = Number(item.duration);
              if (!Number.isNaN(d) && d > 0) lessonDurationMins += d;
            }
          });
          if (lessonDurationMins === 0 && les.duration) {
            const parsed = parseFloat(String(les.duration));
            if (!Number.isNaN(parsed) && parsed > 0) lessonDurationMins = parsed;
          }
          totalDurationMins += lessonDurationMins;

          return {
            _id: les._id,
            title: les.title,
            description: les.description || '',
            duration: les.duration || (lessonDurationMins > 0 ? `${Math.round(lessonDurationMins)} min` : ''),
            itemsCount: rawItems.filter((it) => !it.state || it.state === 'published' || it.status === 'published').length,
            order: les.order || 1
          };
        });

      return {
        _id: mod._id,
        title: mod.title,
        description: mod.description || '',
        order: mod.order || 1,
        lessonsCount: publishedLessons.length,
        lessons: publishedLessons
      };
    });

  courseObj.modules = publishedModules;
  courseObj.moduleCount = publishedModules.length;
  courseObj.modulesCount = publishedModules.length;
  courseObj.lessonsCount = totalLessons;
  if (!courseObj.formattedDuration && totalDurationMins > 0) {
    const rounded = Math.round(totalDurationMins);
    if (rounded >= 60) {
      const hrs = Math.floor(rounded / 60);
      const mins = rounded % 60;
      courseObj.formattedDuration = mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
    } else {
      courseObj.formattedDuration = `${rounded}m`;
    }
  }

  const rawAssessments = Array.isArray(courseObj.courseAssessments) ? courseObj.courseAssessments : [];
  courseObj.assessmentCount = rawAssessments.filter((a) => a && a.state === 'published').length;

  // Strict security: ensure no raw notes, items, or assessments leak in public overview
  delete courseObj.notes;
  delete courseObj.courseAssessments;

  // Normalize instructor information
  if (courseObj.instructorId && typeof courseObj.instructorId === 'object') {
    const inst = courseObj.instructorId;
    const instName = inst.fullName || inst.name || courseObj.instructorName;
    const instDesignation = inst.designation || inst.specialization || 'Software Engineer';
    const instAvatar = inst.avatar || courseObj.instructorAvatar || null;
    const instBio = inst.bio || '';

    courseObj.instructorName = instName;
    courseObj.instructorAvatar = instAvatar;
    courseObj.instructorDesignation = instDesignation;
    courseObj.instructor = {
      _id: inst._id,
      name: instName,
      fullName: instName,
      avatar: instAvatar,
      designation: instDesignation,
      bio: instBio
    };
  } else if (!courseObj.instructor && courseObj.instructorName) {
    courseObj.instructor = {
      name: courseObj.instructorName,
      fullName: courseObj.instructorName,
      avatar: courseObj.instructorAvatar || null,
      designation: courseObj.instructorDesignation || 'Software Engineer'
    };
  }

  syncCourseCertificateFields(courseObj, isCourseCertificateEnabled(courseObj));

  return courseObj;
};
exports.sanitizeCourseForPublicOverview = sanitizeCourseForPublicOverview;

// 2. Get All Courses owned by Instructor + Stats
/**
 * Resolves live instructor metadata from Instructor and InstructorApplication collections
 * using each course's instructorId, attaching `instructor`, `instructorName`, and `instructorAvatar`.
 */
const attachResolvedInstructorToCourses = async (courses) => {
  if (!Array.isArray(courses) || courses.length === 0) return courses;

  const rawIds = new Set();
  for (const c of courses) {
    if (!c) continue;
    const rawId = typeof c.instructorId === 'object' && c.instructorId !== null
      ? (c.instructorId._id || c.instructorId.id)
      : c.instructorId;
    if (rawId && mongoose.Types.ObjectId.isValid(rawId)) {
      rawIds.add(String(rawId));
    }
  }

  if (rawIds.size === 0) return courses;

  const objectIds = Array.from(rawIds).map((id) => new mongoose.Types.ObjectId(id));
  const Instructor = require('../model/Instructor');
  const InstructorApplication = require('../model/InstructorApplication');

  const instructors = await Instructor.find({ _id: { $in: objectIds } })
    .select('fullName email avatar designation bio isVerified applicationId')
    .lean();

  const appIdsFromInstructors = instructors
    .map((inst) => inst.applicationId)
    .filter((id) => id && mongoose.Types.ObjectId.isValid(id));

  const applications = await InstructorApplication.find({
    $or: [
      { instructorId: { $in: objectIds } },
      { _id: { $in: [...objectIds, ...appIdsFromInstructors] } }
    ]
  })
    .select('instructorId fullName email avatar designation professionalInfo.currentRole personalInfo.professionalTitle bio isVerified')
    .lean();

  const appByInstructorId = new Map();
  const appById = new Map();
  for (const app of applications) {
    if (app.instructorId) appByInstructorId.set(String(app.instructorId), app);
    appById.set(String(app._id), app);
  }

  const resolvedMap = new Map();
  for (const inst of instructors) {
    const idStr = String(inst._id);
    const app = appByInstructorId.get(idStr) || (inst.applicationId ? appById.get(String(inst.applicationId)) : null);
    resolvedMap.set(idStr, {
      _id: inst._id,
      fullName: app?.fullName || inst.fullName || '',
      email: app?.email || inst.email || '',
      avatar: app?.avatar || inst.avatar || '',
      designation: app?.designation || app?.professionalInfo?.currentRole || app?.personalInfo?.professionalTitle || inst.designation || '',
      bio: app?.bio || inst.bio || '',
      isVerified: inst.isVerified ?? app?.isVerified ?? false
    });
  }

  for (const app of applications) {
    const appIdStr = String(app._id);
    const instIdStr = app.instructorId ? String(app.instructorId) : null;
    if (!resolvedMap.has(appIdStr)) {
      const existingInst = instIdStr ? resolvedMap.get(instIdStr) : null;
      resolvedMap.set(appIdStr, existingInst || {
        _id: app.instructorId || app._id,
        fullName: app.fullName || '',
        email: app.email || '',
        avatar: app.avatar || '',
        designation: app.designation || app.professionalInfo?.currentRole || app.personalInfo?.professionalTitle || '',
        bio: app.bio || '',
        isVerified: app.isVerified ?? false
      });
    }
  }

  for (const c of courses) {
    if (!c) continue;
    const rawId = typeof c.instructorId === 'object' && c.instructorId !== null
      ? (c.instructorId._id || c.instructorId.id)
      : c.instructorId;
    if (!rawId) continue;
    const resolved = resolvedMap.get(String(rawId));
    if (resolved) {
      c.instructor = resolved;
      if (resolved.fullName) c.instructorName = resolved.fullName;
      if (resolved.avatar) c.instructorAvatar = resolved.avatar;
    }
  }

  return courses;
};

async function buildInstructorCoursesPayload(instructorId, { page, limit } = {}) {
  let instructorQuery = { instructorId };
  if (mongoose.Types.ObjectId.isValid(instructorId)) {
    instructorQuery = {
      $or: [
        { instructorId },
        { instructorId: new mongoose.Types.ObjectId(instructorId) }
      ]
    };
  }

  // Project lightweight curriculum structure only (never Markdown bodies or full question banks in list view)
  const courses = await Course.find(instructorQuery)
    .select('title description shortDescription category skillLevel language price thumbnail status state certificate certificateSettings instructorId instructorName rating reviewCount overviewViews createdAt updatedAt modules._id modules.title modules.state modules.status modules.lessons._id modules.lessons.title courseAssessments._id courseAssessments.title courseAssessments.state')
    .sort({ updatedAt: -1 })
    .lean();

  const courseIds = courses.map((c) => c._id);
  const enrolGrouped = courseIds.length > 0
    ? await Enrolment.aggregate([
        { $match: { courseId: { $in: courseIds } } },
        { $group: { _id: '$courseId', count: { $sum: 1 } } }
      ])
    : [];

  const enrolCountMap = new Map(enrolGrouped.map((r) => [String(r._id), r.count]));
  let totalEnrolments = 0;
  for (const r of enrolGrouped) totalEnrolments += r.count;

  const totalCourses = courses.length;
  const publishedCourses = courses.filter((c) => (c.status || c.state) === 'published').length;
  const completedCourses = courses.filter((c) => (c.status || c.state) === 'completed').length;
  const draftCourses = courses.filter((c) => (c.status || c.state || 'draft') === 'draft').length;

  const ratedCourses = courses.filter((c) => c.rating !== null && c.rating !== undefined);
  const averageRating = ratedCourses.length > 0
    ? ratedCourses.reduce((sum, c) => sum + c.rating, 0) / ratedCourses.length
    : null;

  const hasPagination = page !== undefined || limit !== undefined;
  const safePage = Math.max(1, parseInt(page, 10) || 1);
  const safeLimit = hasPagination ? Math.min(Math.max(1, parseInt(limit, 10) || 20), 100) : totalCourses || 100;
  const slicedCourses = hasPagination
    ? courses.slice((safePage - 1) * safeLimit, safePage * safeLimit)
    : courses;

  const courseStatsList = slicedCourses.map((cObj) => ({
    ...cObj,
    learnersCount: enrolCountMap.get(String(cObj._id)) || 0,
    status: cObj.status || cObj.state || 'draft',
    moduleCount: (cObj.modules || []).length,
    modulesCount: (cObj.modules || []).length
  }));

  await attachResolvedInstructorToCourses(courseStatsList);

  return {
    stats: {
      totalCourses,
      publishedCourses,
      completedCourses,
      draftCourses,
      totalLearners: totalEnrolments,
      averageRating: averageRating !== null ? Math.round(averageRating * 10) / 10 : null
    },
    courses: courseStatsList,
    pagination: {
      currentPage: safePage,
      limit: safeLimit,
      total: totalCourses,
      totalPages: Math.max(1, Math.ceil(totalCourses / (safeLimit || 1)))
    }
  };
}
exports.buildInstructorCoursesPayload = buildInstructorCoursesPayload;

exports.getInstructorCourses = async (req, res) => {
  try {
    const payload = await buildInstructorCoursesPayload(req.user.id, {
      page: req.query.page,
      limit: req.query.limit
    });

    return res.status(200).json({
      success: true,
      ...payload
    });
  } catch (error) {
    console.error('Get Instructor Courses Error:', error);
    return res.status(500).json({ success: false, message: 'Server error while fetching instructor courses.' });
  }
};

// Aggregated Instructor Dashboard Summary (courses + inquiries + messages + notifications + unread issues count)
exports.getInstructorDashboardSummary = async (req, res) => {
  try {
    const instructorId = req.user.id;
    const Notification = require('../model/Notification');
    const InstructorMessage = require('../model/InstructorMessage');
    const IssueReport = require('../model/IssueReport');

    const candidateIds = [instructorId];
    if (req._authContext?.instructorDoc?._id) candidateIds.push(String(req._authContext.instructorDoc._id));
    if (req._authContext?.instructorDoc?.applicationId) candidateIds.push(String(req._authContext.instructorDoc.applicationId));
    if (req._authContext?.applicationDoc?._id) candidateIds.push(String(req._authContext.applicationDoc._id));
    if (req._authContext?.applicationDoc?.instructorId) candidateIds.push(String(req._authContext.applicationDoc.instructorId));
    const uniqueCandidateIds = Array.from(new Set(candidateIds));

    const [coursesPayload, notifications, unreadNotifCount, messages, unreadIssuesCount] = await Promise.all([
      buildInstructorCoursesPayload(instructorId),
      Notification.find({ recipientId: { $in: uniqueCandidateIds } })
        .select('_id title message type section link isRead createdAt courseId')
        .sort({ isRead: 1, createdAt: -1 })
        .limit(30)
        .lean(),
      Notification.countDocuments({ recipientId: { $in: uniqueCandidateIds }, isRead: false }),
      InstructorMessage.find({
        instructorId: { $in: uniqueCandidateIds },
        deletedByInstructor: { $ne: true }
      })
        .select('_id subject message senderRole isReadByInstructor createdAt')
        .sort({ createdAt: -1 })
        .limit(20)
        .lean(),
      IssueReport.countDocuments({
        instructorId: { $in: uniqueCandidateIds },
        isReadByInstructor: false
      })
    ]);

    const courseIds = coursesPayload.courses.map((c) => c._id);
    const recentQuestions = courseIds.length > 0
      ? await CourseQuestion.find({ courseId: { $in: courseIds } })
          .select('_id courseId userName question status createdAt instructorReply')
          .sort({ createdAt: -1 })
          .limit(30)
          .lean()
      : [];

    return res.status(200).json({
      success: true,
      stats: coursesPayload.stats,
      courses: coursesPayload.courses,
      questions: recentQuestions,
      notifications: {
        unreadCount: unreadNotifCount,
        items: notifications
      },
      messages,
      unreadIssuesCount
    });
  } catch (error) {
    console.error('getInstructorDashboardSummary error:', error);
    return res.status(500).json({ success: false, message: 'Server error while loading instructor dashboard.' });
  }
};

// 3. Get Course Details by ID
exports.getCourseById = async (req, res) => {
  try {
    const course = req.course || await Course.findOne({ _id: req.params.id, instructorId: req.user.id }).lean();
    if (!course) {
      return res.status(404).json({ success: false, message: 'Course not found.' });
    }

    const enrolCount = await Enrolment.countDocuments({ courseId: course._id });
    const courseObj = course.toObject ? course.toObject() : { ...course };
    const reqBaseUrl = `${req.headers['x-forwarded-proto'] || req.protocol || 'http'}://${req.headers['x-forwarded-host'] || req.get('host') || 'localhost:5000'}`;
    normalizeCourseVideosForPreview(courseObj, { reqBaseUrl, stripInternalIds: false });
    courseObj.learnersCount = enrolCount;
    courseObj.moduleCount = (courseObj.modules || []).length;
    courseObj.modulesCount = (courseObj.modules || []).length;
    await attachResolvedInstructorToCourses([courseObj]);
    delete courseObj.thumbnail_public_id;

    return res.status(200).json({ success: true, course: courseObj });
  } catch (error) {
    console.error('Get Course By ID Error:', error);
    return res.status(500).json({ success: false, message: 'Server error while fetching course details.' });
  }
};

// 3b. Get Public Course by ID
exports.getPublicCourseById = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid course ID format.' });
    }

    const [course, enrolCount] = await Promise.all([
      Course.findOne({ _id: id, status: { $in: ['published', 'completed'] } })
        .select('-modules.lessons.items.markdownContent -modules.lessons.items.content -modules.lessons.items.bodyMarkdown -modules.lessons.items.quiz.questions -notes -courseAssessments.questions')
        .lean(),
      Enrolment.countDocuments({ courseId: id })
    ]);

    if (!course) {
      return res.status(404).json({ success: false, message: 'Course not found or not published.' });
    }

    const courseObj = await resolveInstructorAvatarForCourse(sanitizeCourseForPublicOverview(course));
    courseObj.learnersCount = enrolCount;
    await attachResolvedInstructorToCourses([courseObj]);
    delete courseObj.thumbnail_public_id;
    delete courseObj.instructorId;
    if (courseObj.instructor && typeof courseObj.instructor === 'object') {
      delete courseObj.instructor._id;
      delete courseObj.instructor.email;
    }

    res.set('Cache-Control', 'public, max-age=45, stale-while-revalidate=90');
    return res.status(200).json({ success: true, course: courseObj });
  } catch (error) {
    console.error('Get Public Course By ID Error:', error);
    return res.status(500).json({ success: false, message: 'Server error while fetching public course details.' });
  }
};

// 3c. Universal Course By ID (Instructor full view if owner, else published view for learners & public)
exports.getCourseUniversal = async (req, res) => {
  try {
    const courseId = req.params.courseId || req.params.id;
    if (!mongoose.Types.ObjectId.isValid(courseId)) {
      return res.status(400).json({ success: false, message: 'Invalid course ID format.' });
    }

    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      if (token && token !== 'null' && token !== 'undefined') {
        try {
          const decoded = jwt.verify(token, JWT_SECRET);
          if (decoded && (decoded.role === 'instructor' || decoded.role === 'admin')) {
            const course = await Course.findById(courseId);
            if (course) {
              if (decoded.role === 'admin' || course.instructorId.toString() === decoded.id.toString()) {
                req.user = decoded;
                req.course = course;
                return exports.getCourseById(req, res);
              }
              const isPublishedCourse = ['published', 'completed'].includes(course.status || course.state);
              if (!isPublishedCourse) {
                return res.status(403).json({
                  success: false,
                  message: 'Forbidden. You do not have permission to view another instructor’s unpublished course.'
                });
              }
            }
          }
        } catch (e) {
          // Token invalid or expired - fallback to public
        }
      }
    }

    req.params.id = courseId;
    return exports.getPublicCourseById(req, res);
  } catch (error) {
    console.error('getCourseUniversal error:', error);
    return res.status(500).json({ success: false, message: 'Server error while fetching course details.' });
  }
};

// 4. Update Course Information
exports.updateCourse = async (req, res) => {
  try {
    const {
      title,
      description,
      shortDescription,
      fullDescription,
      category,
      skillLevel,
      thumbnail,
      thumbnailPublicId,
      thumbnail_public_id,
      price,
      skills,
      tags,
      prerequisites,
      certificate,
      whatYouWillLearn,
      techStack,
      modules,
      lessons,
      lastUpdatedAt
    } = req.body;
    const course = req.course;

    if (!course) {
      return res.status(404).json({ success: false, message: 'Course not found.' });
    }

    if (lastUpdatedAt && course.updatedAt) {
      const clientTime = new Date(lastUpdatedAt).getTime();
      const dbTime = new Date(course.updatedAt).getTime();
      if (dbTime - clientTime > 2000) {
        return res.status(409).json({
          success: false,
          conflict: true,
          message: 'This course was updated elsewhere. Another session has saved newer changes.'
        });
      }
    }

    if (title) course.title = title.trim();
    if (description !== undefined) course.description = description.trim();
    if (shortDescription !== undefined) course.shortDescription = shortDescription.trim();
    if (fullDescription !== undefined) course.fullDescription = fullDescription.trim();
    if (category) course.category = category.trim();
    if (skillLevel) course.skillLevel = skillLevel;
    if (thumbnail !== undefined) course.thumbnail = thumbnail;
    if (thumbnailPublicId !== undefined) course.thumbnail_public_id = thumbnailPublicId;
    if (thumbnail_public_id !== undefined) course.thumbnail_public_id = thumbnail_public_id;
    if (price !== undefined) course.price = Number(price);
    if (prerequisites !== undefined) course.prerequisites = prerequisites;
    if (certificate !== undefined) {
      const enabled = Boolean(certificate);
      course.certificate = enabled;
      course.certificateSettings = { enabled };
      await CourseOverview.updateOne(
        { courseId: course._id },
        { $set: { certificate: enabled, updatedAt: Date.now() } }
      ).catch(() => { });
    }

    if (skills !== undefined) {
      course.skills = Array.isArray(skills) ? skills : (skills ? skills.split(',').map(s => s.trim()).filter(Boolean) : []);
    }
    if (tags !== undefined) {
      course.tags = Array.isArray(tags) ? tags : (tags ? tags.split(',').map(t => t.trim()).filter(Boolean) : []);
    }
    if (whatYouWillLearn !== undefined) {
      course.whatYouWillLearn = Array.isArray(whatYouWillLearn) ? whatYouWillLearn : (whatYouWillLearn ? whatYouWillLearn.split('\n').map(l => l.trim()).filter(Boolean) : []);
    }
    if (techStack !== undefined) {
      course.techStack = Array.isArray(techStack) ? techStack : (techStack ? techStack.split(',').map(s => s.trim()).filter(Boolean) : []);
    }
    if (modules !== undefined) {
      course.modules = modules;
    }
    if (lessons !== undefined) {
      course.lessons = lessons;
    }

    await course.save();
    courseCache.invalidateCourse(course._id);

    return res.status(200).json({
      success: true,
      message: 'Course information updated successfully!',
      course
    });
  } catch (error) {
    console.error('Update Course Error:', error);
    return res.status(500).json({ success: false, message: 'Server error while updating course.' });
  }
};

// 5. Delete Course (with full cascading deletion across all related collections and cloud media)
exports.deleteCourse = async (req, res) => {
  try {
    const courseId = req.course._id;
    const course = await Course.findOne({ _id: courseId, instructorId: req.user.id });
    if (!course) {
      return res.status(404).json({ success: false, message: 'Course not found or access denied.' });
    }

    // 1. Clean up Course Thumbnail
    if (course.thumbnail_public_id || (course.thumbnail && course.thumbnail.includes('cloudinary.com'))) {
      deleteCloudinaryAsset(course.thumbnail_public_id || course.thumbnail, 'image')
        .catch(e => console.warn('Cloudinary course thumbnail delete error:', e.message));
    } else if (course.thumbnail && course.thumbnail.includes('/uploads/thumbnails/')) {
      try {
        const thumbName = path.basename(course.thumbnail);
        const thumbPath = path.join(__dirname, '../uploads/thumbnails', thumbName);
        if (fs.existsSync(thumbPath)) fs.unlinkSync(thumbPath);
      } catch (fErr) { }
    }

    // 2. Clean up Course / Module / Lesson Notes & Attached Resources
    const allNotes = [
      ...(course.notes || []),
      ...(course.modules || []).flatMap(m => m.notes || []),
      ...(course.modules || []).flatMap(m => (m.lessons || []).flatMap(l => l.notes || []))
    ];

    for (const note of allNotes) {
      if (note.cloudinaryPublicId || (note.fileUrl && note.fileUrl.includes('cloudinary.com'))) {
        const resType = (note.fileType === 'pdf' || (note.fileName && note.fileName.endsWith('.pdf'))) ? 'raw' : 'image';
        deleteCloudinaryAsset(note.cloudinaryPublicId || note.fileUrl, resType).catch(() => { });
      } else if (note.fileUrl && note.fileUrl.includes('/uploads/resources/')) {
        try {
          const resPath = path.join(__dirname, '../uploads/resources', path.basename(note.fileUrl));
          if (fs.existsSync(resPath)) fs.unlinkSync(resPath);
        } catch (fErr) { }
      }
    }

    // 3. Clean up Lesson Videos (Mux Assets, Cloudinary Videos, and Local Videos)
    for (const mod of course.modules || []) {
      for (const lesson of mod.lessons || []) {
        for (const item of lesson.items || []) {
          const vUrl = item.video?.videoUrl || item.video?.url || item.video?.fileUrl || item.fileUrl || '';
          const mAssetId = item.video?.muxAssetId || '';
          const cldPublicId = item.video?.cloudinaryPublicId || '';
          if (mAssetId && !mAssetId.startsWith('mock_') && !mAssetId.startsWith('mux_mock_') && !mAssetId.startsWith('local_') && !mAssetId.includes('/')) {
            deleteMuxAsset(mAssetId).catch(() => { });
          }
          if (cldPublicId || (vUrl && vUrl.includes('cloudinary.com'))) {
            deleteCloudinaryAsset(cldPublicId || vUrl, 'video', { deliveryType: item.video?.deliveryType || 'authenticated' }).catch(() => { });
          } else if (vUrl && vUrl.includes('/uploads/videos/')) {
            try {
              const vidPath = path.join(__dirname, '../uploads/videos', path.basename(vUrl.split(/[?#]/)[0]));
              if (fs.existsSync(vidPath)) fs.unlinkSync(vidPath);
            } catch (fErr) { }
          }
        }
      }
    }

    await Course.deleteOne({ _id: courseId });
    await Enrolment.deleteMany({ courseId });
    await QuizAttempt.deleteMany({ courseId });
    await AssessmentAttempt.deleteMany({ courseId });
    await CourseOverview.deleteMany({ courseId });
    await CourseQuestion.deleteMany({ courseId });
    await CourseView.deleteMany({ courseId });
    await Announcement.deleteMany({ courseId });
    if (courseCache && courseCache.invalidateCourse) courseCache.invalidateCourse(courseId);

    return res.status(200).json({ success: true, message: 'Course and associated records deleted successfully.' });
  } catch (error) {
    console.error('Delete Course Error:', error);
    return res.status(500).json({ success: false, message: 'Server error while deleting course.' });
  }
};

// 6. Toggle / Set Publish Status (Draft <-> Published -> Completed)
exports.publishCourse = async (req, res) => {
  try {
    const course = req.course;
    const currentStatus = course.status || 'draft';

    if (currentStatus === 'completed') {
      return res.status(400).json({
        success: false,
        message: 'This course is already marked as Completed and cannot be published or moved back to Draft.'
      });
    }

    const targetStatus = req.body.status || (currentStatus === 'published' ? 'draft' : 'published');

    if (!['draft', 'published', 'completed'].includes(targetStatus)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid target course status.'
      });
    }

    if (currentStatus === 'draft' && targetStatus === 'completed') {
      return res.status(400).json({
        success: false,
        message: 'A Draft course must be published before it can be marked as Completed.'
      });
    }

    const publishedModulesCount = (course.modules || []).filter((m) => m.state === 'published').length;

    if (targetStatus === 'published' && publishedModulesCount <= 5) {
      return res.status(400).json({
        success: false,
        message: 'Cannot publish course: A course requires more than 5 published modules before it can be published.'
      });
    }

    if (targetStatus === 'completed' && publishedModulesCount <= 5) {
      return res.status(400).json({
        success: false,
        message: 'More than 5 published modules are required before marking a course as Completed.'
      });
    }

    course.status = targetStatus;
    course.state = targetStatus;
    course.effective_visible = (targetStatus === 'published' || targetStatus === 'completed');

    // When publishing, cascade published state to all modules, lessons, and items
    if (targetStatus === 'published') {
      (course.modules || []).forEach(m => {
        m.state = 'published';
        m.status = 'published';
        (m.lessons || []).forEach(l => {
          l.state = 'published';
          l.status = 'published';
          (l.items || l.contentItems || []).forEach(it => {
            it.state = 'published';
            it.status = 'published';
          });
        });
      });
      (course.lessons || []).forEach(l => {
        l.state = 'published';
        l.status = 'published';
        (l.items || l.contentItems || []).forEach(it => {
          it.state = 'published';
          it.status = 'published';
        });
      });
    }

    await course.save();

    return res.status(200).json({
      success: true,
      message:
        targetStatus === 'published'
          ? 'Course published and made live to learners!'
          : targetStatus === 'completed'
            ? 'Course marked as completed successfully!'
            : 'Course moved back to draft!',
      course
    });
  } catch (error) {
    console.error('Publish Course Error:', error);
    return res.status(500).json({ success: false, message: 'Server error while publishing course.' });
  }
};

// ─── MODULES MANAGEMENT ───
exports.addModule = async (req, res) => {
  try {
    const { title, description } = req.body;
    const course = req.course;

    if (!title || !title.trim()) {
      return res.status(400).json({ success: false, message: 'Module title is required.' });
    }

    const newModule = {
      title: title.trim(),
      description: description || '',
      order: (course.modules?.length || 0) + 1,
      lessons: []
    };

    course.modules.push(newModule);
    await course.save();

    // Notify students of the new module upload
    notifyStudentsOnNewContent({
      courseId: course._id,
      courseTitle: course.title,
      type: 'NEW_MODULE',
      moduleTitle: title.trim()
    });

    return res.status(201).json({ success: true, message: 'Module created successfully!', course });
  } catch (error) {
    console.error('Add Module Error:', error);
    return res.status(500).json({ success: false, message: 'Server error while adding module.' });
  }
};

exports.updateModule = async (req, res) => {
  try {
    const { moduleIndex } = req.params;
    const { title, description } = req.body;
    const course = req.course;

    const idx = parseInt(moduleIndex, 10);
    if (isNaN(idx) || idx < 0 || idx >= course.modules.length) {
      return res.status(404).json({ success: false, message: 'Module not found.' });
    }

    if (title) course.modules[idx].title = title.trim();
    if (description !== undefined) course.modules[idx].description = description.trim();

    await course.save();
    return res.status(200).json({ success: true, message: 'Module updated successfully!', course });
  } catch (error) {
    console.error('Update Module Error:', error);
    return res.status(500).json({ success: false, message: 'Server error while updating module.' });
  }
};

exports.deleteModule = async (req, res) => {
  try {
    const { moduleIndex } = req.params;
    const course = req.course;

    const idx = parseInt(moduleIndex, 10);
    if (isNaN(idx) || idx < 0 || idx >= course.modules.length) {
      return res.status(404).json({ success: false, message: 'Module not found.' });
    }

    course.modules.splice(idx, 1);
    await course.save();
    return res.status(200).json({ success: true, message: 'Module deleted successfully!', course });
  } catch (error) {
    console.error('Delete Module Error:', error);
    return res.status(500).json({ success: false, message: 'Server error while deleting module.' });
  }
};

exports.reorderModules = async (req, res) => {
  try {
    const { modules } = req.body;
    const course = req.course;

    if (Array.isArray(modules)) {
      course.modules = modules;
      await course.save();
    }

    return res.status(200).json({ success: true, message: 'Modules reordered successfully!', course });
  } catch (error) {
    console.error('Reorder Modules Error:', error);
    return res.status(500).json({ success: false, message: 'Server error while reordering modules.' });
  }
};

// ─── LESSONS MANAGEMENT ───
exports.getCourseLessons = async (req, res) => {
  try {
    return res.status(200).json({
      success: true,
      lessons: req.course.lessons || []
    });
  } catch (error) {
    console.error('Get Course Lessons Error:', error);
    return res.status(500).json({ success: false, message: 'Server error while fetching lessons.' });
  }
};

exports.addLesson = async (req, res) => {
  try {
    const { title, description, videoUrl, duration, content, moduleIndex } = req.body;
    const course = req.course;

    if (!title || !title.trim()) {
      return res.status(400).json({ success: false, message: 'Lesson title is required.' });
    }

    const newLesson = {
      title: title.trim(),
      description: description || '',
      videoUrl: videoUrl || '',
      duration: duration || '10 min',
      order: course.lessons.length + 1,
      content: content || '',
      resources: [],
      assessments: []
    };

    if (moduleIndex !== undefined && moduleIndex !== null && course.modules[moduleIndex]) {
      course.modules[moduleIndex].lessons.push(newLesson);
    } else {
      course.lessons.push(newLesson);
    }

    await course.save();

    // Notify students of the new lesson upload
    notifyStudentsOnNewContent({
      courseId: course._id,
      courseTitle: course.title,
      type: 'NEW_LESSON',
      lessonTitle: title.trim(),
      moduleTitle: (moduleIndex !== undefined && moduleIndex !== null && course.modules[moduleIndex]) ? course.modules[moduleIndex].title : ''
    });

    return res.status(200).json({
      success: true,
      message: 'Lesson added successfully!',
      course
    });
  } catch (error) {
    console.error('Add Lesson Error:', error);
    return res.status(500).json({ success: false, message: 'Server error while adding lesson.' });
  }
};

exports.getLesson = async (req, res) => {
  try {
    return res.status(200).json({ success: true, lesson: req.lesson });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Server error while fetching lesson.' });
  }
};

exports.updateLesson = async (req, res) => {
  try {
    const { title, description, videoUrl, duration, content } = req.body;
    const course = req.course;
    const lesson = req.lesson;

    if (title) lesson.title = title.trim();
    if (description !== undefined) lesson.description = description;
    if (videoUrl !== undefined) lesson.videoUrl = videoUrl;
    if (duration !== undefined) lesson.duration = duration;
    if (content !== undefined) lesson.content = content;

    await course.save();

    return res.status(200).json({
      success: true,
      message: 'Lesson updated successfully!',
      course,
      lesson
    });
  } catch (error) {
    console.error('Update Lesson Error:', error);
    return res.status(500).json({ success: false, message: 'Server error while updating lesson.' });
  }
};

exports.deleteLesson = async (req, res) => {
  try {
    const course = req.course;
    const idx = req.lessonIndex;

    course.lessons.splice(idx, 1);
    await course.save();

    return res.status(200).json({
      success: true,
      message: 'Lesson deleted successfully!',
      course
    });
  } catch (error) {
    console.error('Delete Lesson Error:', error);
    return res.status(500).json({ success: false, message: 'Server error while deleting lesson.' });
  }
};

// ─── LESSON RESOURCES ───
exports.getCourseResources = async (req, res) => {
  try {
    return res.status(200).json({ success: true, resources: req.course.resources || [] });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

exports.addResource = async (req, res) => {
  try {
    const { title, fileUrl, fileType, fileSize, description } = req.body;
    const course = req.course;

    if (!title || !title.trim()) {
      return res.status(400).json({ success: false, message: 'Resource title is required.' });
    }

    course.resources.push({
      title: title.trim(),
      description: description || '',
      fileUrl: fileUrl || '#',
      fileType: fileType || 'PDF',
      fileSize: fileSize || '1.0 MB'
    });

    await course.save();

    return res.status(200).json({ success: true, message: 'Resource added successfully!', course });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

exports.uploadLessonResource = async (req, res) => {
  try {
    const { lessonIndex } = req.params;
    const { title, description } = req.body;
    const course = req.course;

    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Please select a resource file to upload.' });
    }

    const idx = parseInt(lessonIndex, 10);
    let targetLesson = null;
    if (!isNaN(idx) && idx >= 0 && idx < course.lessons.length) {
      targetLesson = course.lessons[idx];
    } else {
      // Find across modules if nested
      for (const mod of course.modules) {
        if (mod.lessons[idx]) {
          targetLesson = mod.lessons[idx];
          break;
        }
      }
    }

    if (!targetLesson) {
      targetLesson = course.lessons[0]; // Fallback to first lesson
    }

    const fileExt = (req.file.originalname || '').split('.').pop().toUpperCase() || 'FILE';
    const fileSizeMb = (req.file.size / (1024 * 1024)).toFixed(1) + ' MB';

    const uploadResult = await uploadBufferToCloudinary(
      req.file.buffer,
      req.file.mimetype,
      req.file.originalname,
      'upskillr_course_resources'
    );
    if (!uploadResult || !uploadResult.secure_url || uploadResult.secure_url.startsWith('data:')) {
      return res.status(502).json({
        success: false,
        message: 'Failed to upload resource to Cloudinary. Please try again.'
      });
    }
    const fileUrl = uploadResult.secure_url;

    const newResource = {
      title: title ? title.trim() : req.file.originalname,
      description: description || '',
      fileUrl,
      fileType: fileExt,
      fileSize: fileSizeMb,
      originalName: req.file.originalname,
      uploadedAt: new Date()
    };

    if (targetLesson) {
      targetLesson.resources.push(newResource);
    }
    course.resources.push(newResource);

    await course.save();

    return res.status(201).json({
      success: true,
      message: 'Resource uploaded successfully to lesson!',
      course,
      resource: newResource
    });
  } catch (error) {
    console.error('Upload Lesson Resource Error:', error);
    return res.status(500).json({ success: false, message: 'Server error uploading resource.' });
  }
};

exports.deleteLessonResource = async (req, res) => {
  try {
    const { lessonIndex, resourceId } = req.params;
    const course = req.course;

    const idx = parseInt(lessonIndex, 10);
    let lesson = course.lessons[idx];
    if (lesson) {
      lesson.resources = lesson.resources.filter(r => r._id.toString() !== resourceId);
    }

    course.resources = course.resources.filter(r => r._id.toString() !== resourceId);

    await course.save();
    return res.status(200).json({ success: true, message: 'Resource deleted successfully!', course });
  } catch (error) {
    console.error('Delete Lesson Resource Error:', error);
    return res.status(500).json({ success: false, message: 'Server error deleting resource.' });
  }
};

exports.getResource = async (req, res) => {
  try {
    return res.status(200).json({ success: true, resource: req.resource });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

exports.updateResource = async (req, res) => {
  try {
    const { title, fileUrl, fileType, fileSize } = req.body;
    const course = req.course;
    const resource = req.resource;

    if (title) resource.title = title.trim();
    if (fileUrl !== undefined) resource.fileUrl = fileUrl;
    if (fileType !== undefined) resource.fileType = fileType;
    if (fileSize !== undefined) resource.fileSize = fileSize;

    await course.save();
    return res.status(200).json({ success: true, message: 'Resource updated!', course, resource });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

exports.deleteResource = async (req, res) => {
  try {
    const course = req.course;
    const idx = req.resourceIndex;
    course.resources.splice(idx, 1);
    await course.save();
    return res.status(200).json({ success: true, message: 'Resource deleted!', course });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

// ─── LESSON ASSESSMENTS & QUESTIONS ───
exports.getCourseAssessments = async (req, res) => {
  try {
    return res.status(200).json({ success: true, assessments: req.course.assessments || [] });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

exports.addAssessment = async (req, res) => {
  try {
    const { title, instructions, passingScore, questions } = req.body;
    const course = req.course;

    if (!title || !title.trim()) {
      return res.status(400).json({ success: false, message: 'Assessment title is required.' });
    }

    course.assessments.push({
      title: title.trim(),
      instructions: instructions || '',
      passingScore: passingScore || 70,
      questions: questions || []
    });

    await course.save();
    return res.status(200).json({ success: true, message: 'Assessment added!', course });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

exports.createLessonAssessment = async (req, res) => {
  try {
    const { lessonIndex } = req.params;
    const {
      title,
      description,
      instructions,
      type,
      totalMarks,
      passingMarks,
      timeLimit,
      attemptsAllowed,
      dueDate,
      status
    } = req.body;

    const course = req.course;

    if (!title || !title.trim()) {
      return res.status(400).json({ success: false, message: 'Assessment title is required.' });
    }

    const newAssessment = {
      title: title.trim(),
      description: description || '',
      instructions: instructions || '',
      type: type || 'Quiz',
      totalMarks: totalMarks !== undefined ? Number(totalMarks) : 10,
      passingMarks: passingMarks !== undefined ? Number(passingMarks) : 5,
      timeLimit: timeLimit !== undefined ? Number(timeLimit) : 30,
      attemptsAllowed: attemptsAllowed !== undefined ? Number(attemptsAllowed) : 1,
      dueDate: dueDate ? new Date(dueDate) : null,
      status: status === 'published' ? 'published' : 'draft',
      questions: [],
      createdAt: new Date()
    };

    const idx = parseInt(lessonIndex, 10);
    let targetLesson = course.lessons[idx];
    if (targetLesson) {
      targetLesson.assessments.push(newAssessment);
    }
    course.assessments.push(newAssessment);

    await course.save();

    const created = course.assessments[course.assessments.length - 1];

    return res.status(201).json({
      success: true,
      message: `Assessment "${newAssessment.title}" created successfully as ${newAssessment.status.toUpperCase()}!`,
      course,
      assessment: created
    });
  } catch (error) {
    console.error('Create Lesson Assessment Error:', error);
    return res.status(500).json({ success: false, message: 'Server error creating assessment.' });
  }
};

exports.updateLessonAssessment = async (req, res) => {
  try {
    const { assessmentId } = req.params;
    const {
      title,
      description,
      instructions,
      type,
      totalMarks,
      passingMarks,
      timeLimit,
      attemptsAllowed,
      dueDate,
      status
    } = req.body;

    const course = req.course;
    const assessment = course.assessments.id(assessmentId);

    if (!assessment) {
      return res.status(404).json({ success: false, message: 'Assessment not found.' });
    }

    if (title) assessment.title = title.trim();
    if (description !== undefined) assessment.description = description;
    if (instructions !== undefined) assessment.instructions = instructions;
    if (type !== undefined) assessment.type = type;
    if (totalMarks !== undefined) assessment.totalMarks = Number(totalMarks);
    if (passingMarks !== undefined) assessment.passingMarks = Number(passingMarks);
    if (timeLimit !== undefined) assessment.timeLimit = Number(timeLimit);
    if (attemptsAllowed !== undefined) assessment.attemptsAllowed = Number(attemptsAllowed);
    if (dueDate !== undefined) assessment.dueDate = dueDate ? new Date(dueDate) : null;
    if (status) assessment.status = status;

    await course.save();

    return res.status(200).json({
      success: true,
      message: 'Assessment details updated successfully!',
      course,
      assessment
    });
  } catch (error) {
    console.error('Update Lesson Assessment Error:', error);
    return res.status(500).json({ success: false, message: 'Server error updating assessment.' });
  }
};

exports.deleteLessonAssessment = async (req, res) => {
  try {
    const { assessmentId } = req.params;
    const course = req.course;

    course.assessments = course.assessments.filter(a => a._id.toString() !== assessmentId);
    course.lessons.forEach(l => {
      l.assessments = l.assessments.filter(a => a._id.toString() !== assessmentId);
    });

    await course.save();

    return res.status(200).json({ success: true, message: 'Assessment deleted successfully!', course });
  } catch (error) {
    console.error('Delete Lesson Assessment Error:', error);
    return res.status(500).json({ success: false, message: 'Server error deleting assessment.' });
  }
};

exports.publishLessonAssessment = async (req, res) => {
  try {
    const { assessmentId } = req.params;
    const { status } = req.body;
    const course = req.course;

    const assessment = course.assessments.id(assessmentId);
    if (!assessment) {
      return res.status(404).json({ success: false, message: 'Assessment not found.' });
    }

    const targetStatus = status || (assessment.status === 'published' ? 'draft' : 'published');
    assessment.status = targetStatus;

    await course.save();

    if (targetStatus === 'published') {
      try {
        const { notifyEnrolledLearnersForCourseSection } = require('./notificationController');
        await notifyEnrolledLearnersForCourseSection({
          courseId: course._id,
          courseTitle: course.title,
          section: 'assessments',
          type: 'NEW_ASSESSMENT',
          referenceId: assessment._id,
          title: `New Assessment Published: ${assessment.title}`,
          message: `A new assessment "${assessment.title}" is now available in "${course.title}".`,
          link: `/courses/${course._id}?tab=assessments`
        });
      } catch (notifErr) {
        console.warn('[LESSON ASSESSMENT NOTIF WARNING]', notifErr.message);
      }
    }

    return res.status(200).json({
      success: true,
      message: `Assessment is now ${targetStatus.toUpperCase()}!`,
      course,
      assessment
    });
  } catch (error) {
    console.error('Publish Lesson Assessment Error:', error);
    return res.status(500).json({ success: false, message: 'Server error changing assessment publish state.' });
  }
};

// ─── QUESTION AUTHORING ───
exports.addQuestion = async (req, res) => {
  try {
    const { assessmentId } = req.params;
    const {
      questionText,
      type,
      options,
      correctAnswer,
      correctAnswerIndex,
      marks,
      evaluationInstructions
    } = req.body;

    const course = req.course;
    const assessment = course.assessments.id(assessmentId);

    if (!assessment) {
      return res.status(404).json({ success: false, message: 'Assessment not found.' });
    }

    if (!questionText || !questionText.trim()) {
      return res.status(400).json({ success: false, message: 'Question text is required.' });
    }

    const newQuestion = {
      questionText: questionText.trim(),
      type: type || 'mcq',
      options: Array.isArray(options) ? options : [],
      correctAnswer: correctAnswer !== undefined ? correctAnswer : '',
      correctAnswerIndex: correctAnswerIndex || 0,
      marks: marks !== undefined ? Number(marks) : 1,
      evaluationInstructions: evaluationInstructions || '',
      order: (assessment.questions?.length || 0) + 1
    };

    assessment.questions.push(newQuestion);
    // Auto-update assessment totalMarks
    assessment.totalMarks = assessment.questions.reduce((sum, q) => sum + (q.marks || 1), 0);

    await course.save();

    return res.status(201).json({
      success: true,
      message: 'Question added successfully!',
      course,
      assessment
    });
  } catch (error) {
    console.error('Add Question Error:', error);
    return res.status(500).json({ success: false, message: 'Server error adding question.' });
  }
};

exports.updateQuestion = async (req, res) => {
  try {
    const { assessmentId, questionId } = req.params;
    const {
      questionText,
      type,
      options,
      correctAnswer,
      correctAnswerIndex,
      marks,
      evaluationInstructions
    } = req.body;

    const course = req.course;
    const assessment = course.assessments.id(assessmentId);
    if (!assessment) {
      return res.status(404).json({ success: false, message: 'Assessment not found.' });
    }

    const question = assessment.questions.id(questionId);
    if (!question) {
      return res.status(404).json({ success: false, message: 'Question not found.' });
    }

    if (questionText) question.questionText = questionText.trim();
    if (type) question.type = type;
    if (options !== undefined) question.options = options;
    if (correctAnswer !== undefined) question.correctAnswer = correctAnswer;
    if (correctAnswerIndex !== undefined) question.correctAnswerIndex = Number(correctAnswerIndex);
    if (marks !== undefined) question.marks = Number(marks);
    if (evaluationInstructions !== undefined) question.evaluationInstructions = evaluationInstructions;

    assessment.totalMarks = assessment.questions.reduce((sum, q) => sum + (q.marks || 1), 0);

    await course.save();

    return res.status(200).json({
      success: true,
      message: 'Question updated successfully!',
      course,
      assessment
    });
  } catch (error) {
    console.error('Update Question Error:', error);
    return res.status(500).json({ success: false, message: 'Server error updating question.' });
  }
};

exports.deleteQuestion = async (req, res) => {
  try {
    const { assessmentId, questionId } = req.params;
    const course = req.course;
    const assessment = course.assessments.id(assessmentId);

    if (!assessment) {
      return res.status(404).json({ success: false, message: 'Assessment not found.' });
    }

    assessment.questions = assessment.questions.filter(q => q._id.toString() !== questionId);
    assessment.totalMarks = assessment.questions.reduce((sum, q) => sum + (q.marks || 1), 0);

    await course.save();

    return res.status(200).json({
      success: true,
      message: 'Question removed successfully!',
      course,
      assessment
    });
  } catch (error) {
    console.error('Delete Question Error:', error);
    return res.status(500).json({ success: false, message: 'Server error deleting question.' });
  }
};

exports.reorderQuestions = async (req, res) => {
  try {
    const { assessmentId } = req.params;
    const { questions } = req.body;
    const course = req.course;
    const assessment = course.assessments.id(assessmentId);

    if (!assessment) {
      return res.status(404).json({ success: false, message: 'Assessment not found.' });
    }

    if (Array.isArray(questions)) {
      assessment.questions = questions;
      await course.save();
    }

    return res.status(200).json({ success: true, message: 'Questions reordered!', course, assessment });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

exports.getAssessment = async (req, res) => {
  try {
    return res.status(200).json({ success: true, assessment: req.assessment });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

exports.updateAssessment = async (req, res) => {
  try {
    const { title, instructions, passingScore, questions } = req.body;
    const course = req.course;
    const assessment = req.assessment;

    if (title) assessment.title = title.trim();
    if (instructions !== undefined) assessment.instructions = instructions;
    if (passingScore !== undefined) assessment.passingScore = Number(passingScore);
    if (questions !== undefined) assessment.questions = questions;

    await course.save();
    return res.status(200).json({ success: true, message: 'Assessment updated!', course, assessment });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

exports.deleteAssessment = async (req, res) => {
  try {
    const course = req.course;
    const idx = req.assessmentIndex;
    course.assessments.splice(idx, 1);
    await course.save();
    return res.status(200).json({ success: true, message: 'Assessment deleted!', course });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

// ─── INSTRUCTOR SUBMISSIONS & AUDITABLE GRADING ───
exports.getAssessmentSubmissions = async (req, res) => {
  try {
    const { assessmentId } = req.params;
    const [assessmentRows, quizRows] = await Promise.all([
      AssessmentAttempt.find({
        assessmentId,
        submissionStatus: { $in: ['submitted', 'timed_out'] }
      })
        .sort({ submittedAt: -1 })
        .lean(),
      QuizAttempt.find({
        quizId: assessmentId,
        status: { $in: ['submitted', 'graded', 'pending_review'] }
      })
        .sort({ submittedAt: -1 })
        .lean()
    ]);

    const submissions = assessmentRows.length > 0
      ? assessmentRows.map((a) => ({
        ...a,
        totalScore: a.obtainedMarks ?? 0,
        maxScore: a.totalMarks ?? 0,
        gradeResult: a.resultStatus === 'PASS' ? 'passed' : a.resultStatus === 'FAIL' ? 'failed' : 'pending',
        status: 'graded'
      }))
      : quizRows.map((q) => ({
        ...q,
        assessmentId: q.quizId,
        assessmentTitle: q.quizTitle
      }));

    return res.status(200).json({
      success: true,
      count: submissions.length,
      submissions
    });
  } catch (error) {
    console.error('Get Assessment Submissions Error:', error);
    return res.status(500).json({ success: false, message: 'Server error fetching submissions.' });
  }
};

exports.getSubmissionDetails = async (req, res) => {
  try {
    const { submissionId } = req.params;
    let submission = await AssessmentAttempt.findById(submissionId);
    if (!submission) {
      submission = await QuizAttempt.findById(submissionId);
    }

    if (!submission) {
      return res.status(404).json({ success: false, message: 'Submission record not found.' });
    }

    return res.status(200).json({ success: true, submission });
  } catch (error) {
    console.error('Get Submission Details Error:', error);
    return res.status(500).json({ success: false, message: 'Server error fetching submission details.' });
  }
};

// Grade Submission with Append-Only Audit History
exports.gradeSubmission = async (req, res) => {
  try {
    const { submissionId } = req.params;
    const { answers, generalFeedback, reason } = req.body;

    let isQuiz = false;
    let submission = await AssessmentAttempt.findById(submissionId);
    if (!submission) {
      submission = await QuizAttempt.findById(submissionId);
      isQuiz = Boolean(submission);
    }
    if (!submission) {
      return res.status(404).json({ success: false, message: 'Submission record not found.' });
    }

    if (Array.isArray(answers)) {
      answers.forEach((gradedAns) => {
        const targetAns = submission.answers.id(gradedAns._id) || submission.answers.find(a => a.questionId.toString() === gradedAns.questionId);
        if (targetAns) {
          if (gradedAns.marksAwarded !== undefined) {
            targetAns.marksAwarded = Number(gradedAns.marksAwarded);
          }
          if (gradedAns.feedback !== undefined && targetAns.feedback !== undefined) {
            targetAns.feedback = gradedAns.feedback;
          }
          if (gradedAns.isCorrect !== undefined) {
            targetAns.isCorrect = Boolean(gradedAns.isCorrect);
          }
        }
      });
    }

    if (generalFeedback !== undefined) {
      submission.generalFeedback = generalFeedback;
    }

    // Recalculate Total Score
    const totalScore = submission.answers.reduce((sum, a) => sum + (a.marksAwarded || 0), 0);
    const maxScore = submission.answers.reduce((sum, a) => sum + (a.maxMarks || 1), 0);
    const percentage = maxScore > 0 ? Math.round((totalScore / maxScore) * 100) : 0;

    const course = await Course.findById(submission.courseId);
    const targetAssessmentId = isQuiz ? submission.quizId : submission.assessmentId;
    const assessment = course && course.assessments ? course.assessments.id(targetAssessmentId) : null;
    const passingMarks = assessment ? assessment.passingMarks : Math.round(maxScore * 0.5);

    const gradeResult = totalScore >= passingMarks ? 'passed' : 'failed';

    if (isQuiz) {
      submission.totalScore = totalScore;
      submission.maxScore = maxScore;
      submission.percentage = percentage;
      submission.gradeResult = gradeResult;
      submission.status = 'graded';
    } else {
      submission.obtainedMarks = totalScore;
      submission.totalMarks = maxScore;
      submission.percentage = percentage;
      submission.resultStatus = gradeResult === 'passed' ? 'PASS' : 'FAIL';
      submission.submissionStatus = 'submitted';
    }

    // REQUIREMENT 27: APPEND-ONLY AUDIT RECORDING
    const newGradeRecord = {
      score: totalScore,
      maxScore: maxScore,
      gradeResult: gradeResult,
      recordedBy: req.user.fullName || 'Instructor',
      recordedByRole: 'instructor',
      timestamp: new Date(),
      reason: reason || 'Instructor evaluated submission',
      feedback: generalFeedback || ''
    };

    if (!Array.isArray(submission.gradeRecords)) {
      submission.gradeRecords = [];
    }
    submission.gradeRecords.push(newGradeRecord);

    await submission.save();

    return res.status(200).json({
      success: true,
      message: 'Submission graded successfully! Grade audit record logged.',
      submission,
      auditRecord: newGradeRecord
    });
  } catch (error) {
    console.error('Grade Submission Error:', error);
    return res.status(500).json({ success: false, message: 'Server error while grading submission.' });
  }
};

// ─── LEARNER COURSES & RATINGS ───
exports.getPublishedCourses = async (req, res) => {
  try {
    const { search, category, level, instructorId, instructor, page, limit } = req.query;
    const hasPagination = page !== undefined || limit !== undefined;
    const isDefaultCatalog = !search && (!category || category === 'All') && (!level || level === 'All') && !instructorId && !instructor && !hasPagination;

    res.set('Cache-Control', 'public, max-age=45, stale-while-revalidate=90');

    if (isDefaultCatalog && courseCache.published && Date.now() < courseCache.publishedExpiry) {
      return res.status(200).json({ success: true, courses: courseCache.published });
    }

    const filter = { status: { $in: ['published', 'completed'] } };

    const targetInstructorId = instructorId || instructor;
    if (targetInstructorId && mongoose.Types.ObjectId.isValid(targetInstructorId)) {
      const InstructorApplication = require('../model/InstructorApplication');
      const appDoc = await InstructorApplication.findOne({
        $or: [
          { instructorId: new mongoose.Types.ObjectId(targetInstructorId) },
          { _id: new mongoose.Types.ObjectId(targetInstructorId) }
        ]
      }).select('_id instructorId').lean();

      const candidateIds = [targetInstructorId, new mongoose.Types.ObjectId(targetInstructorId)];
      if (appDoc?._id) candidateIds.push(appDoc._id, String(appDoc._id));
      if (appDoc?.instructorId) candidateIds.push(appDoc.instructorId, String(appDoc.instructorId));

      filter.$or = [
        { instructorId: { $in: candidateIds } }
      ];
    }

    if (category && category !== 'All' && category !== 'all') {
      filter.category = category;
    }
    if (level && level !== 'All' && level !== 'All Skill Levels') {
      filter.skillLevel = level;
    }
    if (search && search.trim()) {
      const searchRegex = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      const InstructorApplication = require('../model/InstructorApplication');
      const matchingApps = await InstructorApplication.find({ fullName: searchRegex })
        .select('instructorId _id')
        .lean();
      const matchingInstructorIds = matchingApps
        .flatMap((a) => [a.instructorId, a._id])
        .filter((id) => id && mongoose.Types.ObjectId.isValid(id));

      const searchConditions = [
        { title: searchRegex },
        { description: searchRegex },
        { instructorName: searchRegex },
        ...(matchingInstructorIds.length > 0 ? [{ instructorId: { $in: matchingInstructorIds } }] : []),
        { tags: searchRegex },
        { skills: searchRegex }
      ];
      if (filter.$or) {
        filter.$and = [
          { $or: filter.$or },
          { $or: searchConditions }
        ];
        delete filter.$or;
      } else {
        filter.$or = searchConditions;
      }
    }

    // 1 & 2. Fetch courses, module counts, enrollment counts, and canonical review stats concurrently
    const [courses, moduleCounts, enrolmentsGrouped, reviewsGrouped] = await Promise.all([
      Course.find(filter)
        .select('title category skillLevel language price description shortDescription certificate thumbnail instructorId instructorName rating reviewCount overviewViews status courseAssessments createdAt updatedAt')
        .sort({ createdAt: -1 })
        .lean(),
      Course.aggregate([
        { $match: filter },
        {
          $project: {
            moduleCount: {
              $size: {
                $filter: {
                  input: { $ifNull: ['$modules', []] },
                  as: 'm',
                  cond: {
                    $or: [
                      { $eq: ['$$m.state', 'published'] },
                      { $eq: ['$$m.status', 'published'] }
                    ]
                  }
                }
              }
            }
          }
        }
      ]),
      Enrolment.aggregate([
        { $group: { _id: '$courseId', count: { $sum: 1 } } }
      ]),
      CourseReview.aggregate([
        { $group: { _id: '$courseId', avgRating: { $avg: '$rating' }, count: { $sum: 1 } } }
      ])
    ]);

    const moduleCountMap = {};
    moduleCounts.forEach(item => {
      if (item._id) moduleCountMap[item._id.toString()] = item.moduleCount || 0;
    });

    const enrolmentsCountMap = {};
    enrolmentsGrouped.forEach(item => {
      if (item._id) enrolmentsCountMap[item._id.toString()] = item.count;
    });

    const reviewStatsMap = {};
    reviewsGrouped.forEach(item => {
      if (item._id) {
        reviewStatsMap[item._id.toString()] = {
          rating: item.count > 0 && item.avgRating !== null ? Number(item.avgRating.toFixed(1)) : null,
          reviewCount: item.count || 0
        };
      }
    });

    // Batch-resolve live instructor details from InstructorApplication (avoids N+1 queries)
    const InstructorApplication = require('../model/InstructorApplication');
    const rawInstructorIds = [...new Set(
      courses
        .map((c) => (c.instructorId && typeof c.instructorId === 'object' ? c.instructorId._id : c.instructorId))
        .filter((id) => id && mongoose.Types.ObjectId.isValid(id))
        .map((id) => String(id))
    )];
    const instructorAppMap = new Map();
    if (rawInstructorIds.length > 0) {
      const objectIds = rawInstructorIds.map((id) => new mongoose.Types.ObjectId(id));
      const apps = await InstructorApplication.find({
        $or: [
          { instructorId: { $in: objectIds } },
          { _id: { $in: objectIds } }
        ]
      })
        .select('_id instructorId fullName avatar designation professionalInfo.currentRole personalInfo.professionalTitle bio')
        .lean();
      apps.forEach((app) => {
        if (app.instructorId) instructorAppMap.set(String(app.instructorId), app);
        if (app._id) instructorAppMap.set(String(app._id), app);
      });
    }

    const courseList = courses.map((c) => {
      const idKey = c._id.toString();
      const mCount = moduleCountMap[idKey] || 0;
      c.moduleCount = mCount;
      c.modulesCount = mCount;
      c.learnersCount = enrolmentsCountMap[idKey] || 0;
      const revStats = reviewStatsMap[idKey];
      c.rating = revStats ? revStats.rating : null;
      c.reviewCount = revStats ? revStats.reviewCount : 0;

      const inst = (c.instructorId && typeof c.instructorId === 'object') ? c.instructorId : null;
      const instIdStr = inst?._id ? String(inst._id) : (c.instructorId ? String(c.instructorId) : null);
      const appDoc = instIdStr ? instructorAppMap.get(instIdStr) : null;

      const liveName = appDoc?.fullName || inst?.fullName || c.instructorName || 'UpSkillr Instructor';
      const liveAvatar = appDoc?.avatar ?? inst?.avatar ?? c.instructorAvatar ?? null;
      const liveDesignation = appDoc?.designation || appDoc?.professionalInfo?.currentRole || appDoc?.personalInfo?.professionalTitle || inst?.designation || inst?.specialization || c.instructorDesignation || 'Software Engineer';
      const liveBio = appDoc?.bio || inst?.bio || '';

      c.instructorAvatar = liveAvatar;
      c.instructorName = liveName;
      c.instructorDesignation = liveDesignation;
      c.instructor = {
        _id: inst?._id || appDoc?.instructorId || appDoc?._id || c.instructorId || undefined,
        name: liveName,
        fullName: liveName,
        avatar: liveAvatar,
        designation: liveDesignation,
        bio: liveBio
      };

      // Ensure normalized description
      c.description = c.description || c.shortDescription || c.fullDescription || '';

      // Explicit certificate boolean synchronized with Course settings
      syncCourseCertificateFields(c, isCourseCertificateEnabled(c));

      // Published modules count (preserve aggregated mCount when modules array is not projected)
      const publishedModules = Array.isArray(c.modules)
        ? c.modules.filter(m => m.state === 'published' || m.status === 'published')
        : [];
      if (Array.isArray(c.modules)) {
        c.modules = publishedModules;
        c.moduleCount = publishedModules.length;
        c.modulesCount = publishedModules.length;
      }

      // Assessment count (course-level + module-level assessments/quizzes)
      const courseLevelAssessments = Array.isArray(c.courseAssessments)
        ? c.courseAssessments.filter((a) => a && (!a.state || a.state === 'published' || a.status === 'published' || a.state === 'completed' || a.completed === 'completed')).length
        : 0;
      let moduleLevelAssessments = 0;
      for (const mod of publishedModules) {
        if (Array.isArray(mod.assessments)) {
          moduleLevelAssessments += mod.assessments.filter((a) => a && (!a.state || a.state === 'published' || a.status === 'published' || a.state === 'completed' || a.status === 'completed')).length;
        }
        if (Array.isArray(mod.lessons)) {
          moduleLevelAssessments += mod.lessons.filter((l) => l && (l.type === 'assessment' || l.type === 'quiz')).length;
        }
      }
      c.assessmentCount = courseLevelAssessments + moduleLevelAssessments;

      // Total completion time calculation from lessons, videos, and assessments
      let totalDurationSeconds = 0;
      let hasDuration = false;

      for (const mod of publishedModules) {
        for (const les of (mod.lessons || [])) {
          if (les.duration) {
            if (typeof les.duration === 'number' && les.duration > 0) {
              totalDurationSeconds += les.duration;
              hasDuration = true;
            } else if (typeof les.duration === 'string') {
              const mMatch = les.duration.match(/(\d+)\s*m/i);
              const sMatch = les.duration.match(/(\d+)\s*s/i);
              const hMatch = les.duration.match(/(\d+)\s*h/i);
              if (mMatch || sMatch || hMatch) {
                hasDuration = true;
                if (hMatch) totalDurationSeconds += parseInt(hMatch[1], 10) * 3600;
                if (mMatch) totalDurationSeconds += parseInt(mMatch[1], 10) * 60;
                if (sMatch) totalDurationSeconds += parseInt(sMatch[1], 10);
              }
            }
          }
          for (const item of (les.items || [])) {
            const vidDur = item.video?.duration || item.duration || 0;
            if (vidDur > 0) {
              totalDurationSeconds += Math.round(vidDur);
              hasDuration = true;
            }
          }
        }
      }

      for (const ca of (c.courseAssessments || [])) {
        if (ca.durationMinutes && ca.durationMinutes > 0 && ca.durationMinutes < 1000) {
          totalDurationSeconds += ca.durationMinutes * 60;
          hasDuration = true;
        }
      }

      if (hasDuration && totalDurationSeconds > 0) {
        const hours = Math.floor(totalDurationSeconds / 3600);
        const minutes = Math.floor((totalDurationSeconds % 3600) / 60);
        if (hours > 0 && minutes > 0) {
          c.formattedDuration = `Up to ${hours}h ${minutes}m`;
        } else if (hours > 0) {
          c.formattedDuration = `Up to ${hours}h`;
        } else if (minutes > 0) {
          c.formattedDuration = `Up to ${minutes}m`;
        } else {
          c.formattedDuration = `Up to 1m`;
        }
      } else {
        c.formattedDuration = 'Duration unavailable';
      }

      delete c.courseAssessments;

      return c;
    });

    await attachResolvedInstructorToCourses(courseList);

    // Never expose internal/peer instructor IDs, emails, or Cloudinary public IDs in public catalog
    for (const c of courseList) {
      delete c.thumbnail_public_id;
      delete c.instructorId;
      if (c.instructor && typeof c.instructor === 'object') {
        delete c.instructor._id;
        delete c.instructor.email;
      }
    }

    if (isDefaultCatalog) {
      courseCache.published = courseList;
      courseCache.publishedExpiry = Date.now() + 45000;
    }

    if (hasPagination) {
      const safePage = Math.max(1, parseInt(page, 10) || 1);
      const safeLimit = Math.min(Math.max(1, parseInt(limit, 10) || 12), 100);
      const total = courseList.length;
      const paginatedCourses = courseList.slice((safePage - 1) * safeLimit, safePage * safeLimit);
      return res.status(200).json({
        success: true,
        courses: paginatedCourses,
        pagination: {
          currentPage: safePage,
          limit: safeLimit,
          total,
          totalPages: Math.max(1, Math.ceil(total / safeLimit))
        }
      });
    }

    return res.status(200).json({ success: true, courses: courseList });
  } catch (error) {
    console.error('Get Published Courses Error:', error);
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

exports.enrolInCourse = async (req, res) => {
  try {
    const courseId = req.params.courseId || req.body.courseId;
    if (!courseId) {
      return res.status(400).json({ success: false, message: 'Course ID is required.' });
    }

    const course = await Course.findById(courseId);
    const isEnrollable = course && (
      course.status === 'published' ||
      course.state === 'published' ||
      course.status === 'completed' ||
      course.state === 'completed'
    );
    if (!isEnrollable) {
      return res.status(404).json({ success: false, message: 'Course not available for enrolment.' });
    }

    const existingEnrolment = await Enrolment.findOne({ learnerId: req.user.id, courseId });
    if (existingEnrolment) {
      return res.status(200).json({
        success: true,
        message: 'Already enrolled in this course!',
        enrolment: existingEnrolment
      });
    }

    let learnerName = req.user.fullName;
    let learnerEmail = req.user.email;
    if (!learnerName || !learnerEmail) {
      const learner = await Learner.findById(req.user.id);
      if (learner) {
        learnerName = learnerName || learner.fullName;
        learnerEmail = learnerEmail || learner.email;
      }
    }

    const enrolment = new Enrolment({
      learnerId: req.user.id,
      learnerName: learnerName || 'Learner',
      learnerEmail: learnerEmail || 'learner@upskillr.com',
      courseId: course._id,
      courseTitle: course.title,
      completedLessons: [],
      progressPercentage: 0,
      status: 'active'
    });

    await enrolment.save();

    try {
      const { logLearnerActivity } = require('../services/activityService');
      logLearnerActivity(req.user.id, {
        activityType: 'course_enrolled',
        title: 'Enrolled in Course',
        description: `Started learning ${course.title}`,
        courseId: course._id,
        courseTitle: course.title,
        referenceId: `enrol_${enrolment._id}`,
        points: 0,
        createdAt: new Date()
      }).catch(() => { });
    } catch (_) { }

    return res.status(201).json({
      success: true,
      message: `Enrolled successfully in ${course.title}!`,
      enrolment
    });
  } catch (error) {
    if (error && error.code === 11000) {
      const existingEnrolment = await Enrolment.findOne({ learnerId: req.user.id, courseId: req.params.courseId || req.body.courseId });
      if (existingEnrolment) {
        return res.status(200).json({
          success: true,
          message: 'Already enrolled in this course!',
          enrolment: existingEnrolment
        });
      }
    }
    console.error('Enrol Error:', error);
    return res.status(500).json({ success: false, message: 'Server error enrolling in course.' });
  }
};

/**
 * Accurately compute progress percentage and status for an enrolment given a course.
 * 
 * Formula:
 * Course Progress = (Number of completed required content items / Total required content items) * 100
 * Module Progress = (Completed required content items in that module / Total required content items in that module) * 100
 * 
 * Status Classification:
 * - Not Started: No required content items completed (0%).
 * - In Progress: At least one required content item completed, below 100%.
 * - Completed: Every required content item across all published modules completed (exactly 100%).
 * 
 * A course below 100% must NEVER be marked or returned as completed.
 */
const calculateEnrolmentProgress = (course, enrolment) => {
  if (!course || !enrolment) {
    return {
      progressPercentage: 0,
      status: 'active',
      isCompleted: false,
      completedContentsCount: 0,
      totalContentsCount: 1,
      completedLessonsCount: 0,
      totalLessonsCount: 1,
      modulesProgress: [],
      pubItemIds: new Set(),
      lessonToItemsMap: new Map(),
      allVisibleLessons: []
    };
  }

  const sanitized = sanitizeCourseForLearner(course);
  const pubModules = sanitized?.modules || [];
  const completedList = (enrolment.completedLessons || []).map(k => String(k));
  const completedModulesSet = new Set((enrolment.completedModules || []).map(k => String(k)));

  let totalRequiredItems = 0;
  let completedRequiredItems = 0;
  const modulesProgress = [];
  const pubItemIds = new Set();
  const lessonToItemsMap = new Map();
  const allVisibleLessons = [];

  pubModules.forEach((m) => {
    let modTotal = 0;
    let modDone = 0;
    const lessons = Array.isArray(m.lessons) ? m.lessons : [];

    lessons.forEach((l) => {
      allVisibleLessons.push(l);
      const lItems = Array.isArray(l.items) && l.items.length > 0
        ? l.items
        : (Array.isArray(l.contentItems) && l.contentItems.length > 0 ? l.contentItems : []);

      const itemIds = lItems.map(i => String(i._id));
      lessonToItemsMap.set(String(l._id), itemIds);
      itemIds.forEach(id => pubItemIds.add(id));

      if (lItems.length > 0) {
        lItems.forEach((it) => {
          modTotal += 1;
          totalRequiredItems += 1;
          if (completedList.includes(String(it._id))) {
            modDone += 1;
            completedRequiredItems += 1;
          }
        });
      } else {
        modTotal += 1;
        totalRequiredItems += 1;
        pubItemIds.add(String(l._id));
        if (completedList.includes(String(l._id))) {
          modDone += 1;
          completedRequiredItems += 1;
        }
      }
    });

    const modIsCompleted = modTotal > 0 && modDone >= modTotal;
    const modPct = modTotal > 0
      ? (modIsCompleted ? 100 : Math.min(Math.round((modDone / modTotal) * 100), 99))
      : 0;
    modulesProgress.push({
      _id: m._id,
      title: m.title,
      totalItems: modTotal,
      completedItems: modDone,
      progressPercentage: modPct,
      isCompleted: modIsCompleted,
      isConfirmedCompleted: completedModulesSet.has(String(m._id))
    });
  });

  let progressPercentage = 0;
  let status = 'active';

  if (totalRequiredItems > 0) {
    if (completedRequiredItems >= totalRequiredItems) {
      progressPercentage = 100;
      status = 'completed';
    } else if (completedRequiredItems > 0) {
      progressPercentage = Math.min(Math.round((completedRequiredItems / totalRequiredItems) * 100), 99);
      status = 'in_progress';
    } else {
      progressPercentage = 0;
      status = 'active';
    }
  } else {
    progressPercentage = 0;
    status = 'active';
  }

  const isCompleted = progressPercentage === 100 && status === 'completed';

  return {
    progressPercentage,
    status,
    isCompleted,
    completedContentsCount: completedRequiredItems,
    totalContentsCount: Math.max(totalRequiredItems, 1),
    completedLessonsCount: completedRequiredItems,
    totalLessonsCount: Math.max(totalRequiredItems, 1),
    modulesProgress,
    pubItemIds,
    lessonToItemsMap,
    allVisibleLessons
  };
};
exports.calculateEnrolmentProgress = calculateEnrolmentProgress;

/**
 * Merges watched intervals and calculates total unique seconds and percentage watched.
 * Clamps each interval to [0, duration] and merges overlapping/adjacent segments.
 */
const mergeWatchedIntervals = (existingIntervals = [], newIntervals = [], duration = 0) => {
  const all = [...(existingIntervals || []), ...(newIntervals || [])];
  if (!all.length || !duration || duration <= 0) {
    return { mergedIntervals: [], uniqueWatchedDuration: 0, watchPercentage: 0, maxWatchedTime: 0 };
  }

  const valid = [];
  for (const item of all) {
    if (!item) continue;
    let s = Number(item.start);
    let e = Number(item.end);
    if (isNaN(s) || isNaN(e)) continue;
    s = Math.max(0, Math.min(s, duration));
    e = Math.max(0, Math.min(e, duration));
    if (e > s) {
      valid.push({ start: Math.round(s * 10) / 10, end: Math.round(e * 10) / 10 });
    }
  }

  if (!valid.length) {
    return { mergedIntervals: [], uniqueWatchedDuration: 0, watchPercentage: 0, maxWatchedTime: 0 };
  }

  // Sort by start ascending, then end descending
  valid.sort((a, b) => a.start - b.start || b.end - a.end);

  const merged = [valid[0]];
  for (let i = 1; i < valid.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = valid[i];

    if (curr.start <= prev.end + 0.5) {
      prev.end = Math.max(prev.end, curr.end);
    } else {
      merged.push({ start: curr.start, end: curr.end });
    }
  }

  let uniqueSeconds = 0;
  let maxWatched = 0;
  for (const seg of merged) {
    uniqueSeconds += (seg.end - seg.start);
    if (seg.end > maxWatched) {
      maxWatched = seg.end;
    }
  }

  uniqueSeconds = Math.min(uniqueSeconds, duration);
  const percentage = Math.min(100, Math.round((uniqueSeconds / duration) * 100));

  return {
    mergedIntervals: merged,
    uniqueWatchedDuration: Math.round(uniqueSeconds * 10) / 10,
    watchPercentage: percentage,
    maxWatchedTime: Math.min(duration, Math.round(maxWatched * 10) / 10)
  };
};
exports.mergeWatchedIntervals = mergeWatchedIntervals;

/**
 * Resolves lesson and content item details to determine if it is a video,
 * and extracts the true total video duration in seconds.
 */
const getVideoDetailsForLesson = (course, targetIdentifier, explicitLessonId = null) => {
  if (!course) return { isVideo: false, duration: 0 };
  const targetStr = String(targetIdentifier || '').trim();
  const explicitStr = String(explicitLessonId || '').trim();

  let matchedModule = null;
  let matchedLesson = null;
  let matchedItem = null;

  // Search course modules
  if (Array.isArray(course.modules)) {
    for (const mod of course.modules) {
      if (!Array.isArray(mod.lessons)) continue;
      for (const les of mod.lessons) {
        const lesIdStr = String(les._id || '');
        const items = les.items || les.contentItems || [];

        // Check if any item matches target
        for (const it of items) {
          const itIdStr = String(it._id || '');
          if (targetStr && (itIdStr === targetStr || itIdStr === explicitStr)) {
            matchedModule = mod;
            matchedLesson = les;
            matchedItem = it;
            break;
          }
        }
        if (matchedItem) break;

        // Check if lesson matches target
        if (targetStr && (lesIdStr === targetStr || lesIdStr === explicitStr)) {
          matchedModule = mod;
          matchedLesson = les;
          matchedItem = items.find(i => i.type === 'video') || items[0] || null;
          break;
        }
      }
      if (matchedLesson) break;
    }

    // Support index matching like "0-0" or numeric index
    if (!matchedLesson && targetStr) {
      if (targetStr.includes('-')) {
        const [mIdxStr, lIdxStr] = targetStr.split('-');
        const mIdx = parseInt(mIdxStr, 10);
        const lIdx = parseInt(lIdxStr, 10);
        if (!isNaN(mIdx) && !isNaN(lIdx) && course.modules[mIdx]?.lessons?.[lIdx]) {
          matchedModule = course.modules[mIdx];
          matchedLesson = matchedModule.lessons[lIdx];
          const items = matchedLesson.items || matchedLesson.contentItems || [];
          matchedItem = items.find(i => i.type === 'video') || items[0] || null;
        }
      } else {
        const numIdx = parseInt(targetStr, 10);
        if (!isNaN(numIdx) && String(numIdx) === targetStr) {
          let count = 0;
          for (const mod of course.modules) {
            for (const les of (mod.lessons || [])) {
              if (count === numIdx) {
                matchedModule = mod;
                matchedLesson = les;
                const items = les.items || les.contentItems || [];
                matchedItem = items.find(i => i.type === 'video') || items[0] || null;
                break;
              }
              count++;
            }
            if (matchedLesson) break;
          }
        }
      }
    }
  }

  // Check top-level course.lessons if present
  if (!matchedLesson && Array.isArray(course.lessons)) {
    for (const les of course.lessons) {
      const lesIdStr = String(les._id || '');
      if (targetStr && (lesIdStr === targetStr || lesIdStr === explicitStr)) {
        matchedLesson = les;
        const items = les.items || les.contentItems || [];
        matchedItem = items.find(i => i.type === 'video') || items[0] || null;
        break;
      }
    }
  }

  if (!matchedLesson && !matchedItem) {
    return { isVideo: false, duration: 0 };
  }

  const itemType = (matchedItem?.type || '').toLowerCase();
  const lessonType = (matchedLesson?.type || '').toLowerCase();
  const rawVideoUrl = matchedItem?.video?.videoUrl || matchedLesson?.video?.videoUrl || matchedLesson?.videoUrl || '';
  const rawMuxId = matchedItem?.video?.muxSignedPlaybackId || matchedItem?.video?.muxPlaybackId || matchedLesson?.video?.muxPlaybackId || '';
  const hasPlayableVideo = Boolean(
    (typeof rawVideoUrl === 'string' && rawVideoUrl.trim().length > 0) ||
    (typeof rawMuxId === 'string' && rawMuxId.trim().length > 0) ||
    (typeof matchedItem?.video?.cloudinaryPublicId === 'string' && matchedItem.video.cloudinaryPublicId.trim().length > 0) ||
    (typeof matchedItem?.video?.cloudinaryUrl === 'string' && matchedItem.video.cloudinaryUrl.trim().length > 0)
  );

  const isVideo = itemType === 'video' || lessonType === 'video' || hasPlayableVideo;
  if (!isVideo) {
    return {
      isVideo: false,
      hasPlayableVideo: false,
      lessonId: matchedLesson?._id ? String(matchedLesson._id) : null,
      contentItemId: matchedItem?._id ? String(matchedItem._id) : null,
      duration: 0
    };
  }

  // Extract total duration
  let duration = 0;
  if (matchedItem?.video?.duration && Number(matchedItem.video.duration) > 0) {
    duration = Number(matchedItem.video.duration);
  } else if (matchedLesson?.video?.duration && Number(matchedLesson.video.duration) > 0) {
    duration = Number(matchedLesson.video.duration);
  } else if (typeof matchedLesson?.duration === 'number' && matchedLesson.duration > 0) {
    duration = matchedLesson.duration;
  } else if (typeof matchedLesson?.duration === 'string') {
    const str = matchedLesson.duration.trim();
    if (str.includes(':')) {
      const parts = str.split(':').map(Number);
      if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
        duration = parts[0] * 60 + parts[1];
      }
    } else {
      const num = parseFloat(str);
      if (!isNaN(num) && num > 0) {
        duration = Math.round(num * 60);
      }
    }
  }

  return {
    isVideo: true,
    hasPlayableVideo,
    lessonId: matchedLesson?._id ? String(matchedLesson._id) : targetStr,
    contentItemId: matchedItem?._id ? String(matchedItem._id) : (matchedLesson?._id ? String(matchedLesson._id) : targetStr),
    moduleId: matchedModule?._id ? String(matchedModule._id) : null,
    duration: Math.round(duration),
    matchedItem,
    matchedLesson
  };
};
exports.getVideoDetailsForLesson = getVideoDetailsForLesson;

/**
 * Resolves whether the given target (item ID, lesson ID, or index) is or contains a quiz,
 * and returns all relevant quiz assessment objects that must be submitted to complete the content.
 */
const getQuizDetailsForLesson = (course, targetIdentifier, explicitLessonId = null) => {
  if (!course) return { isQuiz: false, quizzes: [] };
  const targetStr = String(targetIdentifier || '').trim();

  // Helper to determine if an item is truly a quiz
  const isItemQuiz = (it) => {
    if (!it) return false;
    const rawType = String(it.type || '').trim().toLowerCase();
    const nonQuizTypes = ['video', 'article', 'article_md', 'pdf', 'note', 'text', 'document', 'image', 'resource', 'code', 'exercise'];
    if (nonQuizTypes.includes(rawType)) {
      return false;
    }
    const hasQuestions = (Array.isArray(it.quiz?.questions) && it.quiz.questions.length > 0) ||
      (Array.isArray(it.questions) && it.questions.length > 0);
    return rawType === 'quiz' || rawType.includes('quiz') || rawType === 'assessment' || hasQuestions;
  };

  // Helper to determine if a lesson is a quiz
  const isLessonQuiz = (les) => {
    if (!les) return false;
    const lesType = String(les.type || '').trim().toLowerCase();
    const nonQuizTypes = ['video', 'article', 'article_md', 'pdf', 'note', 'text', 'document'];
    if (nonQuizTypes.includes(lesType)) {
      return false;
    }
    const hasQuestions = (Array.isArray(les.quiz?.questions) && les.quiz.questions.length > 0) ||
      (Array.isArray(les.questions) && les.questions.length > 0);
    return lesType === 'quiz' || lesType.includes('quiz') || hasQuestions;
  };

  const quizzes = [];

  // STEP 1: First check if targetStr matches an individual content item!
  // If targetStr matches a specific content item, this request is for that item ONLY.
  if (Array.isArray(course.modules)) {
    for (const mod of course.modules) {
      for (const les of (mod.lessons || [])) {
        const items = les.items || les.contentItems || [];
        for (const it of items) {
          if (targetStr && String(it._id || '') === targetStr) {
            if (isItemQuiz(it)) {
              quizzes.push({
                assessmentId: it._id,
                title: it.title || les.title || 'Quiz',
                moduleId: mod._id || null,
                lessonId: les._id || null,
                isDirectItem: true
              });
              return { isQuiz: true, isDirectItem: true, quizzes };
            }
            return { isQuiz: false, isDirectItem: true, quizzes: [] };
          }
        }
      }
    }
  }

  // Also check top-level course.lessons for individual items
  if (Array.isArray(course.lessons)) {
    for (const les of course.lessons) {
      const items = les.items || les.contentItems || [];
      for (const it of items) {
        if (targetStr && String(it._id || '') === targetStr) {
          if (isItemQuiz(it)) {
            quizzes.push({
              assessmentId: it._id,
              title: it.title || les.title || 'Quiz',
              moduleId: null,
              lessonId: les._id || null,
              isDirectItem: true
            });
            return { isQuiz: true, isDirectItem: true, quizzes };
          }
          return { isQuiz: false, isDirectItem: true, quizzes: [] };
        }
      }
    }
  }

  // STEP 2: Check course-level courseAssessments
  if (Array.isArray(course.courseAssessments)) {
    for (const ca of course.courseAssessments) {
      if (String(ca._id) === targetStr) {
        quizzes.push({
          assessmentId: ca._id,
          title: ca.title || 'Course Assessment',
          moduleId: null,
          lessonId: null,
          isDirectItem: true
        });
        return { isQuiz: true, quizzes };
      }
    }
  }

  // STEP 3: If targetStr did NOT match any content item, check if it matches a LESSON (or combinedKey / index)
  if (Array.isArray(course.modules)) {
    for (let mIdx = 0; mIdx < course.modules.length; mIdx++) {
      const mod = course.modules[mIdx];
      for (let lIdx = 0; lIdx < (mod.lessons || []).length; lIdx++) {
        const les = mod.lessons[lIdx];
        const lesIdStr = String(les._id || '');
        const items = les.items || les.contentItems || [];
        const combinedKey = `${mIdx}-${lIdx}`;

        const isLessonMatch = targetStr && (lesIdStr === targetStr || targetStr === combinedKey);

        if (isLessonMatch) {
          items.forEach(it => {
            if (isItemQuiz(it)) {
              quizzes.push({
                assessmentId: it._id,
                title: it.title || les.title || 'Quiz',
                moduleId: mod._id || null,
                lessonId: les._id || null,
                isDirectItem: false
              });
            }
          });

          if (isLessonQuiz(les) && quizzes.length === 0) {
            quizzes.push({
              assessmentId: les._id,
              title: les.title || 'Quiz',
              moduleId: mod._id || null,
              lessonId: les._id || null,
              isDirectItem: false
            });
          }

          return {
            isQuiz: quizzes.length > 0,
            isLessonLevel: true,
            quizzes
          };
        }
      }
    }

    // Check numeric index match (e.g. 0, 1) across flat lessons
    const numIdx = parseInt(targetStr, 10);
    if (!isNaN(numIdx) && String(numIdx) === targetStr) {
      let count = 0;
      for (const mod of course.modules) {
        for (const les of (mod.lessons || [])) {
          if (count === numIdx) {
            const items = les.items || les.contentItems || [];
            items.forEach(it => {
              if (isItemQuiz(it)) {
                quizzes.push({
                  assessmentId: it._id,
                  title: it.title || les.title || 'Quiz',
                  moduleId: mod._id || null,
                  lessonId: les._id || null,
                  isDirectItem: false
                });
              }
            });
            if (isLessonQuiz(les) && quizzes.length === 0) {
              quizzes.push({
                assessmentId: les._id,
                title: les.title || 'Quiz',
                moduleId: mod._id || null,
                lessonId: les._id || null,
                isDirectItem: false
              });
            }
            return { isQuiz: quizzes.length > 0, isLessonLevel: true, quizzes };
          }
          count++;
        }
      }
    }
  }

  // 4. Check top-level course.lessons if present
  if (Array.isArray(course.lessons)) {
    for (const les of course.lessons) {
      const lesIdStr = String(les._id || '');
      const items = les.items || les.contentItems || [];

      if (targetStr && lesIdStr === targetStr) {
        items.forEach(it => {
          if (isItemQuiz(it)) {
            quizzes.push({
              assessmentId: it._id,
              title: it.title || les.title || 'Quiz',
              moduleId: null,
              lessonId: les._id || null,
              isDirectItem: false
            });
          }
        });
        if (isLessonQuiz(les) && quizzes.length === 0) {
          quizzes.push({
            assessmentId: les._id,
            title: les.title || 'Quiz',
            moduleId: null,
            lessonId: les._id || null,
            isDirectItem: false
          });
        }
        return { isQuiz: quizzes.length > 0, isLessonLevel: true, quizzes };
      }
    }
  }

  return { isQuiz: false, quizzes: [] };
};
exports.getQuizDetailsForLesson = getQuizDetailsForLesson;

exports.getCourseProgress = async (req, res) => {
  try {
    const courseId = req.params.courseId || req.params.id;
    const [enrolment, course] = await Promise.all([
      Enrolment.findOne({ learnerId: req.user.id, courseId }).lean(),
      Course.findById(courseId)
        .select('status state certificate certificateSettings modules._id modules.state modules.status modules.lessons._id modules.lessons.state modules.lessons.status modules.lessons.items._id modules.lessons.items.type modules.lessons.items.state modules.lessons.items.status modules.lessons.contentItems._id modules.lessons.contentItems.type modules.lessons.contentItems.state modules.lessons.contentItems.status')
        .lean()
    ]);
    if (!enrolment) {
      return res.status(404).json({ success: false, message: 'Enrolment record not found.' });
    }
    const { progressPercentage, status, isCompleted, completedContentsCount, totalContentsCount, modulesProgress } = calculateEnrolmentProgress(course, enrolment);

    // Auto heal enrolment in database if out of sync
    const shouldHealCompletedAt = (status !== 'completed' && enrolment.completedAt);
    if (enrolment.progressPercentage !== progressPercentage || enrolment.status !== status || shouldHealCompletedAt) {
      enrolment.progressPercentage = progressPercentage;
      enrolment.status = status;
      if (status !== 'completed') enrolment.completedAt = null;
      await Enrolment.updateOne(
        { _id: enrolment._id },
        { $set: { progressPercentage, status, completedAt: enrolment.completedAt } }
      );
    }

    const certEnabled = isCourseCertificateEnabled(course);

    return res.status(200).json({
      success: true,
      enrolment,
      totalModules: totalContentsCount,
      completedModules: completedContentsCount,
      totalContentsCount,
      completedContentsCount,
      progressPercentage,
      status,
      isCompleted,
      completedAt: enrolment.completedAt,
      modulesProgress,
      certificate: certEnabled,
      certificateEnabled: certEnabled,
      certificateSettings: { enabled: certEnabled }
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Server error fetching progress.' });
  }
};

async function buildEnrolledCourseLearningPayload(courseId, learnerId, { includeMarkdown = false } = {}) {
  const courseSelect = includeMarkdown
    ? '-courseAssessments.questions'
    : '-modules.lessons.items.markdownContent -modules.lessons.items.content -modules.lessons.items.bodyMarkdown -modules.lessons.items.quiz.questions -notes.markdownContent -notes.content -notes.bodyMarkdown -courseAssessments.questions';

  const [enrolment, course, enrolCount] = await Promise.all([
    Enrolment.findOne({ learnerId, courseId }).lean(),
    Course.findById(courseId)
      .select(courseSelect)
      .lean(),
    Enrolment.countDocuments({ courseId })
  ]);

  if (!enrolment) {
    const err = new Error('You must enrol in this course to access module breakdown and lessons.');
    err.status = 403;
    err.code = 'NOT_ENROLLED';
    throw err;
  }

  if (!course) {
    const err = new Error('Course not found.');
    err.status = 404;
    throw err;
  }

  const { progressPercentage, status, isCompleted, completedContentsCount, totalContentsCount, modulesProgress } = calculateEnrolmentProgress(course, enrolment);

  const shouldHealCompletedAt = (status !== 'completed' && enrolment.completedAt);
  if (enrolment.progressPercentage !== progressPercentage || enrolment.status !== status || shouldHealCompletedAt) {
    enrolment.progressPercentage = progressPercentage;
    enrolment.status = status;
    if (status !== 'completed') enrolment.completedAt = null;
    Enrolment.updateOne(
      { _id: enrolment._id },
      { $set: { progressPercentage, status, completedAt: enrolment.completedAt } }
    ).catch((err) => console.error('Enrolment sync warning:', err));
  }

  const courseObj = await resolveInstructorAvatarForCourse(
    sanitizeCourseForLearner(course, {
      includeMarkdown,
      includeQuizQuestions: includeMarkdown
    })
  );
  courseObj.learnersCount = enrolCount;
  await attachResolvedInstructorToCourses([courseObj]);
  // Strip peer/internal IDs and instructor email from learner learning payload
  delete courseObj.thumbnail_public_id;
  delete courseObj.instructorId;
  if (courseObj.instructor && typeof courseObj.instructor === 'object') {
    delete courseObj.instructor._id;
    delete courseObj.instructor.email;
  }

  const enrolmentObj = enrolment?.toObject ? enrolment.toObject() : { ...enrolment };
  delete enrolmentObj.learnerId;
  delete enrolmentObj.__v;

  const certEnabled = isCourseCertificateEnabled(course);

  return {
    course: courseObj,
    enrolment: enrolmentObj,
    totalModules: totalContentsCount,
    completedModules: completedContentsCount,
    totalContentsCount,
    completedContentsCount,
    progressPercentage,
    status,
    isCompleted,
    completedAt: enrolment.completedAt,
    modulesProgress,
    certificate: certEnabled,
    certificateEnabled: certEnabled,
    certificateSettings: { enabled: certEnabled }
  };
}
exports.buildEnrolledCourseLearningPayload = buildEnrolledCourseLearningPayload;

// ─── Get Protected Course Learning Payload (Strictly Enrolled Learners Only) ───
exports.getEnrolledCourseLearning = async (req, res) => {
  try {
    const courseId = req.params.courseId || req.params.id;
    if (!mongoose.Types.ObjectId.isValid(courseId)) {
      return res.status(400).json({ success: false, message: 'Invalid course ID format.' });
    }

    const includeMarkdown = req.query.full === '1' || req.query.includeMarkdown === 'true';
    const payload = await buildEnrolledCourseLearningPayload(courseId, req.user.id, { includeMarkdown });

    return res.status(200).json({
      success: true,
      ...payload
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({
        success: false,
        code: error.code,
        message: error.message
      });
    }
    console.error('Get Enrolled Course Learning Error:', error);
    return res.status(500).json({ success: false, message: 'Server error fetching enrolled course content.' });
  }
};

// ─── Lazy Lesson Content Endpoint (Fetches Markdown bodies & notes ONLY for the viewed lesson) ───
exports.getLessonContent = async (req, res) => {
  try {
    const { courseId, lessonId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(courseId)) {
      return res.status(400).json({ success: false, message: 'Invalid course ID format.' });
    }

    const [enrolment, course] = await Promise.all([
      Enrolment.findOne({ learnerId: req.user.id, courseId }).select('_id').lean(),
      Course.findById(courseId)
        .select('status state modules._id modules.state modules.status modules.lessons notes')
        .lean()
    ]);

    if (!enrolment) {
      return res.status(403).json({ success: false, code: 'NOT_ENROLLED', message: 'Enrollment required.' });
    }
    if (!course) {
      return res.status(404).json({ success: false, message: 'Course not found.' });
    }

    const isCoursePublished = ['published', 'completed'].includes(course.status) || ['published', 'completed'].includes(course.state);
    const rawCourseNotes = Array.isArray(course.notes) ? course.notes : [];
    const publishedCourseNotes = rawCourseNotes.filter((n) => isCoursePublished || n.state === 'published' || n.status === 'published');

    let targetLesson = null;
    for (const mod of (course.modules || [])) {
      if (!isCoursePublished && mod.state !== 'published' && mod.status !== 'published') continue;
      for (const les of (mod.lessons || [])) {
        if (String(les._id) === String(lessonId)) {
          const lesObj = { ...les };
          const rawItems = Array.isArray(lesObj.items) ? lesObj.items : (Array.isArray(lesObj.contentItems) ? lesObj.contentItems : []);
          lesObj.items = rawItems
            .filter((i) => isCoursePublished || i.state === 'published' || i.status === 'published')
            .map((item) => {
              const normalized = normalizeVideoContentItem(item, { courseId: course._id, lessonId: lesObj._id });
              if (normalized.quiz && typeof normalized.quiz === 'object') {
                const qCount = Array.isArray(normalized.quiz.questions) ? normalized.quiz.questions.length : (normalized.quiz.questionCount || 0);
                normalized.quiz = { ...normalized.quiz, questionCount: qCount };
                delete normalized.quiz.questions;
              }
              return normalized;
            });
          lesObj.contentItems = lesObj.items;

          const lesDirectNotes = (lesObj.notes || []).filter((n) => isCoursePublished || n.state === 'published' || n.status === 'published');
          const lesAttachedNotes = publishedCourseNotes.filter(
            (n) => (n.scope === 'lesson' || n.attachableType === 'lesson') && String(n.lessonId || n.attachableId) === String(lesObj._id)
          );
          const lesNotesMap = new Map();
          [...lesDirectNotes, ...lesAttachedNotes].forEach((n) => lesNotesMap.set(String(n._id || n.title), n));
          lesObj.notes = Array.from(lesNotesMap.values());
          targetLesson = lesObj;
          break;
        }
      }
      if (targetLesson) break;
    }

    if (!targetLesson) {
      return res.status(404).json({ success: false, message: 'Lesson not found.' });
    }

    return res.status(200).json({
      success: true,
      lessonId: targetLesson._id,
      lesson: targetLesson
    });
  } catch (error) {
    console.error('getLessonContent error:', redactVideoSecrets(error.message));
    return res.status(500).json({ success: false, message: 'Server error loading lesson content.' });
  }
};

// ─── Helper: Verify video access for learner (enrolled), instructor (owner), or admin ───
const verifyVideoAccessForUser = async (courseId, user) => {
  if (!user || !mongoose.Types.ObjectId.isValid(courseId)) {
    return { allowed: false, status: 400, message: 'Invalid course ID format.' };
  }

  const course = await Course.findById(courseId)
    .select('instructorId status state modules._id modules.state modules.status modules.lessons._id modules.lessons.state modules.lessons.status modules.lessons.items')
    .lean();

  if (!course) {
    return { allowed: false, status: 404, message: 'Course not found.' };
  }

  if (user.role === 'admin') {
    return { allowed: true, course, role: 'admin' };
  }

  if (user.role === 'instructor') {
    if (String(course.instructorId) === String(user.id)) {
      return { allowed: true, course, role: 'instructor' };
    }
    return { allowed: false, status: 403, message: 'Forbidden. You do not own this course.' };
  }

  if (user.role === 'learner') {
    const enrolment = await Enrolment.findOne({ learnerId: user.id, courseId }).select('_id').lean();
    if (!enrolment) {
      return { allowed: false, status: 403, code: 'NOT_ENROLLED', message: 'Enrollment required.' };
    }
    return { allowed: true, course, role: 'learner' };
  }

  return { allowed: false, status: 403, message: 'Access denied.' };
};

// (Signed playback-token endpoint reverted in favor of server-side opaque reverse proxy under /video/*)

// ─── GET /api/courses/:courseId/videos/:itemId/stream ───
// Authenticated local fallback video streaming endpoint with HTTP Range (206) support.
exports.streamProtectedLocalVideo = async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');

  try {
    const { courseId, itemId } = req.params;
    const access = await verifyVideoAccessForUser(courseId, req.user);
    if (!access.allowed) {
      return res.status(access.status).json({
        success: false,
        ...(access.code ? { code: access.code } : {}),
        message: access.message
      });
    }

    const { course, role } = access;
    let targetItem = null;
    for (const mod of (course.modules || [])) {
      for (const les of (mod.lessons || [])) {
        const found = (les.items || []).find((i) => String(i._id) === String(itemId));
        if (found) {
          targetItem = found;
          break;
        }
      }
      if (targetItem) break;
    }

    if (!targetItem || String(targetItem.type || '').toLowerCase() !== 'video') {
      return res.status(404).json({ success: false, message: 'Video not found.' });
    }

    const isCoursePublished = ['published', 'completed'].includes(course.status) || ['published', 'completed'].includes(course.state);
    if (role === 'learner' && !isCoursePublished && targetItem.state !== 'published' && targetItem.status !== 'published') {
      return res.status(403).json({ success: false, message: 'This video is not published.' });
    }

    const v = targetItem.video || {};
    const rawCandidate = (v.fileName || targetItem.fileName || v.videoUrl || v.url || v.fileUrl || targetItem.fileUrl || '').trim();
    const safeName = path.basename(rawCandidate.split(/[?#]/)[0]);
    if (!safeName || safeName === '.' || safeName === '..') {
      return res.status(404).json({ success: false, message: 'Local video file not found.' });
    }

    const videosDir = path.resolve(__dirname, '..', 'uploads', 'videos');
    const resolvedPath = path.resolve(videosDir, safeName);
    if (!resolvedPath.startsWith(videosDir + path.sep) || !fs.existsSync(resolvedPath)) {
      return res.status(404).json({ success: false, message: 'Local video file not found.' });
    }

    const stat = fs.statSync(resolvedPath);
    const fileSize = stat.size;
    const ext = path.extname(resolvedPath).toLowerCase();
    const mimeMap = {
      '.mp4': 'video/mp4',
      '.mov': 'video/quicktime',
      '.webm': 'video/webm',
      '.mkv': 'video/x-matroska',
      '.avi': 'video/x-msvideo'
    };
    const contentType = mimeMap[ext] || 'video/mp4';
    const range = req.headers.range;

    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
      if (!match) {
        res.setHeader('Content-Range', `bytes */${fileSize}`);
        return res.status(416).end();
      }
      const start = match[1] ? parseInt(match[1], 10) : 0;
      const end = match[2] ? parseInt(match[2], 10) : fileSize - 1;
      if (isNaN(start) || isNaN(end) || start >= fileSize || end >= fileSize || start > end) {
        res.setHeader('Content-Range', `bytes */${fileSize}`);
        return res.status(416).end();
      }
      const chunkSize = (end - start) + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': contentType
      });
      fs.createReadStream(resolvedPath, { start, end }).pipe(res);
    } else {
      res.writeHead(200, {
        'Accept-Ranges': 'bytes',
        'Content-Length': fileSize,
        'Content-Type': contentType
      });
      fs.createReadStream(resolvedPath).pipe(res);
    }
  } catch (error) {
    console.error('streamProtectedLocalVideo error:', redactVideoSecrets(error.message));
    return res.status(500).json({ success: false, message: 'Error streaming video.' });
  }
};

// ─── Aggregated Course Learning Page Overview Bundle (Combines 6 API calls into 1 parallel call) ───
exports.getCourseOverviewBundle = async (req, res) => {
  try {
    const courseId = req.params.courseId || req.params.id;
    if (!mongoose.Types.ObjectId.isValid(courseId)) {
      return res.status(400).json({ success: false, message: 'Invalid course ID format.' });
    }

    const learnerId = req.user.id;
    const Notification = require('../model/Notification');
    const Certificate = require('../model/Certificate');

    const [learningPayload, rawQuestions, reviews, announcements, userCertificate, unreadNotifs] = await Promise.all([
      buildEnrolledCourseLearningPayload(courseId, learnerId, { includeMarkdown: false }),
      CourseQuestion.find({ courseId })
        .sort({ createdAt: -1 })
        .select('userId userName userAvatar question status instructorId instructorName instructorAvatar instructorDesignation instructorReply replyTimestamp createdAt')
        .lean(),
      fetchAndFormatCourseReviews(courseId, { CourseReview, Learner }),
      Announcement.find({
        courseId,
        status: 'published',
        targetAudience: { $in: ['enrolled_learners', 'all', null] }
      })
        .select('_id title message content priority pinned targetAudience publishedAt createdAt updatedAt instructorName')
        .sort({ pinned: -1, publishedAt: -1, createdAt: -1 })
        .limit(50)
        .lean(),
      Certificate.findOne({ learnerId, courseId })
        .select('certificateId courseId courseNameSnapshot studentNameSnapshot instructorNameSnapshot completionDate issuedAt certificateImageUrl certificatePdfUrl verificationStatus verificationUrl')
        .lean(),
      Notification.aggregate([
        {
          $match: {
            recipientId: mongoose.Types.ObjectId.isValid(learnerId) ? new mongoose.Types.ObjectId(learnerId) : learnerId,
            courseId: new mongoose.Types.ObjectId(courseId),
            isRead: false
          }
        },
        { $group: { _id: '$section', count: { $sum: 1 } } }
      ])
    ]);

    const questions = await sanitizeCourseQuestionsForDisplay(rawQuestions, Learner);
    const unreadCounts = { curriculum: 0, reviews: 0, qa: 0, assessments: 0, notices: 0 };
    for (const row of unreadNotifs) {
      if (row._id && unreadCounts[row._id] !== undefined) {
        unreadCounts[row._id] = row.count;
      }
    }

    // Record course access in background without blocking the overview response
    runInBackground('recordCourseAccess-bundle', async () => {
      await Promise.all([
        Enrolment.updateOne({ _id: learningPayload.enrolment._id }, { $set: { lastAccessedAt: new Date() } }),
        Learner.updateOne({ _id: learnerId }, { $set: { recentCourseId: courseId } })
      ]);
    });

    return res.status(200).json({
      success: true,
      ...learningPayload,
      questions,
      reviews,
      announcements,
      certificateRecord: userCertificate || null,
      unreadCounts
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ success: false, code: error.code, message: error.message });
    }
    console.error('getCourseOverviewBundle error:', error);
    return res.status(500).json({ success: false, message: 'Server error loading course overview.' });
  }
};

async function buildLearnerEnrolmentsPayload(learnerId, { page, limit } = {}) {
  // Never fetch full Markdown bodies, course notes, quiz answer keys, or videoWatchData arrays in enrolment listings
  const enrolments = await Enrolment.find({ learnerId })
    .select('-videoWatchData -videoProgress -lastAccessedByModule')
    .populate(
      'courseId',
      'title category skillLevel language thumbnail price status state certificate certificateSettings modules._id modules.title modules.order modules.state modules.status modules.lessons._id modules.lessons.title modules.lessons.state modules.lessons.status modules.lessons.items._id modules.lessons.items.title modules.lessons.items.type modules.lessons.items.state modules.lessons.items.status modules.lessons.contentItems._id modules.lessons.contentItems.title modules.lessons.contentItems.type modules.lessons.contentItems.state modules.lessons.contentItems.status'
    )
    .sort({ lastAccessedAt: -1, enrolledAt: -1 })
    .lean();

  const total = enrolments.length;
  const hasPagination = page !== undefined || limit !== undefined;
  const safePage = Math.max(1, parseInt(page, 10) || 1);
  const safeLimit = hasPagination ? Math.min(Math.max(1, parseInt(limit, 10) || 20), 100) : (total || 100);
  const sliced = hasPagination
    ? enrolments.slice((safePage - 1) * safeLimit, safePage * safeLimit)
    : enrolments;

  const sanitisedEnrolments = sliced.map(enrolment => {
    const eObj = enrolment;
    delete eObj.learnerId;
    delete eObj.__v;
    if (eObj.courseId) {
      const { progressPercentage, status, isCompleted, completedContentsCount, totalContentsCount, modulesProgress } = calculateEnrolmentProgress(eObj.courseId, eObj);
      eObj.courseId = sanitizeCourseForLearner(eObj.courseId, {
        includeMarkdown: false,
        includeQuizQuestions: false
      });
      if (eObj.courseId && typeof eObj.courseId === 'object') {
        delete eObj.courseId.instructorId;
        delete eObj.courseId.thumbnail_public_id;
      }
      eObj.certificateEnabled = isCourseCertificateEnabled(eObj.courseId);
      eObj.progressPercentage = progressPercentage;
      eObj.status = status;
      eObj.isCompleted = isCompleted;
      eObj.completedContentsCount = completedContentsCount;
      eObj.totalContentsCount = totalContentsCount;
      eObj.modulesProgress = modulesProgress;

      const shouldClearCompletedAt = (status !== 'completed' && eObj.completedAt);
      if (shouldClearCompletedAt) {
        eObj.completedAt = null;
      }

      if (enrolment.status !== status || enrolment.progressPercentage !== progressPercentage || shouldClearCompletedAt) {
        const updateFields = { status, progressPercentage };
        if (status !== 'completed') updateFields.completedAt = null;
        Enrolment.updateOne(
          { _id: enrolment._id },
          { $set: updateFields }
        ).catch(err => console.error('Enrolment sync error:', err));
      }
    }
    return eObj;
  });

  return {
    enrolments: sanitisedEnrolments,
    pagination: {
      currentPage: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / (safeLimit || 1)))
    }
  };
}
exports.buildLearnerEnrolmentsPayload = buildLearnerEnrolmentsPayload;

exports.getLearnerEnrolments = async (req, res) => {
  try {
    const payload = await buildLearnerEnrolmentsPayload(req.user.id, {
      page: req.query.page,
      limit: req.query.limit
    });
    return res.status(200).json({ success: true, ...payload });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

/**
 * Evaluates whether a learner has satisfied every lesson, content item,
 * >=80% video watch threshold, and submitted quiz requirement inside a module.
 */
const evaluateModuleCompletionEligibility = async (course, enrolment, moduleIdentifier, learnerId) => {
  if (!course || !enrolment || moduleIdentifier === undefined || moduleIdentifier === null) {
    return {
      found: false,
      eligible: false,
      alreadyCompleted: false,
      reason: 'Course, enrolment, and module identifier are required.'
    };
  }

  const sanitized = sanitizeCourseForLearner(course);
  const pubModules = sanitized?.modules || [];
  const targetStr = String(moduleIdentifier).trim();

  let modIndex = pubModules.findIndex((m) => m._id && String(m._id) === targetStr);
  if (modIndex === -1) {
    const parsedIdx = parseInt(targetStr, 10);
    if (!isNaN(parsedIdx) && String(parsedIdx) === targetStr && parsedIdx >= 0 && parsedIdx < pubModules.length) {
      modIndex = parsedIdx;
    }
  }

  if (modIndex === -1 || !pubModules[modIndex]) {
    return {
      found: false,
      eligible: false,
      alreadyCompleted: false,
      reason: 'Module not found or unavailable in this course.'
    };
  }

  const mod = pubModules[modIndex];
  const modIdStr = String(mod._id);
  const completedModulesList = Array.isArray(enrolment.completedModules)
    ? enrolment.completedModules.map(String)
    : [];
  const alreadyCompleted = completedModulesList.includes(modIdStr);

  const lessons = Array.isArray(mod.lessons) ? mod.lessons : [];
  if (lessons.length === 0) {
    return {
      found: true,
      module: mod,
      moduleIndex: modIndex,
      eligible: false,
      alreadyCompleted,
      totalItems: 0,
      completedItems: 0,
      incompleteLessonsCount: 0,
      incompleteItemsCount: 0,
      missingItems: [],
      reason: 'This module has no published lessons to complete.'
    };
  }

  const completedSet = new Set((enrolment.completedLessons || []).map(String));
  const submittedQuizDocs = await QuizAttempt.find({
    courseId: course._id,
    learnerId,
    status: { $in: ['submitted', 'graded'] }
  }).distinct('quizId');
  const submittedQuizIds = new Set(submittedQuizDocs.map(String));

  const getWatchRecordForKeys = (keys) => {
    if (!enrolment.videoWatchData) return null;
    for (const k of keys) {
      if (!k) continue;
      const rec = typeof enrolment.videoWatchData.get === 'function'
        ? enrolment.videoWatchData.get(String(k))
        : enrolment.videoWatchData[String(k)];
      if (rec) return rec;
    }
    return null;
  };

  let totalItems = 0;
  let completedItems = 0;
  let incompleteLessonsCount = 0;
  let incompleteItemsCount = 0;
  const missingItems = [];

  for (let lIdx = 0; lIdx < lessons.length; lIdx++) {
    const les = lessons[lIdx];
    const lesIdStr = String(les._id);
    const lesItems = Array.isArray(les.items) && les.items.length > 0
      ? les.items
      : (Array.isArray(les.contentItems) && les.contentItems.length > 0 ? les.contentItems : []);

    let lessonAllDone = true;

    if (lesItems.length > 0) {
      for (const item of lesItems) {
        totalItems += 1;
        const itemIdStr = String(item._id);
        const quizDetails = getQuizDetailsForLesson(course, itemIdStr, lesIdStr);
        const isQuiz = quizDetails.isQuiz && quizDetails.quizzes.length > 0;

        let itemSatisfied = isQuiz
          ? completedSet.has(itemIdStr)
          : (completedSet.has(itemIdStr) || completedSet.has(lesIdStr));

        if (isQuiz) {
          const allSubmitted = quizDetails.quizzes.every((q) => submittedQuizIds.has(String(q.assessmentId)));
          if (!allSubmitted) itemSatisfied = false;
        }

        if (itemSatisfied) {
          const videoDetails = getVideoDetailsForLesson(course, itemIdStr, lesIdStr);
          if (videoDetails.isVideo && videoDetails.hasPlayableVideo && videoDetails.duration > 0) {
            const watchRec = getWatchRecordForKeys([
              itemIdStr,
              lesIdStr,
              videoDetails.contentItemId ? String(videoDetails.contentItemId) : null
            ]);
            if (!watchRec || (!watchRec.isEligible && Number(watchRec.watchPercentage || 0) < 80)) {
              itemSatisfied = false;
            }
          }
        }

        if (itemSatisfied) {
          completedItems += 1;
        } else {
          lessonAllDone = false;
          incompleteItemsCount += 1;
          missingItems.push({
            lessonId: lesIdStr,
            lessonTitle: les.title || `Lesson ${lIdx + 1}`,
            itemId: itemIdStr,
            itemTitle: item.title || les.title || 'Content Item',
            type: item.type || 'lesson'
          });
        }
      }
    } else {
      totalItems += 1;
      let lesSatisfied = completedSet.has(lesIdStr);

      const quizDetails = getQuizDetailsForLesson(course, lesIdStr, lesIdStr);
      if (quizDetails.isQuiz && quizDetails.quizzes.length > 0) {
        const allSubmitted = quizDetails.quizzes.every((q) => submittedQuizIds.has(String(q.assessmentId)));
        if (!allSubmitted) lesSatisfied = false;
      }

      if (lesSatisfied) {
        const videoDetails = getVideoDetailsForLesson(course, lesIdStr, lesIdStr);
        if (videoDetails.isVideo && videoDetails.hasPlayableVideo && videoDetails.duration > 0) {
          const watchRec = getWatchRecordForKeys([
            lesIdStr,
            videoDetails.contentItemId ? String(videoDetails.contentItemId) : null
          ]);
          if (!watchRec || (!watchRec.isEligible && Number(watchRec.watchPercentage || 0) < 80)) {
            lesSatisfied = false;
          }
        }
      }

      if (lesSatisfied) {
        completedItems += 1;
      } else {
        lessonAllDone = false;
        incompleteItemsCount += 1;
        missingItems.push({
          lessonId: lesIdStr,
          lessonTitle: les.title || `Lesson ${lIdx + 1}`,
          itemId: lesIdStr,
          itemTitle: les.title || `Lesson ${lIdx + 1}`,
          type: les.type || 'lesson'
        });
      }
    }

    if (!lessonAllDone) {
      incompleteLessonsCount += 1;
    }
  }

  const eligible = totalItems > 0 && incompleteItemsCount === 0 && incompleteLessonsCount === 0;

  return {
    found: true,
    module: mod,
    moduleIndex: modIndex,
    eligible,
    alreadyCompleted,
    totalItems,
    completedItems,
    incompleteLessonsCount,
    incompleteItemsCount,
    missingItems,
    reason: eligible
      ? null
      : `Complete all required lessons and content items in "${mod.title || `Module ${modIndex + 1}`}" before marking it as complete (${completedItems}/${totalItems} completed).`
  };
};
exports.evaluateModuleCompletionEligibility = evaluateModuleCompletionEligibility;

exports.completeModule = async (req, res) => {
  try {
    // Preserve legacy quiz/lesson payload compatibility if lessonId or quizId was explicitly sent
    if (
      (req.params?.lessonId || req.body?.lessonId || req.body?.quizId) &&
      req.body?.targetType !== 'module'
    ) {
      return exports.updateLessonProgress(req, res);
    }

    const courseId = req.params.courseId || req.body?.courseId || req.params.id;
    const moduleIdentifier = req.params.moduleId ?? req.body?.moduleId ?? req.body?.lessonIndex;

    if (!courseId || moduleIdentifier === undefined || moduleIdentifier === null) {
      return res.status(400).json({ success: false, message: 'Course ID and module identifier are required.' });
    }

    if (req.body?.completed === false) {
      return res.status(400).json({
        success: false,
        message: 'Completed modules cannot be marked as incomplete.'
      });
    }

    const [enrolment, course] = await Promise.all([
      Enrolment.findOne({ learnerId: req.user.id, courseId })
        .select('videoWatchData completedLessons')
        .lean(),
      Course.findById(courseId)
        .select('modules._id modules.lessons._id modules.lessons.type modules.lessons.video modules.lessons.videoDetails modules.lessons.duration modules.lessons.items._id modules.lessons.items.type modules.lessons.items.video modules.lessons.items.videoDetails modules.lessons.items.duration modules.lessons.contentItems._id modules.lessons.contentItems.type modules.lessons.contentItems.video modules.lessons.contentItems.videoDetails modules.lessons.contentItems.duration')
        .lean()
    ]);
    if (!enrolment) {
      return res.status(404).json({ success: false, message: 'Enrolment record not found.' });
    }
    if (!course) {
      return res.status(404).json({ success: false, message: 'Course not found.' });
    }

    const eligibility = await evaluateModuleCompletionEligibility(course, enrolment, moduleIdentifier, req.user.id);
    if (!eligibility.found) {
      return res.status(404).json({ success: false, message: eligibility.reason });
    }

    if (eligibility.alreadyCompleted) {
      return res.status(400).json({
        success: false,
        alreadyCompleted: true,
        eligible: true,
        message: 'This module is already completed.'
      });
    }

    if (!eligibility.eligible) {
      return res.status(400).json({
        success: false,
        eligible: false,
        alreadyCompleted: false,
        message: eligibility.reason,
        incompleteLessonsCount: eligibility.incompleteLessonsCount,
        incompleteItemsCount: eligibility.incompleteItemsCount,
        missingItems: eligibility.missingItems
      });
    }

    const modIdStr = String(eligibility.module._id);

    // Atomic conditional update prevents concurrent duplicate module completions
    const updatedEnrolment = await Enrolment.findOneAndUpdate(
      { _id: enrolment._id, completedModules: { $ne: modIdStr } },
      {
        $addToSet: { completedModules: modIdStr },
        $set: {
          lastAccessedAt: Date.now(),
          lastAccessedModuleId: modIdStr
        }
      },
      { returnDocument: 'after' }
    );

    if (!updatedEnrolment) {
      return res.status(400).json({
        success: false,
        alreadyCompleted: true,
        message: 'This module is already completed.'
      });
    }

    const progressResult = calculateEnrolmentProgress(course, updatedEnrolment);
    updatedEnrolment.progressPercentage = progressResult.progressPercentage;
    updatedEnrolment.status = progressResult.status;
    if (progressResult.progressPercentage === 100 && !updatedEnrolment.completedAt) {
      updatedEnrolment.completedAt = Date.now();
    }
    await updatedEnrolment.save();

    let pointsAwarded = 0;
    let awardedBadges = [];
    if (req.user && req.user.role === 'learner') {
      const { checkAndAwardLearningProgressPoints } = require('../services/pointsService');
      const pointRewardResult = await checkAndAwardLearningProgressPoints(course, updatedEnrolment, req.user.id);
      pointsAwarded = pointRewardResult.totalPointsAwarded || 0;
      awardedBadges = pointRewardResult.rewards || [];
    }

    let issuedCertificate = null;
    if (progressResult.progressPercentage === 100 && req.user && req.user.role === 'learner') {
      try {
        const { issueCourseCertificate } = require('../services/certificateService');
        issuedCertificate = await issueCourseCertificate({
          course,
          enrolment: updatedEnrolment,
          learnerId: req.user.id,
          learnerUser: req.user
        });
      } catch (certErr) {
        console.error('Certificate issuance error on module completion:', certErr);
      }
    }

    courseCache.invalidateCourse(courseId);

    return res.status(200).json({
      success: true,
      message: `Module "${eligibility.module.title || `Module ${eligibility.moduleIndex + 1}`}" completed!`,
      enrolment: updatedEnrolment,
      moduleId: modIdStr,
      modulesProgress: progressResult.modulesProgress,
      pointsAwarded,
      awardedBadges,
      issuedCertificate: issuedCertificate ? {
        certificateId: issuedCertificate.certificateId,
        certificateImageUrl: issuedCertificate.certificateImageUrl,
        verificationUrl: issuedCertificate.verificationUrl
      } : null,
      isCompleted: true,
      isCourseCompleted: progressResult.progressPercentage === 100
    });
  } catch (error) {
    console.error('Complete Module Error:', error);
    return res.status(500).json({ success: false, message: 'Server error completing module.' });
  }
};

exports.updateLessonProgress = async (req, res) => {
  try {
    const courseId = req.params.courseId || req.body.courseId || req.params.id;
    const rawTarget = req.params.lessonId !== undefined
      ? req.params.lessonId
      : (req.params.targetIdentifier !== undefined
        ? req.params.targetIdentifier
        : (req.body.lessonIndex !== undefined
          ? req.body.lessonIndex
          : (req.body.lessonId || req.body.targetIdentifier || req.params.moduleId || req.body.moduleId)));

    if (!courseId || rawTarget === undefined || rawTarget === null) {
      return res.status(400).json({ success: false, message: 'Course ID and lesson/module identifier are required.' });
    }

    const [enrolment, course] = await Promise.all([
      Enrolment.findOne({ learnerId: req.user.id, courseId })
        .select('videoWatchData completedLessons')
        .lean(),
      Course.findById(courseId)
        .select('modules._id modules.lessons._id modules.lessons.type modules.lessons.video modules.lessons.videoDetails modules.lessons.duration modules.lessons.items._id modules.lessons.items.type modules.lessons.items.video modules.lessons.items.videoDetails modules.lessons.items.duration modules.lessons.contentItems._id modules.lessons.contentItems.type modules.lessons.contentItems.video modules.lessons.contentItems.videoDetails modules.lessons.contentItems.duration')
        .lean()
    ]);
    if (!enrolment) {
      return res.status(404).json({ success: false, message: 'Enrolment record not found.' });
    }
    if (!course) {
      return res.status(404).json({ success: false, message: 'Course not found.' });
    }

    // Reject / route any direct module completion request (module _id without lessonId/quizId, or explicit targetType === 'module')
    const rawTargetStr = String(rawTarget).trim();
    const isExplicitModuleTarget =
      req.body?.targetType === 'module' ||
      (!req.params.lessonId && !req.body?.lessonId && !req.body?.quizId &&
        (course.modules || []).some(m => m._id && String(m._id) === rawTargetStr));

    if (isExplicitModuleTarget) {
      req.params = { ...(req.params || {}), courseId, moduleId: rawTargetStr };
      return exports.completeModule(req, res);
    }

    // Determine published items and lessons across modules
    const isCoursePublished = (course.status === 'published' || course.state === 'published');
    const pubModules = (course.modules || []).filter(m => isCoursePublished || m.state === 'published' || m.status === 'published');
    const pubItemIds = new Set();
    const lessonToItemsMap = new Map();
    const itemToLessonMap = new Map();
    const allLessonIds = new Set();
    const allCourseItemIds = new Set();
    let publishedLessonsCount = 0;

    pubModules.forEach((m) => {
      const modLessons = (m.lessons || []).filter(l => isCoursePublished || l.state === 'published' || l.status === 'published');
      modLessons.forEach((l) => {
        publishedLessonsCount++;
        const lIdStr = String(l._id);
        allLessonIds.add(lIdStr);
        const lItems = (l.items || l.contentItems || []).filter(i => isCoursePublished || i.state === 'published' || i.status === 'published');
        const itemIds = lItems.map(i => String(i._id));
        lessonToItemsMap.set(lIdStr, itemIds);
        itemIds.forEach(id => {
          pubItemIds.add(id);
          itemToLessonMap.set(id, lIdStr);
        });
      });
    });

    // Also collect all valid IDs across all modules and lessons in the course so valid items are never purged
    (course.modules || []).forEach((m) => {
      if (m._id) allCourseItemIds.add(String(m._id));
      (m.lessons || []).forEach(l => {
        if (l._id) {
          allCourseItemIds.add(String(l._id));
          allLessonIds.add(String(l._id));
        }
        const lItems = l.items || l.contentItems || [];
        const itemIds = lItems.map(i => String(i._id));
        if (l._id && !lessonToItemsMap.has(String(l._id))) {
          lessonToItemsMap.set(String(l._id), itemIds);
        }
        itemIds.forEach(id => {
          allCourseItemIds.add(id);
          pubItemIds.add(id);
          if (l._id && !itemToLessonMap.has(id)) {
            itemToLessonMap.set(id, String(l._id));
          }
        });
      });
    });

    (course.lessons || []).forEach(l => {
      if (l._id) {
        allCourseItemIds.add(String(l._id));
        allLessonIds.add(String(l._id));
      }
      (l.items || l.contentItems || []).forEach(it => {
        if (it._id) {
          allCourseItemIds.add(String(it._id));
          pubItemIds.add(String(it._id));
        }
      });
    });

    const totalLessons = Math.max(
      pubItemIds.size > 0
        ? pubItemIds.size
        : (publishedLessonsCount > 0 ? publishedLessonsCount : (course.modules?.length || course.lessons?.length || 1)),
      1
    );

    const idx = typeof rawTarget === 'number' ? rawTarget : parseInt(rawTarget, 10);
    const isNum = !isNaN(idx) && String(idx) === String(rawTarget).trim();
    const lessonKey = isNum ? idx : String(rawTarget);

    // Verify identifier belongs to course
    let moduleBelongs = false;
    if (isNum && idx >= 0) {
      if (idx < (course.modules?.length || 1) || idx < (course.lessons?.length || 1)) {
        moduleBelongs = true;
      }
    } else {
      const targetStr = String(lessonKey);
      if (pubItemIds.has(targetStr) || allLessonIds.has(targetStr) || lessonToItemsMap.has(targetStr)) {
        moduleBelongs = true;
      } else {
        const inModules = (course.modules || []).some(m =>
          m._id?.toString() === targetStr ||
          (m.lessons || []).some(l => l._id?.toString() === targetStr) ||
          (m.lessons || []).some(l => (l.items || l.contentItems || []).some(i => i._id?.toString() === targetStr))
        );
        const inLessons = (course.lessons || []).some(l => l._id?.toString() === targetStr);
        if (inModules || inLessons) {
          moduleBelongs = true;
        }
      }
    }

    if (!moduleBelongs && totalLessons > 1) {
      return res.status(400).json({ success: false, message: 'Module/Item does not belong to this course.' });
    }

    // Check if already completed
    let currentCompleted = Array.isArray(enrolment.completedLessons) ? [...enrolment.completedLessons] : [];
    const isAlreadyCompleted = currentCompleted.some(i => String(i) === String(lessonKey));
    const isCompleteEndpoint = req.originalUrl?.includes('/complete');

    // Desired state: explicit boolean if provided, else if /complete endpoint keep completed, else toggle
    let wantsCompleted;
    if (typeof req.body?.completed === 'boolean') {
      wantsCompleted = req.body.completed;
    } else if (isCompleteEndpoint) {
      wantsCompleted = true;
    } else {
      wantsCompleted = !isAlreadyCompleted;
    }

    let newlyCompleted = false;

    if (wantsCompleted) {
      // 1. Quiz Attempt Requirement Validation:
      // Quizzes CANNOT be marked complete manually. Must have a valid submitted attempt by this authenticated learner in MongoDB.
      const quizDetails = getQuizDetailsForLesson(course, lessonKey, req.body?.lessonId || req.params?.lessonId);
      if (quizDetails.isQuiz && quizDetails.quizzes.length > 0) {
        for (const q of quizDetails.quizzes) {
          const submittedAttempt = await QuizAttempt.findOne({
            courseId: course._id,
            learnerId: req.user.id,
            quizId: q.assessmentId,
            status: { $in: ['submitted', 'graded'] }
          });

          if (!submittedAttempt) {
            return res.status(400).json({
              success: false,
              message: `Quizzes cannot be marked as complete manually. You must attempt and submit the quiz "${q.title}" to complete it.`,
              requiresQuizSubmission: true,
              quizId: q.assessmentId,
              quizTitle: q.title
            });
          }
        }
      }

      // 2. 80% Video Watch Requirement Validation:
      // If this is a playable video lesson and not already completed, verify learner watched >= 80%
      if (!isAlreadyCompleted) {
        const videoDetails = getVideoDetailsForLesson(course, lessonKey, req.body?.lessonId || req.params?.lessonId);
        if (videoDetails.isVideo && videoDetails.hasPlayableVideo && videoDetails.duration > 0) {
          let watchRecord = null;
          if (enrolment.videoWatchData) {
            const keysToCheck = [
              String(lessonKey),
              videoDetails.lessonId ? String(videoDetails.lessonId) : null,
              videoDetails.contentItemId ? String(videoDetails.contentItemId) : null,
              req.body?.lessonId ? String(req.body.lessonId) : null
            ].filter(Boolean);

            for (const k of keysToCheck) {
              const rec = typeof enrolment.videoWatchData.get === 'function'
                ? enrolment.videoWatchData.get(k)
                : enrolment.videoWatchData[k];
              if (rec && (rec.watchPercentage !== undefined || rec.uniqueWatchedDuration !== undefined)) {
                watchRecord = rec;
                break;
              }
            }
          }

          const currentPct = watchRecord?.watchPercentage || 0;
          if (currentPct < 80) {
            return res.status(400).json({
              success: false,
              message: 'You need to watch full video to mark the lesson as complete.',
              watchPercentage: currentPct,
              uniqueWatchedDuration: watchRecord?.uniqueWatchedDuration || 0,
              totalDuration: watchRecord?.totalDuration || videoDetails.duration || 0,
              requiredPercentage: 80
            });
          }
        }
      }

      // MARKING COMPLETE
      if (!currentCompleted.some(i => String(i) === String(lessonKey))) {
        currentCompleted.push(lessonKey);
        newlyCompleted = true;
      }

      // If lessonKey is a lesson, also mark all its published items
      if (lessonToItemsMap.has(String(lessonKey))) {
        const relatedItems = lessonToItemsMap.get(String(lessonKey)) || [];
        relatedItems.forEach(itemId => {
          if (!currentCompleted.some(i => String(i) === String(itemId))) {
            currentCompleted.push(itemId);
          }
        });
      }

      // If lessonKey is an item, check if all sibling items are done, and if so mark parent lesson
      if (itemToLessonMap.has(String(lessonKey))) {
        const parentLId = itemToLessonMap.get(String(lessonKey));
        const siblings = lessonToItemsMap.get(parentLId) || [];
        const allSiblingsDone = siblings.every(sId =>
          sId === String(lessonKey) || currentCompleted.some(c => String(c) === String(sId))
        );
        if (allSiblingsDone && !currentCompleted.some(c => String(c) === String(parentLId))) {
          currentCompleted.push(parentLId);
        }
      }

      // If req.body.lessonId was provided, only add it if all items in that lesson are completed
      if (req.body?.lessonId) {
        const parentLId = String(req.body.lessonId);
        const siblings = lessonToItemsMap.get(parentLId) || [];
        const allSiblingsDone = siblings.length === 0 || siblings.every(sId =>
          sId === String(lessonKey) || currentCompleted.some(c => String(c) === String(sId))
        );
        if (allSiblingsDone && !currentCompleted.some(c => String(c) === parentLId)) {
          currentCompleted.push(parentLId);
        }
      }

      enrolment.completedLessons = currentCompleted;
    } else {
      // UNMARKING / INCOMPLETE
      // A successfully submitted quiz permanently satisfies completion and cannot be unmarked as incomplete
      const quizDetails = getQuizDetailsForLesson(course, lessonKey, req.body?.lessonId || req.params?.lessonId);
      if (quizDetails.isQuiz && quizDetails.quizzes.length > 0) {
        for (const q of quizDetails.quizzes) {
          const submittedAttempt = await QuizAttempt.findOne({
            courseId: course._id,
            learnerId: req.user.id,
            quizId: q.assessmentId,
            status: { $in: ['submitted', 'graded'] }
          });
          if (submittedAttempt) {
            return res.status(400).json({
              success: false,
              message: 'Completed quizzes cannot be unmarked as incomplete.',
              quizId: q.assessmentId,
              quizTitle: q.title
            });
          }
        }
      }

      let filtered = currentCompleted.filter(i => String(i) !== String(lessonKey));

      // If lessonKey is a lesson, remove non-quiz items
      if (lessonToItemsMap.has(String(lessonKey))) {
        const relatedItems = lessonToItemsMap.get(String(lessonKey)) || [];
        filtered = filtered.filter(i => !relatedItems.includes(String(i)));
      }

      // If lessonKey is an item, remove parent lesson too
      if (itemToLessonMap.has(String(lessonKey))) {
        const parentLId = itemToLessonMap.get(String(lessonKey));
        filtered = filtered.filter(i => String(i) !== String(parentLId));
      }

      // Also if req.body.lessonId was provided, remove it
      if (req.body?.lessonId) {
        filtered = filtered.filter(i => String(i) !== String(req.body.lessonId));
      }

      enrolment.completedLessons = filtered;
      newlyCompleted = false;
    }

    // Sanitize and deduplicate completedLessons - preserve all valid course items and lessons
    const uniqueValid = new Set();
    (enrolment.completedLessons || []).forEach(i => {
      const strVal = String(i);
      if (pubItemIds.has(strVal) || allLessonIds.has(strVal) || allCourseItemIds.has(strVal) || lessonToItemsMap.has(strVal)) {
        uniqueValid.add(strVal);
      } else {
        const n = Number(i);
        if (!isNaN(n) && n >= 0 && n < (course.modules?.length || totalLessons)) {
          uniqueValid.add(n);
        }
      }
    });
    enrolment.completedLessons = Array.from(uniqueValid);

    // Recalculate course progress using single-source-of-truth calculation
    const progressResult = calculateEnrolmentProgress(course, enrolment);
    const newPercentage = progressResult.progressPercentage;
    const newStatus = progressResult.status;

    // Sync completedModules if any item in a previously completed module was unmarked
    if (Array.isArray(enrolment.completedModules) && enrolment.completedModules.length > 0) {
      const completedModIds = new Set(
        (progressResult.modulesProgress || [])
          .filter(mp => mp.isCompleted)
          .map(mp => String(mp._id))
      );
      enrolment.completedModules = enrolment.completedModules.filter(mId => completedModIds.has(String(mId)));
    }

    enrolment.progressPercentage = newPercentage;
    enrolment.status = newStatus;
    enrolment.lastAccessedAt = Date.now();
    if (req.body?.moduleId) enrolment.lastAccessedModuleId = req.body.moduleId;
    if (lessonKey) enrolment.lastAccessedLessonId = lessonKey;

    if (newPercentage === 100) {
      if (!enrolment.completedAt) enrolment.completedAt = Date.now();
    } else {
      enrolment.completedAt = null;
    }

    await enrolment.save();

    let pointsAwarded = 0;
    let awardedBadges = [];
    if (wantsCompleted && req.user && req.user.role === 'learner') {
      const { checkAndAwardLearningProgressPoints } = require('../services/pointsService');
      const pointRewardResult = await checkAndAwardLearningProgressPoints(course, enrolment, req.user.id);
      pointsAwarded = pointRewardResult.totalPointsAwarded || 0;
      awardedBadges = pointRewardResult.rewards || [];
    }

    let issuedCertificate = null;
    if (wantsCompleted && newPercentage === 100 && req.user && req.user.role === 'learner') {
      try {
        const { issueCourseCertificate } = require('../services/certificateService');
        issuedCertificate = await issueCourseCertificate({
          course,
          enrolment,
          learnerId: req.user.id,
          learnerUser: req.user
        });
      } catch (certErr) {
        console.error('Certificate issuance error on course completion:', certErr);
      }
    }

    courseCache.invalidateCourse(courseId);

    if (wantsCompleted && req.user && req.user.role === 'learner') {
      try {
        const { logLearnerActivity } = require('../services/activityService');
        const isVideo = req.body?.type === 'video' || req.body?.contentType === 'video';
        logLearnerActivity(req.user.id, {
          activityType: isVideo ? 'video_completed' : 'lesson_completed',
          title: isVideo ? 'Video Lecture Completed' : 'Lesson Completed',
          description: `Completed content in ${course.title}`,
          courseId: course._id,
          courseTitle: course.title,
          lessonId: lessonKey,
          referenceId: `${isVideo ? 'video' : 'lesson'}_${enrolment._id}_${lessonKey}`,
          points: pointsAwarded > 0 ? pointsAwarded : 0,
          createdAt: new Date()
        }).catch(() => { });

        if (newPercentage === 100) {
          logLearnerActivity(req.user.id, {
            activityType: 'course_completed',
            title: 'Course Completed',
            description: `Completed 100% of curriculum content in ${course.title}`,
            courseId: course._id,
            courseTitle: course.title,
            referenceId: `course_comp_${enrolment._id}`,
            points: 50,
            createdAt: new Date()
          }).catch(() => { });

          try {
            const { evaluateAndAwardCourseCompletionBadges } = require('../services/badgeService');
            const Learner = require('../model/Learner');
            const learnerDoc = await Learner.findById(req.user.id);
            if (learnerDoc) {
              await evaluateAndAwardCourseCompletionBadges(learnerDoc);
            }
          } catch (bErr) {
            console.warn('Knowledge Seeker auto-evaluation warning:', bErr.message);
          }
        }
      } catch (_) { }


    }

    const pointsMsg = pointsAwarded > 0 ? ' +' + pointsAwarded + ' points awarded 🎉' : '';
    const certMsg = issuedCertificate ? ' 🎓 Course completion certificate issued!' : '';
    return res.status(200).json({
      success: true,
      message: wantsCompleted
        ? 'Lesson completed!' + pointsMsg + certMsg
        : 'Lesson marked as incomplete.',
      enrolment,
      pointsAwarded,
      awardedBadges,
      issuedCertificate: issuedCertificate ? {
        certificateId: issuedCertificate.certificateId,
        certificateImageUrl: issuedCertificate.certificateImageUrl,
        verificationUrl: issuedCertificate.verificationUrl
      } : null,
      isCompleted: wantsCompleted,
      isCourseCompleted: newPercentage === 100
    });
  } catch (error) {
    console.error('Update progress error:', error);
    return res.status(500).json({ success: false, message: 'Server error updating lesson progress.' });
  }
};

exports.updateVideoWatchProgress = async (req, res) => {
  try {
    const courseId = req.params.courseId || req.body.courseId;
    const lessonId = req.params.lessonId || req.body.lessonId || req.body.contentItemId;

    if (!courseId || !lessonId) {
      return res.status(400).json({ success: false, message: 'Course ID and lesson ID are required.' });
    }

    const [enrolment, course] = await Promise.all([
      Enrolment.findOne({ learnerId: req.user.id, courseId }),
      Course.findById(courseId)
        .select('modules._id modules.lessons._id modules.lessons.type modules.lessons.video modules.lessons.videoDetails modules.lessons.duration modules.lessons.items._id modules.lessons.items.type modules.lessons.items.video modules.lessons.items.videoDetails modules.lessons.items.duration modules.lessons.contentItems._id modules.lessons.contentItems.type modules.lessons.contentItems.video modules.lessons.contentItems.videoDetails modules.lessons.contentItems.duration')
        .lean()
    ]);
    if (!enrolment) {
      return res.status(404).json({ success: false, message: 'Enrolment record not found.' });
    }
    if (!course) {
      return res.status(404).json({ success: false, message: 'Course not found.' });
    }

    const videoDetails = getVideoDetailsForLesson(course, lessonId, req.body.contentItemId);
    if (!videoDetails.isVideo) {
      return res.status(400).json({ success: false, message: 'This lesson is not a video lesson.' });
    }

    let totalDuration = videoDetails.duration;
    if ((!totalDuration || totalDuration <= 0) && Number(req.body.duration) > 0) {
      totalDuration = Math.round(Number(req.body.duration));
    }

    if (!totalDuration || totalDuration <= 0) {
      return res.status(400).json({ success: false, message: 'Video duration unavailable or not yet loaded.' });
    }

    if (!enrolment.videoWatchData) {
      enrolment.videoWatchData = new Map();
    }

    const keysToCheck = [
      String(lessonId),
      videoDetails.lessonId ? String(videoDetails.lessonId) : null,
      videoDetails.contentItemId ? String(videoDetails.contentItemId) : null
    ].filter(Boolean);

    let existingRecord = null;
    for (const k of keysToCheck) {
      const rec = typeof enrolment.videoWatchData.get === 'function'
        ? enrolment.videoWatchData.get(k)
        : enrolment.videoWatchData[k];
      if (rec) {
        existingRecord = rec;
        break;
      }
    }

    const incomingIntervals = Array.isArray(req.body.intervals) ? req.body.intervals : [];
    if (incomingIntervals.length === 0 && typeof req.body.intervalStart === 'number' && typeof req.body.intervalEnd === 'number') {
      incomingIntervals.push({ start: req.body.intervalStart, end: req.body.intervalEnd });
    }

    const isCompleted = (enrolment.completedLessons || []).some(id =>
      keysToCheck.includes(String(id))
    );

    const existingMax = Number(existingRecord?.maxWatchedTime) || Number(existingRecord?.lastWatchedPosition) || 0;

    // Validate incoming intervals against forward seeking skips:
    // If not completed, reject intervals starting ahead of verified watched max
    const sanitizedIntervals = [];
    const maxAllowedProgression = existingRecord?.lastUpdated
      ? Math.max(15, ((Date.now() - new Date(existingRecord.lastUpdated).getTime()) / 1000) * 2.5 + 5)
      : 20;

    for (const item of incomingIntervals) {
      if (!item) continue;
      let s = Number(item.start);
      let e = Number(item.end);
      if (isNaN(s) || isNaN(e) || e <= s) continue;
      s = Math.max(0, Math.min(s, totalDuration));
      e = Math.max(0, Math.min(e, totalDuration));

      if (!isCompleted) {
        // Disallow interval starting beyond verified maximum watched position (+ small tolerance)
        if (s > existingMax + 2.5) {
          continue;
        }
        // Cap end time progression to prevent artificial forward leaps
        if (e > existingMax + maxAllowedProgression) {
          e = Math.min(totalDuration, existingMax + maxAllowedProgression);
        }
      }

      if (e > s) {
        sanitizedIntervals.push({
          start: Math.round(s * 10) / 10,
          end: Math.round(e * 10) / 10
        });
      }
    }

    const { mergedIntervals, uniqueWatchedDuration, watchPercentage, maxWatchedTime } = mergeWatchedIntervals(
      existingRecord?.watchedIntervals || [],
      sanitizedIntervals,
      totalDuration
    );

    const isEligible = watchPercentage >= 80;

    const finalMaxWatchedTime = isCompleted
      ? totalDuration
      : Math.min(totalDuration, Math.max(existingMax, maxWatchedTime));

    // Validate and clamp current playback position
    let rawPos = typeof req.body.currentTime === 'number' && !isNaN(req.body.currentTime)
      ? req.body.currentTime
      : existingMax;

    const allowedPosCeiling = isCompleted
      ? totalDuration
      : Math.max(finalMaxWatchedTime, 0);

    const currentPos = Math.max(0, Math.min(rawPos, allowedPosCeiling));

    const updatedRecord = {
      lessonId: String(videoDetails.lessonId || lessonId),
      contentItemId: String(videoDetails.contentItemId || lessonId),
      totalDuration,
      watchedIntervals: mergedIntervals,
      uniqueWatchedDuration,
      watchPercentage,
      maxWatchedTime: Math.round(finalMaxWatchedTime * 10) / 10,
      lastWatchedPosition: Math.round(currentPos * 10) / 10,
      isEligible: isEligible || isCompleted,
      lastUpdated: new Date()
    };

    keysToCheck.forEach(k => {
      if (typeof enrolment.videoWatchData.set === 'function') {
        enrolment.videoWatchData.set(k, updatedRecord);
      } else {
        enrolment.videoWatchData[k] = updatedRecord;
      }
    });

    if (!enrolment.videoProgress) {
      enrolment.videoProgress = new Map();
    }
    keysToCheck.forEach(k => {
      if (typeof enrolment.videoProgress.set === 'function') {
        enrolment.videoProgress.set(k, updatedRecord.lastWatchedPosition);
      } else {
        enrolment.videoProgress[k] = updatedRecord.lastWatchedPosition;
      }
    });

    enrolment.lastAccessedAt = new Date();
    await enrolment.save();

    return res.status(200).json({
      success: true,
      lessonId: videoDetails.lessonId,
      contentItemId: videoDetails.contentItemId,
      totalDuration,
      uniqueWatchedDuration,
      watchPercentage,
      maxWatchedTime: updatedRecord.maxWatchedTime,
      isEligible: isEligible || isCompleted,
      isCompleted,
      lastWatchedPosition: updatedRecord.lastWatchedPosition
    });
  } catch (error) {
    console.error('Update video watch progress error:', error);
    return res.status(500).json({ success: false, message: 'Server error updating video watch progress.' });
  }
};

exports.getVideoWatchProgress = async (req, res) => {
  try {
    const courseId = req.params.courseId || req.query.courseId;
    const lessonId = req.params.lessonId || req.query.lessonId;

    if (!courseId || !lessonId) {
      return res.status(400).json({ success: false, message: 'Course ID and lesson ID are required.' });
    }

    const [enrolment, course] = await Promise.all([
      Enrolment.findOne({ learnerId: req.user.id, courseId })
        .select('videoWatchData completedLessons')
        .lean(),
      Course.findById(courseId)
        .select('modules._id modules.lessons._id modules.lessons.type modules.lessons.video modules.lessons.videoDetails modules.lessons.duration modules.lessons.items._id modules.lessons.items.type modules.lessons.items.video modules.lessons.items.videoDetails modules.lessons.items.duration modules.lessons.contentItems._id modules.lessons.contentItems.type modules.lessons.contentItems.video modules.lessons.contentItems.videoDetails modules.lessons.contentItems.duration')
        .lean()
    ]);
    if (!enrolment) {
      return res.status(404).json({ success: false, message: 'Enrolment record not found.' });
    }
    if (!course) {
      return res.status(404).json({ success: false, message: 'Course not found.' });
    }

    const videoDetails = getVideoDetailsForLesson(course, lessonId);
    const keysToCheck = [
      String(lessonId),
      videoDetails.lessonId ? String(videoDetails.lessonId) : null,
      videoDetails.contentItemId ? String(videoDetails.contentItemId) : null
    ].filter(Boolean);

    let watchRecord = null;
    if (enrolment.videoWatchData) {
      for (const k of keysToCheck) {
        const rec = typeof enrolment.videoWatchData.get === 'function'
          ? enrolment.videoWatchData.get(k)
          : enrolment.videoWatchData[k];
        if (rec) {
          watchRecord = rec;
          break;
        }
      }
    }

    const isCompleted = (enrolment.completedLessons || []).some(id =>
      keysToCheck.includes(String(id))
    );

    const totalDuration = watchRecord?.totalDuration || videoDetails.duration || 0;
    const watchPercentage = watchRecord?.watchPercentage || 0;
    const uniqueWatchedDuration = watchRecord?.uniqueWatchedDuration || 0;
    const isEligible = watchPercentage >= 80 || isCompleted;

    const maxWatchedTime = isCompleted
      ? totalDuration
      : Math.max(
        Number(watchRecord?.maxWatchedTime) || 0,
        Number(watchRecord?.lastWatchedPosition) || 0
      );

    return res.status(200).json({
      success: true,
      isVideo: videoDetails.isVideo,
      totalDuration,
      uniqueWatchedDuration,
      watchPercentage,
      maxWatchedTime: Math.round(maxWatchedTime * 10) / 10,
      isEligible,
      isCompleted,
      lastWatchedPosition: watchRecord?.lastWatchedPosition || 0,
      watchedIntervals: watchRecord?.watchedIntervals || []
    });
  } catch (error) {
    console.error('Get video watch progress error:', error);
    return res.status(500).json({ success: false, message: 'Server error retrieving video watch progress.' });
  }
};

exports.submitCourseRating = async (req, res) => {
  try {
    const { courseId, rating, feedback, tags } = req.body;

    if (!courseId || !rating) {
      return res.status(400).json({ success: false, message: 'Course ID and rating are required.' });
    }

    const enrolment = await Enrolment.findOne({
      courseId,
      learnerId: req.user.id
    });

    if (!enrolment) {
      return res.status(403).json({ success: false, message: 'Must be enrolled to rate.' });
    }

    enrolment.rating = Number(rating);
    enrolment.feedback = feedback || '';
    enrolment.feedbackTags = Array.isArray(tags) ? tags : [];
    enrolment.ratedAt = Date.now();

    await enrolment.save();

    return res.status(200).json({ success: true, message: 'Rating submitted!', enrolment });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

// ─── Course Creation Meta Options ───
exports.getCourseMetaOptions = async (req, res) => {
  try {
    res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
    const categories = [
      'Web Development',
      'Data Science',
      'Design',
      'Business',
      'Marketing',
      'Artificial Intelligence',
      'Cybersecurity',
      'Cloud Computing',
      'Mobile Development',
      'DevOps'
    ];
    const skillLevels = ['Beginner', 'Intermediate', 'Advanced', 'All Levels'];
    const languages = [
      'English',
      'Spanish',
      'French',
      'German',
      'Hindi',
      'Japanese',
      'Chinese',
      'Portuguese'
    ];

    return res.status(200).json({
      success: true,
      categories,
      skillLevels,
      languages
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to fetch course options.' });
  }
};

// ─── Atomic Course Creation ───
exports.createCourse = async (req, res) => {
  try {
    const instructorId = req.user.id;
    const {
      title,
      category,
      skillLevel = 'Beginner',
      language = 'English',
      shortDescription = '',
      description = '',
      fullDescription = '',
      tags = [],
      price = 0,
      prerequisites = [],
      certificate = true,
      whatYouWillLearn = [],
      skills = [],
      techStack = [],
      thumbnail = '',
      thumbnailPublicId = ''
    } = req.body;

    if (!title || !title.trim()) {
      return res.status(400).json({ success: false, message: 'Course title is required.' });
    }
    if (!category || !category.trim()) {
      return res.status(400).json({ success: false, message: 'Category is required.' });
    }

    let resolvedThumbnail = thumbnail || '';
    let resolvedThumbnailPublicId = thumbnailPublicId || '';

    // If file was uploaded via multipart in this request
    if (req.file && req.file.buffer) {
      try {
        const uploadRes = await uploadBufferToCloudinary(
          req.file.buffer,
          req.file.mimetype,
          req.file.originalname,
          'course_thumbnails'
        );
        resolvedThumbnail = uploadRes.secure_url;
        resolvedThumbnailPublicId = uploadRes.public_id;
      } catch (cloudErr) {
        console.warn('Cloudinary upload warning during course creation (falling back to base64 Data URL):', cloudErr.message);
        resolvedThumbnail = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
      }
    }

    const newCourse = new Course({
      title: title.trim(),
      category: category.trim(),
      skillLevel,
      language: language.trim(),
      shortDescription: (shortDescription || description || '').trim(),
      description: (description || shortDescription || '').trim(),
      fullDescription: (fullDescription || description || shortDescription || '').trim(),
      tags: Array.isArray(tags) ? tags : [],
      price: Number(price) || 0,
      prerequisites: Array.isArray(prerequisites) ? prerequisites : (prerequisites ? [prerequisites] : []),
      certificate: Boolean(certificate),
      certificateSettings: { enabled: Boolean(certificate) },
      whatYouWillLearn: Array.isArray(whatYouWillLearn) ? whatYouWillLearn : [],
      skills: Array.isArray(skills) ? skills : [],
      techStack: Array.isArray(techStack) ? techStack : [],
      thumbnail: resolvedThumbnail,
      thumbnail_public_id: resolvedThumbnailPublicId,
      instructorId,
      instructorName: req.user.fullName || 'UpSkillr Instructor',
      state: 'draft',
      status: 'draft',
      effective_visible: false,
      modules: [],
      lessons: [],
      courseAssessments: [],
      notes: [],
      resources: [],
      assessments: []
    });

    await newCourse.save();

    // Create companion CourseOverview
    const newOverview = new CourseOverview({
      courseId: newCourse._id,
      fullDescription: newCourse.fullDescription,
      prerequisites: Array.isArray(prerequisites) ? prerequisites : (prerequisites ? [prerequisites] : []),
      learningOutcomes: newCourse.whatYouWillLearn,
      skills: newCourse.skills,
      techStack: newCourse.techStack,
      certificate: newCourse.certificate,
      targetAudience: [],
      benefits: [],
      instructorMessage: '',
      optionalLinks: [],
      faqs: []
    });
    await newOverview.save();

    return res.status(201).json({
      success: true,
      message: 'Course created successfully as draft!',
      course: newCourse
    });
  } catch (error) {
    console.error('Create Course Error:', error);
    return res.status(500).json({ success: false, message: error.message || 'Server error creating course.' });
  }
};


// ─── Public Course Overview (with real views, real reviews, answered Q&A) ───
exports.getPublicCourseOverview = async (req, res) => {
  try {
    const { id } = req.params;

    res.set('Cache-Control', 'public, max-age=45, stale-while-revalidate=90');

    const cached = courseCache.overviews.get(String(id));
    if (cached && Date.now() < cached.expiry) {
      return res.status(200).json(cached.data);
    }

    const course = await Course.findById(id)
      .select('-modules.lessons.items.markdownContent -modules.lessons.items.content -modules.lessons.items.bodyMarkdown -modules.lessons.items.quiz.questions -notes -courseAssessments.questions')
      .lean();
    if (!course) {
      return res.status(404).json({ success: false, message: 'Course not found.' });
    }

    // Parallel fetch for all independent overview components + countDocuments instead of loading all Enrolments
    const [overviewDoc, instructorUser, totalEnrolments, questions, reviews] = await Promise.all([
      CourseOverview.findOne({ courseId: id }).lean(),
      course.instructorId ? Instructor.findById(course.instructorId).select('applicationId fullName avatar profilePhoto bio headline email').lean() : null,
      Enrolment.countDocuments({ courseId: id }),
      CourseQuestion.find({ courseId: id })
        .sort({ createdAt: -1 })
        .limit(50)
        .select('userId userName userAvatar question status instructorId instructorName instructorAvatar instructorDesignation instructorReply replyTimestamp createdAt')
        .lean(),
      fetchAndFormatCourseReviews(id, {
        CourseReview,
        Learner
      })
    ]);

    const formattedQuestions = await sanitizeCourseQuestionsForDisplay(questions, Learner);

    const certEnabled = isCourseCertificateEnabled(course);
    let overview = overviewDoc;
    if (!overview) {
      overview = {
        courseId: course._id,
        fullDescription: course.fullDescription || course.description || '',
        prerequisites: Array.isArray(course.prerequisites)
          ? course.prerequisites
          : course.prerequisites
            ? [course.prerequisites]
            : [],
        learningOutcomes: course.whatYouWillLearn || [],
        skills: course.skills || [],
        techStack: course.techStack || [],
        targetAudience: [],
        benefits: [],
        certificate: certEnabled,
        instructorMessage: '',
        optionalLinks: [],
        faqs: []
      };
    } else {
      overview = {
        ...overview,
        certificate: certEnabled,
        faqs: Array.isArray(overview.faqs) ? overview.faqs.slice(0, 5) : []
      };
    }

    let appDoc = null;
    if (course.instructorId) {
      appDoc = await InstructorApplication.findOne({
        $or: [
          { _id: course.instructorId },
          { instructorId: course.instructorId },
          ...(instructorUser?.applicationId ? [{ _id: instructorUser.applicationId }] : []),
          ...(instructorUser?.email ? [{ email: instructorUser.email }] : [])
        ]
      })
        .select('fullName name profilePhoto avatar headline designation professionalInfo.currentRole personalInfo.professionalTitle bio email')
        .lean();
    }

    let instructorProfile = null;
    if (appDoc || instructorUser) {
      const resolvedPhoto =
        appDoc?.avatar ||
        appDoc?.profilePhoto ||
        instructorUser?.avatar ||
        instructorUser?.profilePhoto ||
        '';
      instructorProfile = {
        name: appDoc?.fullName || appDoc?.name || instructorUser?.fullName || course.instructorName || 'UpSkillr Instructor',
        profilePhoto: resolvedPhoto,
        avatar: resolvedPhoto,
        bio: appDoc?.bio || instructorUser?.bio || '',
        headline: appDoc?.designation || appDoc?.professionalInfo?.currentRole || appDoc?.personalInfo?.professionalTitle || appDoc?.headline || instructorUser?.headline || 'UpSkillr Instructor',
        email: appDoc?.email || instructorUser?.email || ''
      };
    }

    const averageRating =
      reviews.length > 0
        ? Math.round((reviews.reduce((sum, r) => sum + Number(r.rating || 0), 0) / reviews.length) * 10) / 10
        : null;
    const reviewCount = reviews.length;

    // Non-blocking view tracking in background
    setImmediate(async () => {
      try {
        const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown';
        const userAgent = req.headers['user-agent'] || '';
        const crypto = require('crypto');
        const viewerHash = crypto
          .createHash('sha256')
          .update(`${clientIp}-${userAgent}-${req.user ? req.user.id : ''}`)
          .digest('hex');

        const existingView = await CourseView.findOne({ courseId: id, viewerHash }).select('_id').lean();
        if (!existingView) {
          await CourseView.create({ courseId: id, viewerHash });
          await Course.findByIdAndUpdate(id, { $inc: { overviewViews: 1 } });
        }
      } catch (e) { }
    });

    const courseObj = await resolveInstructorAvatarForCourse(sanitizeCourseForPublicOverview(course));
    if (instructorProfile) {
      if (instructorProfile.name) {
        courseObj.instructorName = instructorProfile.name;
      }
      if (!courseObj.instructor) {
        courseObj.instructor = {
          fullName: instructorProfile.name,
          avatar: instructorProfile.avatar,
          designation: instructorProfile.headline,
          bio: instructorProfile.bio,
          email: instructorProfile.email
        };
      }
      if (courseObj?.instructorAvatar && !instructorProfile.avatar) {
        instructorProfile.avatar = courseObj.instructorAvatar;
        instructorProfile.profilePhoto = courseObj.instructorAvatar;
      }
    }

    // Strip internal/peer IDs & instructor email from public overview response
    delete courseObj.thumbnail_public_id;
    delete courseObj.instructorId;
    delete courseObj.__v;
    if (courseObj.instructor && typeof courseObj.instructor === 'object') {
      delete courseObj.instructor._id;
      delete courseObj.instructor.email;
    }
    if (overview && typeof overview === 'object') {
      delete overview._id;
      delete overview.__v;
    }
    if (instructorProfile && typeof instructorProfile === 'object') {
      delete instructorProfile._id;
      delete instructorProfile.email;
    }

    const responsePayload = {
      success: true,
      course: courseObj,
      overview,
      instructor: instructorProfile,
      stats: {
        totalEnrolments,
        overviewViews: course.overviewViews || 0,
        averageRating,
        reviewCount
      },
      reviews,
      questions: formattedQuestions
    };

    courseCache.overviews.set(String(id), { data: responsePayload, expiry: Date.now() + 45000 });

    return res.status(200).json(responsePayload);
  } catch (error) {
    console.error('Get Public Course Overview Error:', error);
    return res.status(500).json({ success: false, message: 'Server error fetching course overview.' });
  }
};

// ─── Instructor-Scoped Course Overview Fetch ───
exports.getCourseOverview = async (req, res) => {
  try {
    const { id } = req.params;
    const course = req.course || await Course.findById(id).lean();
    if (!course) {
      return res.status(404).json({ success: false, message: 'Course not found.' });
    }

    const certEnabled = isCourseCertificateEnabled(course);
    let [overviewDoc, reviews] = await Promise.all([
      CourseOverview.findOne({ courseId: id }).lean(),
      fetchAndFormatCourseReviews(id, { CourseReview, Learner })
    ]);
    let overview;
    if (!overviewDoc) {
      overview = {
        courseId: course._id,
        fullDescription: course.fullDescription || course.description || '',
        prerequisites: Array.isArray(course.prerequisites) ? course.prerequisites : [],
        learningOutcomes: course.whatYouWillLearn || [],
        skills: course.skills || [],
        techStack: course.techStack || [],
        targetAudience: [],
        benefits: [],
        certificate: certEnabled,
        instructorMessage: '',
        optionalLinks: [],
        faqs: []
      };
    } else {
      overview = { ...overviewDoc, certificate: certEnabled };
    }

    const courseObj = course.toObject ? course.toObject() : { ...course };
    const reqBaseUrl = `${req.headers['x-forwarded-proto'] || req.protocol || 'http'}://${req.headers['x-forwarded-host'] || req.get('host') || 'localhost:5000'}`;
    normalizeCourseVideosForPreview(courseObj, { reqBaseUrl, stripInternalIds: false });
    await attachResolvedInstructorToCourses([courseObj]);
    delete courseObj.thumbnail_public_id;

    return res.status(200).json({ success: true, course: courseObj, overview, reviews });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Server error fetching overview.' });
  }
};

// ─── Independent Edit: Basic Information ───
exports.updateCourseBasicInfo = async (req, res) => {
  try {
    const { id } = req.params;
    const { title, category, skillLevel, language, shortDescription, tags, price } = req.body;

    const course = await Course.findById(id);
    if (!course) {
      return res.status(404).json({ success: false, message: 'Course not found.' });
    }

    if (title && title.trim()) course.title = title.trim();
    if (category && category.trim()) course.category = category.trim();
    if (skillLevel) course.skillLevel = skillLevel;
    if (language) course.language = language.trim();
    if (shortDescription && shortDescription.trim()) {
      course.shortDescription = shortDescription.trim();
      course.description = shortDescription.trim();
    }
    if (tags !== undefined) course.tags = Array.isArray(tags) ? tags : [];
    if (price !== undefined) course.price = Number(price) || 0;

    await course.save();
    return res.status(200).json({ success: true, message: 'Course basic info updated!', course });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Server error updating basic info.' });
  }
};

// ─── Independent Edit: Thumbnail ───
exports.updateCourseThumbnail = async (req, res) => {
  try {
    const { id } = req.params;
    const course = await Course.findById(id);
    if (!course) {
      return res.status(404).json({ success: false, message: 'Course not found.' });
    }

    const previousThumbnail = course.thumbnail;
    const previousThumbnailPublicId = course.thumbnail_public_id;
    let thumbnailUrl = course.thumbnail;
    let thumbnailPublicId = course.thumbnail_public_id || '';

    if (req.file && req.file.buffer) {
      const uploadRes = await uploadBufferToCloudinary(
        req.file.buffer,
        req.file.mimetype,
        req.file.originalname,
        'course_thumbnails'
      );
      if (!uploadRes || !uploadRes.secure_url || uploadRes.secure_url.startsWith('data:')) {
        return res.status(502).json({
          success: false,
          message: 'Failed to upload thumbnail to Cloudinary. Please try again.'
        });
      }
      thumbnailUrl = uploadRes.secure_url;
      thumbnailPublicId = uploadRes.public_id || '';
    } else if (req.body.thumbnailUrl && req.body.thumbnailUrl.trim()) {
      thumbnailUrl = req.body.thumbnailUrl.trim();
      thumbnailPublicId = req.body.thumbnailPublicId || '';
    } else if (req.body.thumbnail && req.body.thumbnail.trim()) {
      thumbnailUrl = req.body.thumbnail.trim();
      thumbnailPublicId = req.body.thumbnailPublicId || '';
    }

    course.thumbnail = thumbnailUrl;
    course.thumbnail_public_id = thumbnailPublicId;
    await course.save();
    courseCache.invalidateCourse(id);

    // Clean up previous thumbnail asset only after DB save succeeds
    if (previousThumbnail && previousThumbnail !== thumbnailUrl) {
      if (previousThumbnailPublicId || previousThumbnail.includes('cloudinary.com')) {
        deleteCloudinaryAsset(previousThumbnailPublicId || previousThumbnail, 'image').catch(() => { });
      } else if (previousThumbnail.includes('/uploads/thumbnails/')) {
        try {
          const oldFile = path.basename(previousThumbnail);
          const oldPath = path.join(__dirname, '../uploads/thumbnails', oldFile);
          if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
        } catch (fErr) { }
      }
    }
    return res.status(200).json({
      success: true,
      message: 'Thumbnail updated successfully!',
      thumbnail: thumbnailUrl,
      thumbnailPublicId,
      course
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Server error updating thumbnail.' });
  }
};

// ─── Independent Edit: Overview ───
exports.updateCourseOverview = async (req, res) => {
  try {
    const { id } = req.params;
    const course = await Course.findById(id);
    if (!course) {
      return res.status(404).json({ success: false, message: 'Course not found.' });
    }

    const {
      fullDescription,
      prerequisites,
      learningOutcomes,
      skills,
      techStack,
      targetAudience,
      benefits,
      certificate,
      instructorMessage,
      optionalLinks,
      faqs
    } = req.body;

    let overview = await CourseOverview.findOne({ courseId: id });
    if (!overview) {
      overview = new CourseOverview({
        courseId: id,
        fullDescription: fullDescription || course.description || ''
      });
    }

    if (fullDescription !== undefined) {
      overview.fullDescription = fullDescription.trim();
      course.fullDescription = fullDescription.trim();
    }
    if (prerequisites !== undefined) {
      overview.prerequisites = Array.isArray(prerequisites) ? prerequisites : [];
      course.prerequisites = overview.prerequisites;
    }
    if (learningOutcomes !== undefined) {
      overview.learningOutcomes = Array.isArray(learningOutcomes) ? learningOutcomes : [];
      course.whatYouWillLearn = overview.learningOutcomes;
    }
    if (skills !== undefined) {
      overview.skills = Array.isArray(skills) ? skills : [];
      course.skills = overview.skills;
    }
    if (techStack !== undefined) {
      overview.techStack = Array.isArray(techStack) ? techStack : [];
      course.techStack = overview.techStack;
    }
    if (targetAudience !== undefined) overview.targetAudience = Array.isArray(targetAudience) ? targetAudience : [];
    if (benefits !== undefined) overview.benefits = Array.isArray(benefits) ? benefits : [];
    if (certificate !== undefined) {
      overview.certificate = Boolean(certificate);
      course.certificate = Boolean(certificate);
      course.certificateSettings = { enabled: Boolean(certificate) };
    }
    if (instructorMessage !== undefined) overview.instructorMessage = (instructorMessage || '').trim();
    if (optionalLinks !== undefined) overview.optionalLinks = Array.isArray(optionalLinks) ? optionalLinks : [];
    if (faqs !== undefined) {
      if (!Array.isArray(faqs)) {
        return res.status(400).json({ success: false, message: 'FAQs must be an array.' });
      }
      const cleanedFaqs = [];
      for (const item of faqs) {
        const q = typeof item?.question === 'string' ? item.question.trim() : '';
        const a = typeof item?.answer === 'string' ? item.answer.trim() : '';
        if (!q && !a) continue;
        if (!q || !a) {
          return res.status(400).json({
            success: false,
            message: 'Each FAQ must include both a question and an answer.'
          });
        }
        if (q.length > 300 || a.length > 2000) {
          return res.status(400).json({
            success: false,
            message: 'FAQ question (max 300 chars) or answer (max 2000 chars) is too long.'
          });
        }
        cleanedFaqs.push({ question: q, answer: a });
      }
      if (cleanedFaqs.length > 5) {
        return res.status(400).json({
          success: false,
          code: 'MAX_FAQS_EXCEEDED',
          message: 'You can add a maximum of 5 FAQs per course.'
        });
      }
      overview.faqs = cleanedFaqs;
    }

    await overview.save();
    await course.save();

    if (courseCache && courseCache.invalidateCourse) {
      courseCache.invalidateCourse(id);
    }

    return res.status(200).json({ success: true, message: 'Course overview updated!', overview, course });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Server error updating overview.' });
  }
};

// ─── Course-Specific FAQs Management (Max 5 per Course) ───
const MAX_COURSE_FAQS = 5;

const validateFaqFields = (question, answer) => {
  const cleanQ = typeof question === 'string' ? question.trim() : '';
  const cleanA = typeof answer === 'string' ? answer.trim() : '';
  if (!cleanQ || !cleanA) {
    return { error: 'Both FAQ question and answer are required.' };
  }
  if (cleanQ.length > 300) {
    return { error: 'FAQ question cannot exceed 300 characters.' };
  }
  if (cleanA.length > 2000) {
    return { error: 'FAQ answer cannot exceed 2000 characters.' };
  }
  return { question: cleanQ, answer: cleanA };
};

// Public: GET /api/courses/:id/faqs
exports.getCourseFaqs = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid course ID format.' });
    }
    const [courseExists, overview] = await Promise.all([
      Course.exists({ _id: id }),
      CourseOverview.findOne({ courseId: id }).select('faqs').lean()
    ]);
    if (!courseExists) {
      return res.status(404).json({ success: false, message: 'Course not found.' });
    }
    const faqs = Array.isArray(overview?.faqs) ? overview.faqs.slice(0, MAX_COURSE_FAQS) : [];
    return res.status(200).json({ success: true, faqs, maxFaqs: MAX_COURSE_FAQS });
  } catch (error) {
    console.error('getCourseFaqs error:', error);
    return res.status(500).json({ success: false, message: 'Server error fetching course FAQs.' });
  }
};

// Instructor Owner: POST /api/courses/:id/faqs (Atomic max 5 enforcement)
exports.addCourseFaq = async (req, res) => {
  try {
    const { id } = req.params;
    const { error, question, answer } = validateFaqFields(req.body?.question, req.body?.answer);
    if (error) {
      return res.status(400).json({ success: false, message: error });
    }

    const course = await Course.findById(id).select('title description').lean();
    if (!course) {
      return res.status(404).json({ success: false, message: 'Course not found.' });
    }

    // Ensure CourseOverview record exists safely even under concurrent first writes
    try {
      await CourseOverview.updateOne(
        { courseId: id },
        {
          $setOnInsert: {
            courseId: id,
            fullDescription: (course.description || course.title || 'Course overview').trim(),
            faqs: []
          }
        },
        { upsert: true }
      );
    } catch (upsertErr) {
      if (upsertErr.code !== 11000) throw upsertErr;
    }

    // Atomic conditional push so concurrent requests can NEVER exceed 5 FAQs
    const updatedOverview = await CourseOverview.findOneAndUpdate(
      {
        courseId: id,
        $expr: { $lt: [{ $size: { $ifNull: ['$faqs', []] } }, MAX_COURSE_FAQS] }
      },
      {
        $push: { faqs: { question, answer } },
        $set: { updatedAt: new Date() }
      },
      { new: true }
    );

    if (!updatedOverview) {
      return res.status(400).json({
        success: false,
        code: 'MAX_FAQS_EXCEEDED',
        message: 'You can add a maximum of 5 FAQs per course.'
      });
    }

    if (courseCache && courseCache.invalidateCourse) {
      courseCache.invalidateCourse(id);
    }

    return res.status(201).json({
      success: true,
      message: 'FAQ added successfully.',
      faqs: updatedOverview.faqs,
      overview: updatedOverview
    });
  } catch (error) {
    console.error('addCourseFaq error:', error);
    return res.status(500).json({ success: false, message: 'Server error adding FAQ.' });
  }
};

// Instructor Owner: PUT /api/courses/:id/faqs/:faqIndex
exports.updateCourseFaq = async (req, res) => {
  try {
    const { id, faqIndex } = req.params;
    const idx = Number(faqIndex);
    if (!Number.isInteger(idx) || idx < 0) {
      return res.status(400).json({ success: false, message: 'Invalid FAQ index.' });
    }

    const { error, question, answer } = validateFaqFields(req.body?.question, req.body?.answer);
    if (error) {
      return res.status(400).json({ success: false, message: error });
    }

    const overview = await CourseOverview.findOne({ courseId: id });
    if (!overview || !Array.isArray(overview.faqs) || idx >= overview.faqs.length) {
      return res.status(404).json({ success: false, message: 'FAQ not found.' });
    }

    overview.faqs[idx] = { question, answer };
    await overview.save();

    if (courseCache && courseCache.invalidateCourse) {
      courseCache.invalidateCourse(id);
    }

    return res.status(200).json({
      success: true,
      message: 'FAQ updated successfully.',
      faqs: overview.faqs,
      overview
    });
  } catch (error) {
    console.error('updateCourseFaq error:', error);
    return res.status(500).json({ success: false, message: 'Server error updating FAQ.' });
  }
};

// Instructor Owner: DELETE /api/courses/:id/faqs/:faqIndex
exports.deleteCourseFaq = async (req, res) => {
  try {
    const { id, faqIndex } = req.params;
    const idx = Number(faqIndex);
    if (!Number.isInteger(idx) || idx < 0) {
      return res.status(400).json({ success: false, message: 'Invalid FAQ index.' });
    }

    const overview = await CourseOverview.findOne({ courseId: id });
    if (!overview || !Array.isArray(overview.faqs) || idx >= overview.faqs.length) {
      return res.status(404).json({ success: false, message: 'FAQ not found.' });
    }

    overview.faqs.splice(idx, 1);
    await overview.save();

    if (courseCache && courseCache.invalidateCourse) {
      courseCache.invalidateCourse(id);
    }

    return res.status(200).json({
      success: true,
      message: 'FAQ deleted successfully.',
      faqs: overview.faqs,
      overview
    });
  } catch (error) {
    console.error('deleteCourseFaq error:', error);
    return res.status(500).json({ success: false, message: 'Server error deleting FAQ.' });
  }
};

// ─── Learner Enrolled Course Q&A Question ───
exports.askCourseQuestion = async (req, res) => {
  try {
    const { id } = req.params;
    const { question } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid course ID format.' });
    }

    if (!question || !question.trim()) {
      return res.status(400).json({ success: false, message: 'Question content is required.' });
    }

    const course = await Course.findById(id).select('title instructorId');
    if (!course) {
      return res.status(404).json({ success: false, message: 'Course not found.' });
    }

    // Mandatory backend enrollment verification scoped strictly to this course
    const enrolment = await Enrolment.findOne({
      learnerId: req.user.id,
      courseId: id
    })
      .select('_id')
      .lean();

    if (!enrolment) {
      return res.status(403).json({
        success: false,
        code: 'ENROLLMENT_REQUIRED',
        message: 'Enroll in this course to ask questions and interact with the instructor.'
      });
    }

    const newQuestion = new CourseQuestion({
      courseId: id,
      userId: req.user.id,
      userName: req.user.fullName || req.user.name || 'Learner',
      userAvatar: req.user.avatar || req.user.profilePhoto || '',
      question: question.trim(),
      status: 'pending'
    });

    await newQuestion.save();

    // Invalidate cached overview
    courseCache.overviews.delete(String(id));

    const questionPreview = newQuestion.question.length > 80
      ? `${newQuestion.question.substring(0, 77)}...`
      : newQuestion.question;

    // Dispatch instructor + peer learner Q&A notifications asynchronously after response
    runInBackground('askCourseQuestion-notifications', async () => {
      if (course.instructorId) {
        await Notification.create({
          recipientId: course.instructorId,
          courseId: course._id,
          courseTitle: course.title,
          title: `New Question in ${course.title}`,
          message: `${newQuestion.userName} asked: "${questionPreview}"`,
          type: 'COURSE_QUESTION',
          section: 'qa',
          referenceId: String(newQuestion._id),
          questionId: newQuestion._id,
          link: `/instructor/inquiries?courseId=${course._id}&questionId=${newQuestion._id}`,
          isRead: false
        }).catch((notifErr) => console.error('Failed to notify instructor of new question:', notifErr));
      }

      const { notifyEnrolledLearnersForCourseSection } = require('./notificationController');
      await notifyEnrolledLearnersForCourseSection({
        courseId: course._id,
        courseTitle: course.title,
        section: 'qa',
        type: 'NEW_QUESTION',
        referenceId: newQuestion._id,
        questionId: newQuestion._id,
        title: `New Q&A Discussion in ${course.title}`,
        message: `${newQuestion.userName} asked: "${questionPreview}"`,
        link: `/courses/${course._id}?tab=qa&questionId=${newQuestion._id}`,
        excludeUserIds: [req.user.id]
      });
    });

    return res.status(201).json({
      success: true,
      message: 'Your question has been submitted to the instructor!',
      question: newQuestion
    });
  } catch (error) {
    console.error('askCourseQuestion error:', error);
    return res.status(500).json({ success: false, message: 'Server error submitting question.' });
  }
};

// ─── Public Course Questions (Paginated Discussions for Course) ───
exports.getCourseQuestions = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid course ID format.' });
    }
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const hasPagination = req.query.page !== undefined || req.query.limit !== undefined;
    const limit = hasPagination ? Math.min(Math.max(1, parseInt(req.query.limit, 10) || 20), 100) : 100;
    const skip = (page - 1) * limit;

    const [rawQuestions, totalCount] = await Promise.all([
      CourseQuestion.find({ courseId: id })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      hasPagination ? CourseQuestion.countDocuments({ courseId: id }) : Promise.resolve(null)
    ]);
    const questions = await sanitizeCourseQuestionsForDisplay(rawQuestions, Learner);
    const total = totalCount !== null ? totalCount : questions.length;

    return res.status(200).json({
      success: true,
      questions,
      pagination: {
        currentPage: page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit))
      }
    });
  } catch (error) {
    console.error('getCourseQuestions error:', error);
    return res.status(500).json({ success: false, message: 'Server error fetching questions.' });
  }
};

// ─── Instructor All Inquiries / Questions (Lean + Paginated) ───
exports.getInstructorQuestions = async (req, res) => {
  try {
    const instructorId = req.user.id;
    const courses = await Course.find({ instructorId }).select('_id title thumbnail').lean();
    const courseMap = {};
    const courseIds = courses.map((c) => {
      courseMap[c._id.toString()] = { title: c.title, thumbnail: c.thumbnail };
      return c._id;
    });

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const hasPagination = req.query.page !== undefined || req.query.limit !== undefined;
    const limit = hasPagination ? Math.min(Math.max(1, parseInt(req.query.limit, 10) || 30), 100) : 100;
    const skip = (page - 1) * limit;

    const [rawQuestions, totalCount] = await Promise.all([
      CourseQuestion.find({ courseId: { $in: courseIds } })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      hasPagination ? CourseQuestion.countDocuments({ courseId: { $in: courseIds } }) : Promise.resolve(null)
    ]);
    const sanitizedQuestions = await sanitizeCourseQuestionsForDisplay(rawQuestions, Learner);

    const questionsWithCourse = sanitizedQuestions.map((q) => ({
      ...q,
      courseTitle: courseMap[q.courseId.toString()]?.title || 'Unknown Course',
      courseThumbnail: courseMap[q.courseId.toString()]?.thumbnail || ''
    }));
    const total = totalCount !== null ? totalCount : questionsWithCourse.length;

    return res.status(200).json({
      success: true,
      questions: questionsWithCourse,
      courses: courses.map((c) => ({ _id: c._id, title: c.title })),
      pagination: {
        currentPage: page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit))
      }
    });
  } catch (error) {
    console.error('getInstructorQuestions error:', error);
    return res.status(500).json({ success: false, message: 'Server error fetching instructor questions.' });
  }
};

// ─── Instructor Reply to Learner Question ───
exports.replyCourseQuestion = async (req, res) => {
  try {
    const { id, questionId } = req.params;
    const { reply } = req.body;

    if (!reply || !reply.trim()) {
      return res.status(400).json({ success: false, message: 'Reply content is required.' });
    }

    const question = await CourseQuestion.findOne({ _id: questionId, courseId: id });
    if (!question) {
      return res.status(404).json({ success: false, message: 'Question not found.' });
    }

    // Resolve instructor information
    let instructorName = req.user.fullName || req.user.name || 'Course Instructor';
    let instructorAvatar = req.user.avatar || req.user.profilePhoto || '';
    let instructorDesignation = req.user.headline || req.user.designation || 'Course Instructor';

    const instructorDoc = await Instructor.findById(req.user.id).select('fullName avatar profilePhoto headline designation bio');
    if (instructorDoc) {
      instructorName = instructorDoc.fullName || instructorName;
      instructorAvatar = instructorDoc.avatar || instructorDoc.profilePhoto || instructorAvatar;
      instructorDesignation = instructorDoc.headline || instructorDoc.designation || instructorDesignation;
    }

    question.instructorId = req.user.id;
    question.instructorName = instructorName;
    question.instructorAvatar = instructorAvatar;
    question.instructorDesignation = instructorDesignation;
    question.instructorReply = reply.trim();
    question.status = 'answered';
    question.replyTimestamp = new Date();
    await question.save();

    // Invalidate cached overview
    courseCache.overviews.delete(String(id));

    // Fetch course for title
    const course = await Course.findById(id).select('title');
    const courseTitle = course ? course.title : 'Course';

    // Dispatch notification to the learner asynchronously after sending reply response
    if (question.userId) {
      const replyPreview = reply.trim().length > 100
        ? `${reply.trim().substring(0, 97)}...`
        : reply.trim();
      runInBackground('replyCourseQuestion-notification', async () => {
        await Notification.create({
          recipientId: question.userId,
          courseId: question.courseId,
          courseTitle,
          title: 'New Reply to Your Question',
          message: `${instructorName} replied to your question in ${courseTitle}: "${replyPreview}"`,
          type: 'QUESTION_REPLY',
          section: 'qa',
          referenceId: String(question._id),
          questionId: question._id,
          instructorName,
          link: `/courses/${question.courseId}?tab=qa&questionId=${question._id}`,
          isRead: false
        });
      });
    }

    const [formattedQuestion] = await sanitizeCourseQuestionsForDisplay([question], Learner);

    return res.status(200).json({
      success: true,
      message: 'Reply published successfully!',
      question: formattedQuestion || question
    });
  } catch (error) {
    console.error('replyCourseQuestion error:', error);
    return res.status(500).json({ success: false, message: 'Server error replying to question.' });
  }
};