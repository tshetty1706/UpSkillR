const { Learner, Instructor } = require('../model/User');
const Course = require('../model/Course');
const Enrollment = require('../model/Enrolment');
const CourseReview = require('../model/CourseReview');
const InstructorApplication = require('../model/InstructorApplication');
const AdminAnnouncement = require('../model/AdminAnnouncement');
const Notification = require('../model/Notification');
const { resolveInstructorMap, extractInstructorId } = require('../utils/instructorResolver');
const { appCache } = require('../utils/memoryCache');

const RANGE_DAYS = {
  '7D': 7,
  '30D': 30,
  '3M': 90,
  '6M': 180,
  '1Y': 365
};

/**
 * GET /api/admin/overview?range=30D
 * Returns platform-wide statistics and cumulative/daily analytics for the Admin Dashboard.
 */
async function computeAdminOverviewPayload(rangeParam) {
  const rangeKey = RANGE_DAYS[rangeParam] ? rangeParam : '30D';
  return appCache.wrap(`admin:overview:${rangeKey}`, 45000, async () => {
    const days = RANGE_DAYS[rangeKey];
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);
    startDate.setHours(0, 0, 0, 0);

    const toLocalDateKey = (dt) => {
      const d = new Date(dt);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    };

    const activeCourseIds = await Course.find({ status: { $in: ['published', 'completed'] } }).distinct('_id');
    const activeEnrollmentFilter = { courseId: { $in: activeCourseIds } };

    const [
      totalLearners,
      totalInstructors,
      verifiedInstructors,
      totalCourses,
      publishedCourses,
      completedCourses,
      totalEnrollments,
      pendingApplications,
      baselineLearners,
      baselineEnrollments,
      recentLearners,
      recentEnrollments
    ] = await Promise.all([
      Learner.countDocuments({}),
      Instructor.countDocuments({}),
      InstructorApplication.countDocuments({ applicationStatus: 'approved' }),
      Course.countDocuments({}),
      Course.countDocuments({ status: 'published' }),
      Course.countDocuments({ status: 'completed' }),
      Enrollment.countDocuments(activeEnrollmentFilter),
      InstructorApplication.countDocuments({ applicationStatus: { $in: ['submitted', 'pending'] } }),
      Learner.countDocuments({ createdAt: { $lt: startDate } }),
      Enrollment.countDocuments({
        ...activeEnrollmentFilter,
        $or: [
          { enrolledAt: { $lt: startDate } },
          { enrolledAt: { $exists: false }, createdAt: { $lt: startDate } }
        ]
      }),
      Learner.find({ createdAt: { $gte: startDate } }).select('createdAt').lean(),
      Enrollment.find({
        ...activeEnrollmentFilter,
        $or: [
          { enrolledAt: { $gte: startDate } },
          { enrolledAt: { $exists: false }, createdAt: { $gte: startDate } }
        ]
      }).select('enrolledAt createdAt').lean()
    ]);

    const dayMap = new Map();
    for (let i = 0; i <= days; i++) {
      const d = new Date(startDate);
      d.setDate(startDate.getDate() + i);
      const key = toLocalDateKey(d);
      dayMap.set(key, {
        date: key,
        label: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        enrollments: 0,
        signups: 0
      });
    }

    for (const item of recentEnrollments) {
      const ts = item.enrolledAt || item.createdAt;
      if (!ts) continue;
      const key = toLocalDateKey(ts);
      if (dayMap.has(key)) dayMap.get(key).enrollments += 1;
    }

    for (const item of recentLearners) {
      if (!item.createdAt) continue;
      const key = toLocalDateKey(item.createdAt);
      if (dayMap.has(key)) dayMap.get(key).signups += 1;
    }

    let cumEnrollments = baselineEnrollments;
    let cumSignups = baselineLearners;
    const series = Array.from(dayMap.values()).map((point) => {
      cumEnrollments += point.enrollments;
      cumSignups += point.signups;
      return {
        ...point,
        enrollments: cumEnrollments,
        signups: cumSignups
      };
    });

    return {
      stats: {
        totalLearners,
        totalInstructors: verifiedInstructors,
        verifiedInstructors,
        totalRegisteredInstructors: totalInstructors,
        totalCourses,
        publishedCourses,
        completedCourses,
        totalEnrollments,
        pendingApplications
      },
      analytics: {
        range: rangeKey,
        startDateLabel: startDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
        endDateLabel: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
        enrollmentsInRange: recentEnrollments.length,
        newLearnersInRange: recentLearners.length,
        series
      }
    };
  });
}

