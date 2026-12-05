const AdminAnnouncement = require('../model/AdminAnnouncement');
const Enrolment = require('../model/Enrolment');
const { getMarketTrendsSnapshot } = require('./marketTrendsService');
const {
  TRENDING_CATEGORIES,
  DEFAULT_UPCOMING_COURSES_COVER,
  sanitizePlainText,
  validateCoverImageUrl,
  normalizeTitleForDedup,
  formatShortDate,
  estimateReadTime,
  getInitials,
  makeSlug,
  classifyTechCategory,
  extractTags
} = require('../utils/trendingCategoryHelper');

const MAX_FEED_ITEMS = 8;
const NEW_BADGE_WINDOW_MS = 48 * 60 * 60 * 1000;

const isUpcomingCourseItem = (doc, normalizedItem) => {
  if (normalizedItem?.category === 'Upcoming Courses') return true;
  if (String(doc?.category || '').trim().toLowerCase() === 'upcoming courses') return true;
  if (String(doc?.badge || '').trim().toUpperCase() === 'UPCOMING') return true;
  return false;
};

const GLOBAL_AUDIENCE_VALUES = new Set([
  'all users',
  'all',
  'global',
  'learners',
  'all learners',
  'all_learners'
]);

const COURSE_AUDIENCE_VALUES = new Set([
  'course_audience',
  'course specific',
  'course_specific',
  'enrolled learners',
  'enrolled_learners',
  'course'
]);

const INSTRUCTOR_AUDIENCE_VALUES = new Set([
  'instructor_audience',
  'instructor specific',
  'instructor_specific',
  'instructor learners',
  'instructor_learners',
  'instructor_students'
]);

/**
 * Evaluates whether an authenticated learner belongs to the target audience
 * of an AdminAnnouncement document and whether it is course/instructor targeted.
 * Fails closed on restrictive/unknown audiences.
 */
const evaluateAnnouncementEligibility = (doc, { enrolledCourseIds, enrolledInstructorIds }) => {
  if (!doc) return { eligible: false, isTargeted: false };

  if (doc.status && String(doc.status).toLowerCase() !== 'published') {
    return { eligible: false, isTargeted: false };
  }

  if (doc.expiryDate) {
    const expiry = new Date(doc.expiryDate);
    if (!Number.isNaN(expiry.getTime()) && expiry.getTime() < Date.now()) {
      return { eligible: false, isTargeted: false };
    }
  }

  const rawAudience = String(doc.targetAudience || doc.audience || 'All users')
    .trim()
    .toLowerCase();

  // Check explicit course targeting arrays/IDs regardless of display label
  const targetCourseList = [];
  if (Array.isArray(doc.targetCourseIds)) {
    doc.targetCourseIds.forEach((id) => {
      if (id) targetCourseList.push(String(id));
    });
  }
  if (doc.courseId) targetCourseList.push(String(doc.courseId));
  if (doc.targetCourseId) targetCourseList.push(String(doc.targetCourseId));

  if (targetCourseList.length > 0 || COURSE_AUDIENCE_VALUES.has(rawAudience)) {
    if (targetCourseList.length === 0) return { eligible: false, isTargeted: false };
    const matched = targetCourseList.some((cid) => enrolledCourseIds.has(cid));
    return { eligible: matched, isTargeted: matched };
  }

  // Check explicit instructor targeting IDs
  const targetInstructorId = doc.targetInstructorId || doc.instructorId;
  if (targetInstructorId || INSTRUCTOR_AUDIENCE_VALUES.has(rawAudience)) {
    if (!targetInstructorId) return { eligible: false, isTargeted: false };
    const matched = enrolledInstructorIds.has(String(targetInstructorId));
    return { eligible: matched, isTargeted: matched };
  }

  // Global / All-learner audience
  if (GLOBAL_AUDIENCE_VALUES.has(rawAudience)) {
    return { eligible: true, isTargeted: false };
  }

  // Deny instructors-only or unknown targeted audience labels
  return { eligible: false, isTargeted: false };
};

const isLearnerEligibleForAnnouncement = (doc, ctx) =>
  evaluateAnnouncementEligibility(doc, ctx).eligible;