exports.getOverview = async (req, res) => {
  try {
    const payload = await computeAdminOverviewPayload(req.query.range);
    return res.status(200).json({
      success: true,
      ...payload
    });
  } catch (error) {
    console.error('Admin getOverview error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load admin overview.' });
  }
};

exports.getDashboardSummary = async (req, res) => {
  try {
    const InstructorMessage = require('../model/InstructorMessage');
    const [overviewPayload, unreadMessagesCount] = await Promise.all([
      computeAdminOverviewPayload(req.query.range),
      InstructorMessage.countDocuments({
        senderRole: 'instructor',
        deletedByAdmin: { $ne: true },
        isReadByAdmin: false
      })
    ]);

    return res.status(200).json({
      success: true,
      ...overviewPayload,
      unreadMessagesCount
    });
  } catch (error) {
    console.error('Admin getDashboardSummary error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load admin dashboard summary.' });
  }
};

/**
 * GET /api/admin/applications
 */
exports.getApplications = async (req, res) => {
  try {
    const applications = await InstructorApplication.find({})
      .populate('instructorId', 'fullName email username avatar createdAt')
      .sort({ updatedAt: -1 })
      .lean();
    return res.status(200).json({ success: true, applications });
  } catch (error) {
    console.error('Admin getApplications error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load instructor applications.' });
  }
};

const parsePagination = (query) => {
  const currentPage = Math.max(1, parseInt(query?.page, 10) || 1);
  const pageSize = Math.min(50, Math.max(1, parseInt(query?.limit, 10) || 10));
  return { currentPage, pageSize, skip: (currentPage - 1) * pageSize };
};

const buildPaginationMeta = (currentPage, pageSize, totalRecords) => ({
  currentPage,
  pageSize,
  totalRecords,
  totalPages: Math.max(1, Math.ceil(totalRecords / pageSize))
});

/**
 * GET /api/admin/users
 * Returns paginated learners sorted by lastCheckInDate then createdAt,
 * along with their enrolled courses from Enrolment.
 */
exports.getUsers = async (req, res) => {
  try {
    const { currentPage, pageSize, skip } = parsePagination(req.query);
    const search = (req.query.search || '').trim();
    const filter = search
      ? {
          $or: [
            { fullName: { $regex: search, $options: 'i' } },
            { email: { $regex: search, $options: 'i' } },
            { username: { $regex: search, $options: 'i' } }
          ]
        }
      : {};

    const [totalRecords, learners] = await Promise.all([
      Learner.countDocuments(filter),
      Learner.find(filter)
        .select('fullName email username role authProvider isVerified deletionStatus avatar createdAt lastCheckInDate')
        .sort({ lastCheckInDate: -1, createdAt: -1 })
        .skip(skip)
        .limit(pageSize)
        .lean()
    ]);

    const learnerIds = learners.map((l) => l._id);
    const enrollments = await Enrollment.find({ learnerId: { $in: learnerIds } })
      .populate('courseId', 'title status')
      .select('learnerId courseId enrolledAt')
      .lean();

    const coursesByLearner = new Map();
    for (const enr of enrollments) {
      const lid = String(enr.learnerId);
      if (!coursesByLearner.has(lid)) coursesByLearner.set(lid, []);
      if (enr.courseId) {
        coursesByLearner.get(lid).push({
          _id: enr.courseId._id,
          title: enr.courseId.title,
          status: enr.courseId.status,
          enrolledAt: enr.enrolledAt
        });
      }
    }

    const enrichedLearners = learners.map((l) => {
      const { deletionStatus, ...safeLearner } = l;
      return {
        ...safeLearner,
        accountStatus: deletionStatus === 'pending_deletion' ? 'pending_deletion' : 'active',
        enrolledCourses: coursesByLearner.get(String(l._id)) || []
      };
    });

    return res.status(200).json({
      success: true,
      learners: enrichedLearners,
      pagination: buildPaginationMeta(currentPage, pageSize, totalRecords)
    });
  } catch (error) {
    console.error('Admin getUsers error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load users.' });
  }
};

/**
 * GET /api/admin/courses
 * Returns paginated courses with real instructor, enrollment count, and rating/review stats.
 */
exports.getCourses = async (req, res) => {
  try {
    const { currentPage, pageSize, skip } = parsePagination(req.query);
    const search = (req.query.search || '').trim();
    const statusParam = (req.query.status || '').trim();
    const excludeStatusParam = (req.query.excludeStatus || '').trim();

    const filter = {};
    if (statusParam && statusParam !== 'all') {
      filter.status = statusParam;
    } else if (excludeStatusParam) {
      filter.status = { $ne: excludeStatusParam };
    }
    if (search) {
      filter.$or = [
        { title: { $regex: search, $options: 'i' } },
        { category: { $regex: search, $options: 'i' } },
        { instructorName: { $regex: search, $options: 'i' } }
      ];
    }

    const [totalRecords, courses] = await Promise.all([
      Course.countDocuments(filter),
      Course.find(filter)
        .populate('instructorId', 'applicationId name fullName email avatar')
        .select('title category level status price thumbnail certificate updatedAt createdAt instructorId instructorName')
        .sort({ updatedAt: -1, createdAt: -1 })
        .skip(skip)
        .limit(pageSize)
        .lean()
    ]);

    const courseIds = courses.map((c) => c._id);
    const instructorIds = courses
      .map((c) => c.instructorId?._id)
      .filter(Boolean);

    const [enrollmentCounts, reviewStats, instructorApps] = courseIds.length > 0
      ? await Promise.all([
          Enrollment.aggregate([
            { $match: { courseId: { $in: courseIds } } },
            { $group: { _id: '$courseId', count: { $sum: 1 } } }
          ]),
          CourseReview.aggregate([
            { $match: { courseId: { $in: courseIds } } },
            { $group: { _id: '$courseId', avgRating: { $avg: '$rating' }, reviewCount: { $sum: 1 } } }
          ]),
          instructorIds.length > 0
            ? InstructorApplication.find({ instructorId: { $in: instructorIds } })
                .select('instructorId fullName email avatar designation')
                .lean()
            : Promise.resolve([])
        ])
      : [[], [], []];

    const enrMap = new Map(enrollmentCounts.map((e) => [String(e._id), e.count]));
    const revMap = new Map(reviewStats.map((r) => [String(r._id), { avgRating: r.avgRating, reviewCount: r.reviewCount }]));
    const instAppMap = new Map(instructorApps.map((a) => [String(a.instructorId), a]));

    const enrichedCourses = courses.map((c) => {
      const rev = revMap.get(String(c._id)) || { avgRating: 0, reviewCount: 0 };
      const instApp = c.instructorId?._id ? instAppMap.get(String(c.instructorId._id)) : null;
      const hydratedInstructor = c.instructorId
        ? {
            _id: c.instructorId._id,
            applicationId: instApp?._id || c.instructorId.applicationId || null,
            fullName: instApp?.fullName || c.instructorId.fullName || c.instructorId.name || c.instructorName || '',
            email: instApp?.email || c.instructorId.email || '',
            avatar: instApp?.avatar || c.instructorId.avatar || '',
            designation: instApp?.designation || ''
          }
        : null;
      return {
        ...c,
        instructorId: hydratedInstructor,
        instructorName: hydratedInstructor?.fullName || c.instructorName || '',
        enrollmentCount: enrMap.get(String(c._id)) || 0,
        avgRating: rev.avgRating ? Number(rev.avgRating.toFixed(1)) : 0,
        reviewCount: rev.reviewCount
      };
    });

    return res.status(200).json({
      success: true,
      courses: enrichedCourses,
      pagination: buildPaginationMeta(currentPage, pageSize, totalRecords)
    });
  } catch (error) {
    console.error('Admin getCourses error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load courses.' });
  }
};