/**
 * Normalizes an eligible AdminAnnouncement document into the card/details response shape,
 * deliberately omitting sensitive/internal fields such as adminEmail and targeting IDs.
 */
const normalizeAdminAnnouncement = (doc, nowMs = Date.now()) => {
  const effectiveDate = new Date(doc.publishedAt || doc.createdAt || nowMs);
  const effectiveIso = Number.isNaN(effectiveDate.getTime())
    ? new Date(nowMs).toISOString()
    : effectiveDate.toISOString();

  const title = sanitizePlainText(doc.title, 200) || 'Platform Announcement';
  const fullMessage = sanitizePlainText(doc.message, 5000);
  const shortDesc = sanitizePlainText(doc.message, 220);

  const explicitTags = Array.isArray(doc.tags) ? doc.tags : [];
  const category = classifyTechCategory({
    title,
    description: fullMessage,
    tags: explicitTags,
    explicitCategory: doc.category,
    allowUpcoming: true
  });

  const tags = extractTags({
    explicitTags,
    title,
    description: fullMessage,
    category,
    maxTags: 4
  });

  const publisherName = sanitizePlainText(doc.adminName, 80) || 'UpSkillR Admin';
  const ageMs = nowMs - effectiveDate.getTime();
  let badge = doc.badge || null;
  if (!badge) {
    if (category === 'Upcoming Courses') badge = 'UPCOMING';
    else if (ageMs <= NEW_BADGE_WINDOW_MS) badge = 'NEW';
  }

  const idStr = String(doc._id || '');
  const slug = sanitizePlainText(doc.slug, 90) || makeSlug(title, idStr.slice(-6));

  const explicitCover = validateCoverImageUrl(doc.coverImage);
  const coverImage =
    explicitCover || (category === 'Upcoming Courses' ? DEFAULT_UPCOMING_COURSES_COVER : null);

  return {
    id: `admin-${idStr}`,
    slug,
    sourceType: 'admin_announcement',
    title,
    description: shortDesc,
    category,
    badge,
    upcomingDate: doc.upcomingDate || (category === 'Upcoming Courses' ? 'Coming Soon' : null),
    readTime: estimateReadTime(fullMessage),
    publishDate: effectiveIso,
    formattedDate: formatShortDate(effectiveIso),
    coverImage,
    tags,
    publisherName,
    publisherAvatarInitials: getInitials(publisherName, 'UA'),
    publisherRole: 'UpSkillR Official Announcement',
    sourceUrl: null,
    isPinned: Boolean(doc.isPinned),
    content: {
      intro: fullMessage,
      sections: Array.isArray(doc.content?.sections) ? doc.content.sections : [],
      keyTakeaways: Array.isArray(doc.content?.keyTakeaways) ? doc.content.keyTakeaways : []
    }
  };
};

/**
 * Builds the personalized Trending in Tech feed for the authenticated learner (max 8 items)
 * using the strict display priority order for the default 'All Updates' feed:
 *   1. Upcoming Courses announcements (from admin_announcements, newest first, regardless of date vs market trends)
 *   2. Fresh Market Trends (from the daily scheduled news snapshot)
 *   3. Other eligible Admin Announcements (filling any remaining slots up to 8)
 */