/**
 * GET /api/admin/courses/:courseId
 * Read-only course details for a specific course: course, instructor, enrollments, rating distribution, latest 3 reviews, curriculum.
 */
exports.getCourseDetails = async (req, res) => {
  try {
    const mongoose = require('mongoose');
    const { courseId } = req.params;
    const courseObjId = new mongoose.Types.ObjectId(courseId);

    const [course, enrollmentCount, reviewFacet, latestReviews] = await Promise.all([
      Course.findById(courseId)
        .select('-modules.lessons.items.markdownContent -modules.lessons.items.content -modules.lessons.items.bodyMarkdown -modules.lessons.items.quiz.questions -notes -courseAssessments.questions')
        .populate('instructorId', 'applicationId name fullName email avatar designation bio')
        .lean(),
      Enrollment.countDocuments({ courseId }),
      CourseReview.aggregate([
        { $match: { courseId: courseObjId } },
        {
          $group: {
            _id: { $min: [5, { $max: [1, { $round: ['$rating', 0] }] }] },
            count: { $sum: 1 },
            sumRating: { $sum: '$rating' }
          }
        }
      ]),
      CourseReview.find({ courseId })
        .populate('learnerId', 'fullName avatar')
        .sort({ createdAt: -1 })
        .limit(3)
        .lean()
    ]);

    if (!course) {
      return res.status(404).json({ success: false, message: 'Course not found.' });
    }

    const application = course.instructorId?._id
      ? await InstructorApplication.findOne({ instructorId: course.instructorId._id })
          .select('applicationStatus fullName email avatar designation bio')
          .lean()
      : null;

    const distribution = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    let totalReviews = 0;
    let ratingSum = 0;
    for (const row of reviewFacet) {
      const stars = Math.min(5, Math.max(1, Number(row._id) || 1));
      distribution[stars] += row.count;
      totalReviews += row.count;
      ratingSum += row.sumRating;
    }
    const avgRating = totalReviews > 0 ? Number((ratingSum / totalReviews).toFixed(1)) : 0;

    const hydratedCourse = course.instructorId
      ? {
          ...course,
          instructorName: application?.fullName || course.instructorId.fullName || course.instructorId.name || course.instructorName || '',
          instructorId: {
            _id: course.instructorId._id,
            applicationId: course.instructorId.applicationId || application?._id || null,
            fullName: application?.fullName || course.instructorId.fullName || course.instructorId.name || course.instructorName || '',
            email: application?.email || course.instructorId.email || '',
            avatar: application?.avatar || course.instructorId.avatar || '',
            designation: application?.designation || course.instructorId.designation || '',
            bio: application?.bio || course.instructorId.bio || ''
          }
        }
      : course;

    const { normalizeCourseVideosForPreview } = require('./courseController');
    const reqBaseUrl = `${req.headers['x-forwarded-proto'] || req.protocol || 'http'}://${req.headers['x-forwarded-host'] || req.get('host') || 'localhost:5000'}`;
    normalizeCourseVideosForPreview(hydratedCourse, { reqBaseUrl, stripInternalIds: false });
    delete hydratedCourse.thumbnail_public_id;

    const sanitizedLatestReviews = (latestReviews || []).map((rev) => ({
      _id: rev._id,
      rating: rev.rating,
      feedback: rev.feedback || '',
      tags: rev.tags || [],
      createdAt: rev.createdAt,
      learnerName: rev.learnerId?.fullName || 'Learner',
      learnerAvatar: rev.learnerId?.avatar || '',
      learnerId: rev.learnerId ? { fullName: rev.learnerId.fullName || 'Learner', avatar: rev.learnerId.avatar || '' } : null
    }));

    return res.status(200).json({
      success: true,
      course: hydratedCourse,
      instructorApplicationStatus: application ? application.applicationStatus : null,
      enrollmentCount,
      rating: {
        average: avgRating,
        totalReviews,
        distribution
      },
      latestReviews: sanitizedLatestReviews
    });
  } catch (error) {
    console.error('Admin getCourseDetails error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load course details.' });
  }
};

/**
 * GET /api/admin/announcements
 * Returns paginated admin announcements from admin_announcements collection.
 */