const getLearnerTrendingFeed = async (learnerId) => {
  const nowMs = Date.now();

  const [enrolments, adminDocs, marketSnapshot] = await Promise.all([
    Enrolment.find({ learnerId })
      .select('courseId')
      .populate('courseId', 'instructorId')
      .lean(),
    AdminAnnouncement.find({})
      .sort({ publishedAt: -1, createdAt: -1 })
      .limit(50)
      .lean(),
    getMarketTrendsSnapshot()
  ]);

  const enrolledCourseIds = new Set();
  const enrolledInstructorIds = new Set();

  for (const enr of enrolments) {
    if (!enr || !enr.courseId) continue;
    if (typeof enr.courseId === 'object') {
      if (enr.courseId._id) enrolledCourseIds.add(String(enr.courseId._id));
      if (enr.courseId.instructorId) enrolledInstructorIds.add(String(enr.courseId.instructorId));
    } else {
      enrolledCourseIds.add(String(enr.courseId));
    }
  }

  const upcomingEntries = [];
  const otherAdminEntries = [];

  for (const doc of adminDocs) {
    const { eligible, isTargeted } = evaluateAnnouncementEligibility(doc, {
      enrolledCourseIds,
      enrolledInstructorIds
    });
    if (!eligible) continue;

    const effectiveMs = new Date(doc.publishedAt || doc.createdAt || nowMs).getTime();
    const safeMs = Number.isNaN(effectiveMs) ? nowMs : effectiveMs;
    const normalized = normalizeAdminAnnouncement(doc, nowMs);

    const entry = {
      item: normalized,
      isPinned: Boolean(doc.isPinned),
      isTargeted,
      effectiveMs: safeMs
    };

    if (isUpcomingCourseItem(doc, normalized)) {
      upcomingEntries.push(entry);
    } else {
      otherAdminEntries.push(entry);
    }
  }

  // Tier 1: Upcoming Courses announcements sorted strictly newest first
  upcomingEntries.sort((a, b) => b.effectiveMs - a.effectiveMs);

  // Tier 3: Other Admin Announcements sorted by pinned, learner targeting, then newest first
  otherAdminEntries.sort((a, b) => {
    if (a.isPinned !== b.isPinned) return (b.isPinned ? 1 : 0) - (a.isPinned ? 1 : 0);
    if (a.isTargeted !== b.isTargeted) return (b.isTargeted ? 1 : 0) - (a.isTargeted ? 1 : 0);
    return b.effectiveMs - a.effectiveMs;
  });

  const availableMarketItems = Array.isArray(marketSnapshot?.items) ? marketSnapshot.items : [];

  const combinedItems = [];
  const seenTitles = new Set();
  let upcomingCount = 0;
  let marketTrendCount = 0;
  let otherAdminCount = 0;

  const pushUnique = (item, counterCallback) => {
    if (combinedItems.length >= MAX_FEED_ITEMS) return false;
    if (!item || !item.title) return false;
    const titleKey = normalizeTitleForDedup(item.title);
    if (!titleKey || seenTitles.has(titleKey)) return false;
    seenTitles.add(titleKey);
    combinedItems.push(item);
    counterCallback();
    return true;
  };

  // 1. Highest Priority: Upcoming Courses announcements (up to 8)
  for (const entry of upcomingEntries) {
    if (combinedItems.length >= MAX_FEED_ITEMS) break;
    pushUnique(entry.item, () => {
      upcomingCount += 1;
    });
  }

  // 2. Second Priority: Fresh Market Trends (fills remaining slots up to 8)
  for (const marketItem of availableMarketItems) {
    if (combinedItems.length >= MAX_FEED_ITEMS) break;
    pushUnique(marketItem, () => {
      marketTrendCount += 1;
    });
  }

  // 3. Third Priority: Other eligible Admin Announcements (fills any remaining space up to 8)
  for (const entry of otherAdminEntries) {
    if (combinedItems.length >= MAX_FEED_ITEMS) break;
    pushUnique(entry.item, () => {
      otherAdminCount += 1;
    });
  }

  const categoryCounts = { 'All Updates': combinedItems.length };
  for (const cat of TRENDING_CATEGORIES) {
    if (cat !== 'All Updates') {
      categoryCounts[cat] = combinedItems.filter((item) => item.category === cat).length;
    }
  }

  return {
    items: combinedItems,
    categories: TRENDING_CATEGORIES,
    categoryCounts,
    meta: {
      upcomingCourseCount: upcomingCount,
      marketTrendCount,
      otherAdminCount,
      adminCount: upcomingCount + otherAdminCount,
      totalCount: combinedItems.length,
      lastMarketRefreshAt: marketSnapshot?.lastSuccessfulRefreshAt || null
    }
  };
};

module.exports = {
  MAX_FEED_ITEMS,
  isUpcomingCourseItem,
  evaluateAnnouncementEligibility,
  isLearnerEligibleForAnnouncement,
  normalizeAdminAnnouncement,
  getLearnerTrendingFeed
};