exports.getAnnouncements = async (req, res) => {
  try {
    const { currentPage, pageSize, skip } = parsePagination(req.query);
    const [totalRecords, announcements] = await Promise.all([
      AdminAnnouncement.countDocuments({}),
      AdminAnnouncement.find({})
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(pageSize)
        .lean()
    ]);
    return res.status(200).json({
      success: true,
      announcements,
      pagination: buildPaginationMeta(currentPage, pageSize, totalRecords)
    });
  } catch (error) {
    console.error('Admin getAnnouncements error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load announcements.' });
  }
};

const resolveRecipientType = (rawType) => {
  const normalized = String(rawType || 'both').trim().toLowerCase();
  if (normalized === 'learners') {
    return { recipientType: 'learners', audience: 'All Learners' };
  }
  if (normalized === 'instructors') {
    return { recipientType: 'instructors', audience: 'All Instructors' };
  }
  return { recipientType: 'both', audience: 'Both Learners and Instructors' };
};

const syncAnnouncementNotifications = async (announcement, recipientType) => {
  const announcementIdStr = String(announcement._id);
  await Notification.deleteMany({
    announcementId: announcementIdStr,
    type: 'ADMIN_ANNOUNCEMENT'
  });

  const recipientIds = [];
  if (recipientType === 'learners' || recipientType === 'both') {
    const learners = await Learner.find({}).select('_id').lean();
    for (const l of learners) {
      recipientIds.push(l._id);
    }
  }
  if (recipientType === 'instructors' || recipientType === 'both') {
    const instructors = await Instructor.find({ accountStatus: { $ne: 'paused' } })
      .select('_id')
      .lean();
    for (const inst of instructors) {
      recipientIds.push(inst._id);
    }
  }

  if (!recipientIds.length) return;

  const docs = recipientIds.map((recipientId) => ({
    recipientId,
    type: 'ADMIN_ANNOUNCEMENT',
    section: 'notices',
    announcementId: announcementIdStr,
    referenceId: announcementIdStr,
    title: 'New Announcement from UpSkillR',
    message: `The admin has posted a new announcement: "${announcement.title}".`
  }));

  await Notification.insertMany(docs, { ordered: false });
};

/**
 * POST /api/admin/announcements
 * Saves a new admin announcement to admin_announcements collection.
 */
exports.createAnnouncement = async (req, res) => {
  try {
    const { title, message, category, coverImage, recipientType } = req.body;
    if (!title || !title.trim() || !message || !message.trim()) {
      return res.status(400).json({ success: false, message: 'Title and message are required.' });
    }

    const {
      TRENDING_CATEGORIES,
      DEFAULT_UPCOMING_COURSES_COVER,
      validateCoverImageUrl,
      classifyTechCategory
    } = require('../utils/trendingCategoryHelper');

    const cleanTitle = title.trim();
    const cleanMessage = message.trim();
    const explicitCategory = TRENDING_CATEGORIES.find(
      (c) => c !== 'All Updates' && c.toLowerCase() === String(category || '').trim().toLowerCase()
    ) || '';

    const effectiveCategory =
      explicitCategory ||
      classifyTechCategory({
        title: cleanTitle,
        description: cleanMessage,
        explicitCategory: '',
        allowUpcoming: true
      });

    const explicitCover = validateCoverImageUrl(coverImage);
    const resolvedCover =
      explicitCover ||
      (effectiveCategory === 'Upcoming Courses' ? DEFAULT_UPCOMING_COURSES_COVER : '');

    const resolvedRecipient = resolveRecipientType(recipientType);

    const announcement = await AdminAnnouncement.create({
      title: cleanTitle,
      message: cleanMessage,
      category: explicitCategory || (effectiveCategory === 'Upcoming Courses' ? 'Upcoming Courses' : ''),
      coverImage: resolvedCover,
      audience: resolvedRecipient.audience,
      recipientType: resolvedRecipient.recipientType,
      adminName: req.user?.fullName || 'Administrator',
      adminEmail: req.user?.email || ''
    });

    // Notify eligible learners and/or active, unpaused instructors
    syncAnnouncementNotifications(announcement, resolvedRecipient.recipientType).catch((err) =>
      console.warn('Admin announcement notification error:', err.message)
    );

    return res.status(201).json({
      success: true,
      message: 'Announcement published successfully.',
      announcement
    });
  } catch (error) {
    console.error('Admin createAnnouncement error:', error);
    return res.status(500).json({ success: false, message: 'Failed to publish announcement.' });
  }
};

/**
 * PUT /api/admin/announcements/:id
 * Updates an existing admin announcement and synchronizes recipient notifications.
 */
exports.updateAnnouncement = async (req, res) => {
  try {
    const { title, message, category, coverImage, recipientType } = req.body;
    if (!title || !title.trim() || !message || !message.trim()) {
      return res.status(400).json({ success: false, message: 'Title and message are required.' });
    }

    const existing = await AdminAnnouncement.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Announcement not found.' });
    }

    const {
      TRENDING_CATEGORIES,
      DEFAULT_UPCOMING_COURSES_COVER,
      validateCoverImageUrl,
      classifyTechCategory
    } = require('../utils/trendingCategoryHelper');

    const cleanTitle = title.trim();
    const cleanMessage = message.trim();
    const explicitCategory = TRENDING_CATEGORIES.find(
      (c) => c !== 'All Updates' && c.toLowerCase() === String(category || '').trim().toLowerCase()
    ) || '';

    const effectiveCategory =
      explicitCategory ||
      classifyTechCategory({
        title: cleanTitle,
        description: cleanMessage,
        explicitCategory: '',
        allowUpcoming: true
      });

    const explicitCover = validateCoverImageUrl(coverImage);
    const resolvedCover =
      explicitCover ||
      (effectiveCategory === 'Upcoming Courses' ? DEFAULT_UPCOMING_COURSES_COVER : existing.coverImage || '');

    const resolvedRecipient = resolveRecipientType(recipientType || existing.recipientType);

    existing.title = cleanTitle;
    existing.message = cleanMessage;
    existing.category = explicitCategory || (effectiveCategory === 'Upcoming Courses' ? 'Upcoming Courses' : '');
    existing.coverImage = resolvedCover;
    existing.audience = resolvedRecipient.audience;
    existing.recipientType = resolvedRecipient.recipientType;
    await existing.save();

    syncAnnouncementNotifications(existing, resolvedRecipient.recipientType).catch((err) =>
      console.warn('Admin announcement notification sync error:', err.message)
    );

    return res.status(200).json({
      success: true,
      message: 'Announcement updated successfully.',
      announcement: existing
    });
  } catch (error) {
    console.error('Admin updateAnnouncement error:', error);
    return res.status(500).json({ success: false, message: 'Failed to update announcement.' });
  }
};

/**
 * DELETE /api/admin/announcements/:id
 * Permanently deletes an admin announcement and its associated notifications.
 */
exports.deleteAnnouncement = async (req, res) => {
  try {
    const deleted = await AdminAnnouncement.findByIdAndDelete(req.params.id);
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Announcement not found.' });
    }

    await Notification.deleteMany({
      announcementId: String(req.params.id),
      type: 'ADMIN_ANNOUNCEMENT'
    });

    return res.status(200).json({
      success: true,
      message: 'Announcement deleted successfully.'
    });
  } catch (error) {
    console.error('Admin deleteAnnouncement error:', error);
    return res.status(500).json({ success: false, message: 'Failed to delete announcement.' });
  }
};

exports.refreshMarketTrends = async (req, res) => {
  try {
    const { refreshDailyMarketTrends } = require('../services/marketTrendsService');
    const result = await refreshDailyMarketTrends({
      force: true,
      triggeredBy: `admin:${req.user?.id || 'admin'}`
    });
    return res.status(200).json({
      success: true,
      refreshed: Boolean(result.refreshed),
      itemCount: Array.isArray(result.items) ? result.items.length : 0,
      lastSuccessfulRefreshAt: result.lastSuccessfulRefreshAt || null
    });
  } catch (error) {
    console.error('Admin refreshMarketTrends error:', error);
    return res.status(500).json({ success: false, message: 'Failed to refresh market trends.' });
  }
};
