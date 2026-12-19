const crypto = require('crypto');
const { Learner } = require('../model/User');
const Enrolment = require('../model/Enrolment');
const PointTransaction = require('../model/PointTransaction');
const CourseReview = require('../model/CourseReview');
const Certificate = require('../model/Certificate');
const { issueCourseCertificate } = require('../services/certificateService');

// ─── Platform URL validation regexes ───
const PLATFORM_REGEXES = {
  github: /^https:\/\/(www\.)?github\.com\/[A-Za-z0-9_.-]+\/?$/,
  linkedin: /^https:\/\/(www\.)?linkedin\.com\/in\/[A-Za-z0-9_.-]+\/?$/,
  leetcode: /^https:\/\/(www\.)?leetcode\.com\/u\/[A-Za-z0-9_.-]+\/?$/,
  instagram: /^https:\/\/(www\.)?instagram\.com\/[A-Za-z0-9_.-]+\/?$/,
  facebook: /^https:\/\/(www\.)?facebook\.com\/[A-Za-z0-9_.-]+\/?$/,
  codeforces: /^https:\/\/(www\.)?codeforces\.com\/profile\/[A-Za-z0-9_.-]+\/?$/,
  geeksforgeeks: /^https:\/\/(www\.|auth\.)?geeksforgeeks\.org\/profile\/[A-Za-z0-9_.-]+\/?$/,
  hackerrank: /^https:\/\/(www\.)?hackerrank\.com\/(profile\/)?[A-Za-z0-9_.-]+\/?$/
};

const PLATFORM_LABELS = {
  github: 'GitHub', linkedin: 'LinkedIn', leetcode: 'LeetCode',
  instagram: 'Instagram', facebook: 'Facebook', codeforces: 'Codeforces',
  geeksforgeeks: 'GeeksforGeeks', hackerrank: 'HackerRank'
};

// ─── Helper: Date string & consecutive/same day helpers (Timezone Aware, default Asia/Kolkata) ───
const {
  getLocalDateString,
  isConsecutiveDay: tzConsecutiveDay,
  isSameDay: tzSameDay,
  awardDailyLoginPoint
} = require('../services/pointsService');

const getDateString = (date = new Date(), timeZone = 'Asia/Kolkata') => {
  return getLocalDateString(date, timeZone);
};

// ─── Helper: build full social links object from learner doc ───
const buildSocialLinks = (learner) => ({
  github: learner.socialLinks?.github || '',
  linkedin: learner.socialLinks?.linkedin || '',
  leetcode: learner.socialLinks?.leetcode || '',
  instagram: learner.socialLinks?.instagram || '',
  facebook: learner.socialLinks?.facebook || '',
  codeforces: learner.socialLinks?.codeforces || '',
  geeksforgeeks: learner.socialLinks?.geeksforgeeks || '',
  hackerrank: learner.socialLinks?.hackerrank || ''
});

// ─── Helper: are two dates consecutive calendar days ───
const isConsecutiveDay = (lastDate, currentDate = new Date(), timeZone = 'Asia/Kolkata') => {
  return tzConsecutiveDay(lastDate, currentDate, timeZone);
};

// ─── Helper: are two dates the same calendar day ───
const isSameDay = (d1, d2 = new Date(), timeZone = 'Asia/Kolkata') => {
  return tzSameDay(d1, d2, timeZone);
};
exports.isSameDay = isSameDay;
exports.isConsecutiveDay = isConsecutiveDay;

// ─── Helper: process daily login streak (+1 point) ───
const processDailyLoginStreak = async (learner, timeZone = 'Asia/Kolkata') => {
  if (!learner || learner.role !== 'learner') return learner;
  const tz = timeZone || learner.timezone || 'Asia/Kolkata';
  const res = await awardDailyLoginPoint(learner._id, tz);
  if (res.awarded) {
    learner.points = (learner.points || 0) + 1;
    learner.currentStreak = res.currentStreak;
    learner.longestStreak = res.longestStreak;
    learner.lastCheckInDate = new Date();
  }
  return learner;
};
exports.processDailyLoginStreak = processDailyLoginStreak;

// ─── 30-Day Username Change Restriction Helpers ───
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

const getUsernameEligibility = (learner) => {
  if (!learner || !learner.username) {
    return { canChange: true, daysRemaining: 0, nextEligibleDate: null };
  }
  // Only enforce the 30-day cooldown after a voluntary username change;
  // auto-generated initial usernames leave usernameLastChangedAt null so learners can customize once.
  const lastChanged = learner.usernameLastChangedAt;
  if (!lastChanged) {
    return { canChange: true, daysRemaining: 0, nextEligibleDate: null };
  }
  const diff = Date.now() - new Date(lastChanged).getTime();
  if (diff >= THIRTY_DAYS_MS) {
    return { canChange: true, daysRemaining: 0, nextEligibleDate: null };
  }
  const daysRemaining = Math.max(1, Math.ceil((THIRTY_DAYS_MS - diff) / (1000 * 60 * 60 * 24)));
  const nextEligibleDate = new Date(new Date(lastChanged).getTime() + THIRTY_DAYS_MS);
  return { canChange: false, daysRemaining, nextEligibleDate };
};

// ─── 1. GET /api/learners/me — Profile + Stats ───
// Idempotent read: Never creates transactions or alters streaks on passive profile fetch
async function buildLearnerProfileAndStats(learnerId) {
  const { syncLearnerPoints } = require('../services/pointsService');
  const { evaluateAllBadges, getLearnerBadgeProgress } = require('../services/badgeService');

  const [learner, enrolments, verifiedPoints] = await Promise.all([
    Learner.findById(learnerId).select('-password -verificationOtp -otpExpiresAt -otpAttempts -otpChallengeId -resetPasswordOtp -resetPasswordExpires -resetPasswordAttempts -deleteAccountOtp -deleteAccountOtpExpires -deleteAccountAuthToken').lean(),
    Enrolment.find({ learnerId }).select('status progressPercentage completedLessons').lean(),
    syncLearnerPoints(learnerId)
  ]);

  if (!learner) return null;

  const coursesEnrolled = enrolments.length;
  const coursesCompleted = enrolments.filter(
    e => e.status === 'completed' || (e.progressPercentage && e.progressPercentage >= 100)
  ).length;
  const modulesCompleted = enrolments.reduce(
    (sum, e) => sum + (e.completedLessons ? e.completedLessons.length : 0), 0
  );
  const checkedInToday = isSameDay(learner.lastCheckInDate);
  learner.points = verifiedPoints;

  // Evaluate badges ONCE and reuse computed counts for badge progress formatting
  const badgeEval = await evaluateAllBadges(learner);
  const badgeData = await getLearnerBadgeProgress(
    learner,
    badgeEval.completedCoursesCount,
    badgeEval.perfectionistQuizzesCount
  );

  return {
    user: {
      id: learner._id,
      _id: learner._id,
      fullName: learner.fullName,
      email: learner.email,
      username: learner.username || '',
      avatar: learner.avatar || '',
      bio: learner.bio || '',
      learningGoal: learner.learningGoal || '',
      learningInterests: learner.learningInterests || [],
      socialLinks: buildSocialLinks(learner),
      education: learner.education || [],
      experience: learner.experience || [],
      points: learner.points || 0,
      currentStreak: learner.currentStreak || 0,
      longestStreak: learner.longestStreak || 0,
      lastCheckInDate: learner.lastCheckInDate,
      usernameLastChangedAt: learner.usernameLastChangedAt || learner.createdAt || null,
      usernameEligibility: getUsernameEligibility(learner),
      badges: badgeData.badges,
      streakBadges: badgeData.streakBadges,
      knowledgeSeekerBadges: badgeData.knowledgeSeekerBadges,
      perfectionistBadges: badgeData.perfectionistBadges
    },
    stats: {
      totalPoints: learner.points || 0,
      currentStreak: learner.currentStreak || 0,
      longestStreak: learner.longestStreak || 0,
      coursesEnrolled,
      coursesCompleted,
      modulesCompleted,
      checkedInToday,
      badgesEarned: badgeData.stats.totalBadgesEarned,
      streakBadgesUnlocked: badgeData.stats.streakBadgesUnlocked,
      totalStreakBadges: badgeData.stats.totalStreakBadges,
      knowledgeSeekerBadgesUnlocked: badgeData.stats.knowledgeSeekerBadgesUnlocked,
      totalKnowledgeSeekerBadges: badgeData.stats.totalKnowledgeSeekerBadges,
      perfectionistBadgesUnlocked: badgeData.stats.perfectionistBadgesUnlocked,
      totalPerfectionistBadges: badgeData.stats.totalPerfectionistBadges,
      perfectionistQuizzesCount: badgeData.stats.perfectionistQuizzesCount
    }
  };
}
exports.buildLearnerProfileAndStats = buildLearnerProfileAndStats;

exports.getLearnerProfileAndStats = async (req, res) => {
  try {
    const payload = await buildLearnerProfileAndStats(req.user.id);
    if (!payload) return res.status(404).json({ success: false, message: 'Learner not found' });

    return res.status(200).json({
      success: true,
      ...payload
    });
  } catch (error) {
    console.error('Error fetching learner profile and stats:', error);
    return res.status(500).json({ success: false, message: 'Server error while fetching learner stats' });
  }
};

// ─── Aggregated Learner Dashboard Summary (Combines profile/stats, enrolments, trending, weekly challenge, notifications) ───
exports.getLearnerDashboardSummary = async (req, res) => {
  try {
    const learnerId = req.user.id;
    const { buildLearnerEnrolmentsPayload } = require('./courseController');
    const { getLearnerTrendingFeed } = require('../services/trendingFeedService');
    const { buildLearnerWeeklyChallengePayload } = require('./adminContestController');
    const Notification = require('../model/Notification');

    const [profilePayload, enrolmentsPayload, trendingFeed, weeklyChallenge, notifications, unreadNotificationsCount] = await Promise.all([
      buildLearnerProfileAndStats(learnerId),
      buildLearnerEnrolmentsPayload(learnerId),
      getLearnerTrendingFeed(learnerId),
      buildLearnerWeeklyChallengePayload(learnerId),
      Notification.find({ recipientId: learnerId })
        .select('_id courseId section type title message link referenceId isRead readAt createdAt')
        .sort({ isRead: 1, createdAt: -1 })
        .limit(30)
        .lean(),
      Notification.countDocuments({ recipientId: learnerId, isRead: false })
    ]);

    if (!profilePayload) {
      return res.status(404).json({ success: false, message: 'Learner not found' });
    }

    return res.status(200).json({
      success: true,
      user: profilePayload.user,
      stats: profilePayload.stats,
      enrolments: enrolmentsPayload.enrolments,
      trending: {
        items: trendingFeed.items,
        categories: trendingFeed.categories,
        categoryCounts: trendingFeed.categoryCounts,
        meta: trendingFeed.meta
      },
      weeklyChallenge,
      notifications: {
        unreadCount: unreadNotificationsCount,
        notifications
      }
    });
  } catch (error) {
    console.error('getLearnerDashboardSummary error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load learner dashboard summary.' });
  }
};

// ─── 2. Check Username Availability ───
exports.checkUsernameAvailability = async (req, res) => {
  try {
    const rawUsername = req.query.username || '';
    const cleanUsername = rawUsername.replace(/^@/, '').trim().toLowerCase();
    if (!cleanUsername) {
      return res.status(400).json({ success: false, available: false, message: 'Username is required' });
    }
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(cleanUsername)) {
      return res.status(400).json({
        success: false, available: false,
        message: 'Username must be 3-20 characters long and contain only letters, numbers, and underscores.'
      });
    }
    const existing = await Learner.findOne({ username: cleanUsername, _id: { $ne: req.user.id } }).select('_id').lean();
    if (existing) {
      return res.status(200).json({ success: true, available: false, message: 'Username is already taken by another learner.' });
    }
    return res.status(200).json({ success: true, available: true, username: cleanUsername, message: 'Username is available!' });
  } catch (error) {
    console.error('Check username error:', error);
    return res.status(500).json({ success: false, message: 'Server error while checking username' });
  }
};

// ─── 3. Update Username with 30-Day Restriction ───
exports.updateUsername = async (req, res) => {
  try {
    const learnerId = req.user.id;
    const rawUsername = req.body.username || '';
    const cleanUsername = rawUsername.replace(/^@/, '').trim().toLowerCase();

    if (!cleanUsername) {
      return res.status(400).json({ success: false, message: 'Username is required' });
    }

    if (!/^[a-zA-Z0-9_]{3,20}$/.test(cleanUsername)) {
      return res.status(400).json({
        success: false,
        message: 'Username must be 3-20 characters long and contain only letters, numbers, and underscores.'
      });
    }

    const learner = await Learner.findById(learnerId);
    if (!learner) return res.status(404).json({ success: false, message: 'Learner not found' });

    if (learner.username === cleanUsername) {
      return res.status(400).json({ success: false, message: 'New username must be different from current username.' });
    }

    // ─── 30-Day Restriction Enforcement ───
    if (learner.username && learner.usernameLastChangedAt) {
      const timeSince = Date.now() - new Date(learner.usernameLastChangedAt).getTime();
      if (timeSince < THIRTY_DAYS_MS) {
        const daysRemaining = Math.max(1, Math.ceil((THIRTY_DAYS_MS - timeSince) / (1000 * 60 * 60 * 24)));
        return res.status(403).json({
          success: false,
          message: `Username can only be changed once every 30 days. You can change your username again in ${daysRemaining} day${daysRemaining === 1 ? "" : "s"}.`,
          daysRemaining,
          nextEligibleDate: new Date(new Date(learner.usernameLastChangedAt).getTime() + THIRTY_DAYS_MS)
        });
      }
    }

    // Check uniqueness across learners
    const existing = await Learner.findOne({ username: cleanUsername, _id: { $ne: learnerId } });
    if (existing) {
      return res.status(400).json({ success: false, message: 'Username is already taken by another learner.' });
    }

    learner.username = cleanUsername;
    learner.usernameLastChangedAt = new Date();
    await learner.save();

    const eligibility = getUsernameEligibility(learner);

    return res.status(200).json({
      success: true,
      message: 'Username updated successfully!',
      username: cleanUsername,
      usernameLastChangedAt: learner.usernameLastChangedAt,
      usernameEligibility: eligibility,
      user: learner
    });
  } catch (error) {
    console.error('Update username error:', error);
    if (error.code === 11000) return res.status(400).json({ success: false, message: 'Username is already taken.' });
    return res.status(500).json({ success: false, message: 'Failed to update username' });
  }
};

// ─── 4. PATCH /api/learners/me — Update Profile (bio, goal, interests, education, experience, socialLinks) ───
exports.updateLearnerProfile = async (req, res) => {
  try {
    const learnerId = req.user.id;
    const { fullName, bio, learningGoal, learningInterests, username, socialLinks, education, experience } = req.body;

    const learner = await Learner.findById(learnerId);
    if (!learner) return res.status(404).json({ success: false, message: 'Learner not found' });

    // ─── Basic fields ───
    if (fullName && fullName.trim()) learner.fullName = fullName.trim();

    // Security: Username editing is strictly restricted to the dedicated 30-day updateUsername endpoint
    if (username !== undefined && username !== null) {
      const cleanUsername = username.replace(/^@/, '').trim().toLowerCase();
      if (cleanUsername && cleanUsername !== learner.username) {
        return res.status(400).json({
          success: false,
          message: 'Username cannot be modified through general profile editing. Please use the dedicated Edit Username feature subject to the 30-day restriction.'
        });
      }
    }

    if (bio !== undefined) learner.bio = bio.trim().slice(0, 300);
    if (learningGoal !== undefined) learner.learningGoal = learningGoal.trim();
    if (Array.isArray(learningInterests)) {
      learner.learningInterests = learningInterests.map(i => i.trim()).filter(Boolean);
    }

    // ─── Social / Developer Profile Links (all 8 platforms) ───
    if (socialLinks !== undefined && socialLinks !== null) {
      if (!learner.socialLinks) learner.socialLinks = {};
      for (const platform of Object.keys(PLATFORM_REGEXES)) {
        if (socialLinks[platform] !== undefined) {
          const val = typeof socialLinks[platform] === 'string' ? socialLinks[platform].trim() : '';
          if (val) {
            if (!PLATFORM_REGEXES[platform].test(val)) {
              return res.status(400).json({
                success: false,
                message: `Please enter a valid ${PLATFORM_LABELS[platform]} profile URL.`
              });
            }
            learner.socialLinks[platform] = val;
          } else {
            learner.socialLinks[platform] = '';
          }
        }
      }
    }

    // ─── Education ───
    if (education !== undefined) {
      if (!Array.isArray(education)) {
        return res.status(400).json({ success: false, message: 'Education must be an array.' });
      }
      learner.education = education
        .map(edu => ({
          institution: (edu.institution || '').trim(),
          degree: (edu.degree || '').trim(),
          fieldOfStudy: (edu.fieldOfStudy || '').trim(),
          startDate: (edu.startDate || '').trim(),
          endDate: edu.current ? '' : (edu.endDate || '').trim(),
          current: Boolean(edu.current),
          description: (edu.description || '').trim().slice(0, 500)
        }))
        .filter(edu => edu.institution && edu.degree);
    }

    // ─── Experience ───
    if (experience !== undefined) {
      if (!Array.isArray(experience)) {
        return res.status(400).json({ success: false, message: 'Experience must be an array.' });
      }
      learner.experience = experience
        .map(exp => ({
          role: (exp.role || '').trim(),
          company: (exp.company || '').trim(),
          employmentType: (exp.employmentType || '').trim(),
          startDate: (exp.startDate || '').trim(),
          endDate: exp.current ? '' : (exp.endDate || '').trim(),
          current: Boolean(exp.current),
          location: (exp.location || '').trim(),
          description: (exp.description || '').trim().slice(0, 500)
        }))
        .filter(exp => exp.role && exp.company);
    }

    await learner.save();

    return res.status(200).json({
      success: true,
      message: 'Profile updated successfully!',
      user: {
        id: learner._id,
        _id: learner._id,
        fullName: learner.fullName,
        email: learner.email,
        username: learner.username || '',
        avatar: learner.avatar || '',
        bio: learner.bio || '',
        learningGoal: learner.learningGoal || '',
        learningInterests: learner.learningInterests || [],
        socialLinks: buildSocialLinks(learner),
        education: learner.education || [],
        experience: learner.experience || [],
        points: learner.points || 0,
        currentStreak: learner.currentStreak || 0,
        longestStreak: learner.longestStreak || 0,
        lastCheckInDate: learner.lastCheckInDate
      }
    });
  } catch (error) {
    console.error('Update learner profile error:', error);
    if (error.code === 11000) return res.status(400).json({ success: false, message: 'Username is already taken.' });
    return res.status(500).json({ success: false, message: 'Server error updating profile' });
  }
};

// ─── 5. Daily Check-in / Login Streak ───
exports.performDailyCheckin = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'learner') {
      return res.status(403).json({ success: false, message: 'Access denied. Daily streak check-in is restricted to learners only.' });
    }
    const learnerId = req.user.id;
    let learner = await Learner.findById(learnerId);
    if (!learner || learner.role !== 'learner') {
      return res.status(404).json({ success: false, message: 'Learner record not found.' });
    }

    const tz = req.headers['x-timezone'] || req.body?.timezone || learner.timezone || 'Asia/Kolkata';
    const rewardRes = await awardDailyLoginPoint(learner._id, tz);
    const refreshed = await Learner.findById(learnerId);

    return res.status(200).json({
      success: true,
      message: rewardRes.awarded ? '🎉 Daily login streak +1 point awarded!' : 'Already recorded today!',
      checkedInToday: true,
      points: refreshed?.points ?? learner.points ?? 0,
      currentStreak: refreshed?.currentStreak ?? learner.currentStreak ?? 0,
      longestStreak: refreshed?.longestStreak ?? learner.longestStreak ?? 0
    });
  } catch (error) {
    console.error('Daily check-in error:', error);
    return res.status(500).json({ success: false, message: 'Server error performing check-in' });
  }
};

// ─── 6. Get Points & Streak ───
exports.getPoints = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'learner') {
      return res.status(403).json({ success: false, message: 'Access denied. Points are restricted to learners only.' });
    }
    const learner = await Learner.findById(req.user.id).select('points currentStreak longestStreak lastCheckInDate timezone role').lean();
    if (!learner || learner.role !== 'learner') {
      return res.status(404).json({ success: false, message: 'Learner record not found.' });
    }
    const tz = req.headers['x-timezone'] || learner.timezone || 'Asia/Kolkata';
    return res.status(200).json({
      success: true,
      points: learner.points || 0,
      currentStreak: learner.currentStreak || 0,
      longestStreak: learner.longestStreak || 0,
      checkedInToday: isSameDay(learner.lastCheckInDate, new Date(), tz)
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to fetch points' });
  }
};

// ─── 7. Get Point History ───
exports.getPointHistory = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'learner') {
      return res.status(403).json({ success: false, message: 'Access denied. Point history is restricted to learners only.' });
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const skip = (page - 1) * limit;

    const filter = { learnerId: req.user.id };
    const { syncLearnerPoints } = require('../services/pointsService');
    const [totalCount, transactions, totalPoints] = await Promise.all([
      PointTransaction.countDocuments(filter),
      PointTransaction.find(filter)
        .select('_id points type activityType referenceId description createdAt')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      syncLearnerPoints(req.user.id)
    ]);

    return res.status(200).json({
      success: true,
      totalPoints,
      pagination: {
        page,
        limit,
        total: totalCount,
        totalPages: Math.ceil(totalCount / limit) || 1
      },
      transactions: transactions.map(t => ({
        _id: t._id,
        points: t.points,
        type: t.type,
        activityType: t.activityType || (t.type ? t.type.toLowerCase() : 'activity'),
        referenceId: t.referenceId,
        description: t.description,
        createdAt: t.createdAt
      }))
    });
  } catch (error) {
    console.error('Error fetching point history:', error);
    return res.status(500).json({ success: false, message: 'Failed to fetch point history' });
  }
};

const { resolveInstructorMap, extractInstructorId } = require('../utils/instructorResolver');

// ─── 8. GET /api/learners/me/reviews — Learner's own reviews ───
exports.getLearnerReviews = async (req, res) => {
  try {
    const learnerId = req.user.id;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const hasPagination = req.query.page !== undefined || req.query.limit !== undefined;
    const limit = hasPagination ? Math.min(Math.max(1, parseInt(req.query.limit, 10) || 20), 100) : 100;
    const skip = (page - 1) * limit;

    const [reviews, totalCount] = await Promise.all([
      CourseReview.find({ learnerId })
        .populate('courseId', 'title thumbnail category instructorId instructorName')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      hasPagination ? CourseReview.countDocuments({ learnerId }) : Promise.resolve(null)
    ]);

    const instructorMap = await resolveInstructorMap(reviews.map(r => r.courseId?.instructorId));

    const formatted = reviews.map(r => {
      const instKey = extractInstructorId(r.courseId?.instructorId);
      const resolvedInst = instKey ? instructorMap.get(instKey) : null;
      return {
        _id: r._id,
        courseId: r.courseId?._id || r.courseId,
        courseTitle: r.courseId?.title || 'Course',
        courseThumbnail: r.courseId?.thumbnail || '',
        category: r.courseId?.category || 'General',
        instructorName: resolvedInst?.fullName || r.courseId?.instructorName || 'UpSkillr Instructor',
        rating: r.rating,
        feedback: r.feedback,
        tags: r.tags || [],
        createdAt: r.createdAt,
        updatedAt: r.updatedAt
      };
    });

    const total = totalCount !== null ? totalCount : formatted.length;
    return res.status(200).json({
      success: true,
      count: total,
      reviews: formatted,
      pagination: {
        currentPage: page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit))
      }
    });
  } catch (error) {
    console.error('Error fetching learner reviews:', error);
    return res.status(500).json({ success: false, message: 'Failed to fetch your reviews.' });
  }
};

// ─── 9. GET /api/learners/me/activity — Heatmap data from LearnerActivity & PointTransaction ───
exports.getLearnerActivity = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'learner') {
      return res.status(403).json({ success: false, message: 'Access denied. Learner role required.' });
    }
    const learnerId = req.user.id;
    const timeZone = req.headers['x-timezone'] || req.user.timezone || 'Asia/Kolkata';
    const { syncLearnerActivities } = require('../services/activityService');
    const { getLocalDateString } = require('../services/pointsService');
    const LearnerActivity = require('../model/LearnerActivity');
    const PointTransaction = require('../model/PointTransaction');

    // Auto-sync historical activities safely
    await syncLearnerActivities(learnerId);

    const now = new Date();
    const oneYearAgo = new Date(now);
    oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
    oneYearAgo.setDate(oneYearAgo.getDate() - 7);

    // Fetch activities and point transactions
    const [activities, transactions] = await Promise.all([
      LearnerActivity.find({
        learnerId,
        createdAt: { $gte: oneYearAgo }
      }).select('activityType title description moduleTitle lessonTitle courseTitle createdAt').sort({ createdAt: 1 }).lean(),
      PointTransaction.find({
        learnerId,
        createdAt: { $gte: oneYearAgo }
      }).select('type description createdAt').sort({ createdAt: 1 }).lean()
    ]);

    // Group by YYYY-MM-DD in the user's timezone
    const activityMap = {};

    const getDayBucket = (dateStr) => {
      if (!activityMap[dateStr]) {
        activityMap[dateStr] = {
          date: dateStr,
          count: 0,
          breakdown: {
            dailyLogin: 0,
            lessonCompleted: 0,
            moduleCompleted: 0,
            courseCompleted: 0,
            quizCompleted: 0,
            badgeUnlocked: 0,
            certificateEarned: 0
          },
          pointsEarned: {
            dailyLogin: 0,
            module: 0,
            course: 0,
            total: 0
          },
          descriptions: [],
          activities: []
        };
      }
      return activityMap[dateStr];
    };

    // 1. Process LearnerActivity entries
    for (const act of activities) {
      const dateStr = getLocalDateString(act.createdAt, timeZone);
      const bucket = getDayBucket(dateStr);
      const actType = (act.activityType || '').toLowerCase();

      if (actType === 'daily_login' || actType === 'login' || actType === 'daily_checkin') {
        if (!bucket.breakdown.dailyLogin) {
          bucket.breakdown.dailyLogin = 1;
          bucket.pointsEarned.dailyLogin = 1;
          bucket.count += 1;
          bucket.activities.push('LOGIN');
          bucket.descriptions.push(act.description || 'Daily Login (+1 point)');
        }
      } else if (actType === 'lesson_completed' || actType === 'video_completed') {
        bucket.breakdown.lessonCompleted += 1;
        bucket.count += 1;
        bucket.activities.push('LESSON_COMPLETED');
        bucket.descriptions.push(act.description || `Lesson Completed: ${act.lessonTitle || 'Lesson'}`);
      } else if (actType === 'module_completed') {
        bucket.breakdown.moduleCompleted += 1;
        bucket.pointsEarned.module += 5;
        bucket.count += 1;
        bucket.activities.push('MODULE_COMPLETED');
        bucket.descriptions.push(act.description || `Module Completed: ${act.moduleTitle || 'Module'} (+5 points)`);
      } else if (actType === 'course_completed') {
        bucket.breakdown.courseCompleted += 1;
        bucket.pointsEarned.course += 25;
        bucket.count += 1;
        bucket.activities.push('COURSE_COMPLETED');
        bucket.descriptions.push(act.description || `Course Completed: ${act.courseTitle || 'Course'} (+25 points)`);
      } else if (actType === 'quiz_attempted' || actType === 'quiz_retaken') {
        bucket.breakdown.quizCompleted += 1;
        bucket.count += 1;
        bucket.activities.push(actType === 'quiz_retaken' ? 'QUIZ_RETAKEN' : 'QUIZ_ATTEMPT');
        bucket.descriptions.push(act.description || `Quiz Completed: ${act.lessonTitle || 'Quiz'}`);
      } else if (actType === 'badge_unlocked') {
        bucket.breakdown.badgeUnlocked += 1;
        bucket.count += 1;
        bucket.activities.push('BADGE_UNLOCKED');
        bucket.descriptions.push(act.description || `Badge Unlocked: ${act.title}`);
      } else if (actType === 'certificate_earned') {
        bucket.breakdown.certificateEarned += 1;
        bucket.count += 1;
        bucket.activities.push('CERTIFICATE_EARNED');
        bucket.descriptions.push(act.description || `Certificate Earned: ${act.courseTitle || 'Certificate'}`);
      } else {
        bucket.count += 1;
        bucket.activities.push(act.activityType);
        if (act.description) bucket.descriptions.push(act.description);
      }
    }

    // 2. Process PointTransaction entries (catch any legacy transactions not in LearnerActivity)
    for (const tx of transactions) {
      const dateStr = getLocalDateString(tx.createdAt, timeZone);
      const bucket = getDayBucket(dateStr);
      const txType = (tx.type || '').toUpperCase();

      if (txType.includes('LOGIN') || txType.includes('CHECKIN')) {
        if (!bucket.breakdown.dailyLogin) {
          bucket.breakdown.dailyLogin = 1;
          bucket.pointsEarned.dailyLogin = 1;
          bucket.count += 1;
          bucket.activities.push('LOGIN');
          bucket.descriptions.push(tx.description || 'Daily Login (+1 point)');
        }
      } else if (txType.includes('MODULE')) {
        if (bucket.breakdown.moduleCompleted === 0) {
          bucket.breakdown.moduleCompleted += 1;
          bucket.pointsEarned.module += 5;
          bucket.count += 1;
          bucket.activities.push('MODULE_COMPLETED');
          bucket.descriptions.push(tx.description || 'Module Completed (+5 points)');
        }
      } else if (txType.includes('COURSE')) {
        if (bucket.breakdown.courseCompleted === 0) {
          bucket.breakdown.courseCompleted += 1;
          bucket.pointsEarned.course += 25;
          bucket.count += 1;
          bucket.activities.push('COURSE_COMPLETED');
          bucket.descriptions.push(tx.description || 'Course Completed (+25 points)');
        }
      }
    }

    // 3. Finalize total points for each bucket
    for (const dateStr of Object.keys(activityMap)) {
      const b = activityMap[dateStr];
      b.pointsEarned.total = b.pointsEarned.dailyLogin + b.pointsEarned.module + b.pointsEarned.course;
    }

    const activityData = Object.values(activityMap).sort((a, b) => a.date.localeCompare(b.date));
    return res.status(200).json({ success: true, activity: activityData });
  } catch (error) {
    console.error('Error fetching activity heatmap data:', error);
    return res.status(500).json({ success: false, message: 'Failed to fetch activity data.' });
  }
};

// ─── 9b. GET /api/learners/me/recent-activities — Paginated recent learning activities ───
exports.getRecentActivities = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'learner') {
      return res.status(403).json({ success: false, message: 'Access denied. Learner role required.' });
    }

    const learnerId = req.user.id;
    const { syncLearnerActivities } = require('../services/activityService');
    const LearnerActivity = require('../model/LearnerActivity');

    // Auto-sync historical activities on first load or in background
    await syncLearnerActivities(learnerId);

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(50, Math.max(1, parseInt(req.query.limit || req.query.pageSize, 10) || 5));
    const skip = (page - 1) * pageSize;

    const [totalActivities, activities] = await Promise.all([
      LearnerActivity.countDocuments({ learnerId }),
      LearnerActivity.find({ learnerId })
        .select('_id activityType title description courseId courseTitle moduleId moduleTitle lessonId lessonTitle points referenceId metadata createdAt')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(pageSize)
        .lean()
    ]);
    const totalPages = Math.ceil(totalActivities / pageSize) || 1;

    return res.status(200).json({
      success: true,
      activities: activities.map((a) => ({
        _id: a._id,
        activityType: a.activityType,
        title: a.title,
        description: a.description,
        courseId: a.courseId,
        courseTitle: a.courseTitle,
        moduleId: a.moduleId,
        moduleTitle: a.moduleTitle,
        lessonId: a.lessonId,
        lessonTitle: a.lessonTitle,
        points: a.points,
        referenceId: a.referenceId,
        metadata: a.metadata,
        createdAt: a.createdAt
      })),
      pagination: {
        currentPage: page,
        pageSize,
        totalActivities,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1
      }
    });
  } catch (error) {
    console.error('Error fetching recent activities:', error);
    return res.status(500).json({ success: false, message: 'Failed to fetch recent activities.' });
  }
};

// ─── 10. GET /api/learners/me/certificates — Verified persistent course certificates ───
exports.getLearnerCertificates = async (req, res) => {
  try {
    const { buildLearnerCertificatesPayload } = require('../utils/courseCertificate');
    const certificates = await buildLearnerCertificatesPayload({
      Certificate,
      Enrolment,
      issueCourseCertificate,
      learnerId: req.user.id,
      learnerUser: req.user
    });

    return res.status(200).json({ success: true, count: certificates.length, certificates });
  } catch (error) {
    console.error('Error fetching certificates:', error);
    return res.status(500).json({ success: false, message: 'Failed to fetch certificates.' });
  }
};


const Bookmark = require('../model/Bookmark');
const Course = require('../model/Course');

// ─── 11. Bookmarks Endpoints ───
exports.getLearnerBookmarks = async (req, res) => {
  try {
    const learnerId = req.user.id;
    const bookmarks = await Bookmark.find({ learnerId }).sort({ createdAt: -1 });
    return res.status(200).json({ success: true, count: bookmarks.length, bookmarks });
  } catch (err) {
    console.error('Error fetching bookmarks:', err);
    return res.status(500).json({ success: false, message: 'Failed to fetch bookmarks.' });
  }
};

exports.addOrToggleBookmark = async (req, res) => {
  try {
    const learnerId = req.user.id;
    const { courseId, resourceId = null, resourceType = 'course', title, courseTitle, courseThumbnail, category, url } = req.body;

    if (!courseId) {
      return res.status(400).json({ success: false, message: 'courseId is required.' });
    }

    // Check if exists
    const query = {
      learnerId,
      courseId,
      resourceType: resourceType || 'course',
      resourceId: resourceId || null
    };

    const existing = await Bookmark.findOne(query);
    if (existing) {
      // Toggle off: remove
      await Bookmark.findByIdAndDelete(existing._id);
      return res.status(200).json({ success: true, action: 'removed', isBookmarked: false, message: 'Bookmark removed.' });
    }

    // If title or thumbnail missing, lookup course
    let resolvedTitle = title;
    let resolvedCourseTitle = courseTitle;
    let resolvedThumb = courseThumbnail;
    let resolvedCategory = category;

    if (!resolvedTitle || !resolvedThumb) {
      const course = await Course.findById(courseId);
      if (course) {
        resolvedCourseTitle = resolvedCourseTitle || course.title;
        resolvedTitle = resolvedTitle || course.title;
        resolvedThumb = resolvedThumb || course.thumbnail;
        resolvedCategory = resolvedCategory || course.category;
      }
    }

    const bookmark = await Bookmark.create({
      learnerId,
      courseId,
      resourceId: resourceId || null,
      resourceType: resourceType || 'course',
      title: resolvedTitle || 'Bookmarked Resource',
      courseTitle: resolvedCourseTitle || resolvedTitle || 'Course',
      courseThumbnail: resolvedThumb || '',
      category: resolvedCategory || 'General',
      url: url || `/courses/${courseId}`
    });

    return res.status(201).json({ success: true, action: 'added', isBookmarked: true, bookmark, message: 'Bookmark added.' });
  } catch (err) {
    console.error('Error saving bookmark:', err);
    return res.status(500).json({ success: false, message: 'Failed to save bookmark.' });
  }
};

exports.deleteLearnerBookmark = async (req, res) => {
  try {
    const learnerId = req.user.id;
    const { id } = req.params;
    const { courseId, resourceId, resourceType } = req.query;

    if (id) {
      await Bookmark.findOneAndDelete({ _id: id, learnerId });
    } else if (courseId) {
      const q = { learnerId, courseId };
      if (resourceType) q.resourceType = resourceType;
      if (resourceId) q.resourceId = resourceId;
      await Bookmark.findOneAndDelete(q);
    } else {
      return res.status(400).json({ success: false, message: 'Bookmark ID or courseId is required.' });
    }

    return res.status(200).json({ success: true, message: 'Bookmark removed successfully.' });
  } catch (err) {
    console.error('Error deleting bookmark:', err);
    return res.status(500).json({ success: false, message: 'Failed to remove bookmark.' });
  }
};

// ─── 12. Record Course Activity / Access ───
exports.recordCourseAccess = async (req, res) => {
  try {
    const learnerId = req.user.id;
    const courseId = req.params.courseId || req.body.courseId;
    const { moduleId, lessonId, itemId, videoTime } = req.body;

    if (!courseId) {
      return res.status(400).json({ success: false, message: 'courseId is required.' });
    }

    const enrolment = await Enrolment.findOne({ learnerId, courseId });
    if (enrolment) {
      enrolment.lastAccessedAt = new Date();
      if (moduleId !== undefined && moduleId !== null) {
        enrolment.lastAccessedModuleId = moduleId;
      }
      if (lessonId !== undefined && lessonId !== null) {
        enrolment.lastAccessedLessonId = lessonId;
      }
      if (itemId !== undefined && itemId !== null) {
        enrolment.lastAccessedItemId = itemId;
      }
      if (moduleId !== undefined && moduleId !== null && (lessonId !== undefined || itemId !== undefined)) {
        if (!enrolment.lastAccessedByModule) enrolment.lastAccessedByModule = new Map();
        const modKey = String(moduleId);
        const existingModPos = enrolment.lastAccessedByModule.get(modKey) || {};
        enrolment.lastAccessedByModule.set(modKey, {
          lessonId: lessonId !== undefined && lessonId !== null ? lessonId : (existingModPos.lessonId ?? null),
          itemId: itemId !== undefined && itemId !== null ? itemId : (existingModPos.itemId ?? null),
          updatedAt: new Date()
        });
      }
      if (lessonId && videoTime !== undefined && videoTime !== null) {
        if (!enrolment.videoProgress) enrolment.videoProgress = new Map();
        enrolment.videoProgress.set(String(lessonId), Number(videoTime));
      }
      await enrolment.save();
    }

    return res.status(200).json({
      success: true,
      message: 'Course access updated.',
      lastAccessedModuleId: enrolment?.lastAccessedModuleId,
      lastAccessedLessonId: enrolment?.lastAccessedLessonId,
      lastAccessedItemId: enrolment?.lastAccessedItemId
    });
  } catch (err) {
    console.error('Error recording course access:', err);
    return res.status(500).json({ success: false, message: 'Failed to record access.' });
  }
};


// ─── 13. Secure Permanent Account Deletion (Email OTP Only — Learners Only) ───
const {
  generateSecureOtp,
  hashDeleteOtp,
  hashToken,
  checkDeleteOtpRateLimit,
  recordDeleteOtpAttempt,
  sendDeletionOtpEmail,
  executePermanentDeletion
} = require('../services/accountDeletionService');

/**
 * Step 2: Request Account Deletion OTP
 * POST /api/learners/me/delete-account/send-otp
 */
exports.requestDeleteAccountOtp = async (req, res) => {
  try {
    if (req.user.role !== 'learner') {
      return res.status(403).json({
        success: false,
        message: 'Account deletion via this endpoint is only permitted for learner accounts.'
      });
    }

    const learnerId = req.user.id;
    const learner = await Learner.findById(learnerId).select('+password +deleteAccountOtp +deleteAccountOtpExpires +deleteAccountOtpAttempts +deleteAccountOtpCooldown +deleteAccountOtpPurpose +deleteAccountAuthToken +deleteAccountAuthExpires +deleteAccountAuthUsed +deletionStatus');
    if (!learner) {
      return res.status(404).json({ success: false, message: 'Learner account not found.' });
    }

    if (learner.deletionStatus === 'pending_deletion') {
      return res.status(400).json({
        success: false,
        message: 'This account is currently pending permanent deletion.'
      });
    }

    const clientIp = req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown';
    const rateLimitCheck = checkDeleteOtpRateLimit(clientIp, learner.email, req);
    if (rateLimitCheck.limited) {
      return res.status(429).json({
        success: false,
        message: rateLimitCheck.message,
        retryAfter: rateLimitCheck.retryAfter
      });
    }

    // Check 60-second cooldown
    if (learner.deleteAccountOtpCooldown && new Date(learner.deleteAccountOtpCooldown) > new Date()) {
      const remainingSec = Math.ceil((new Date(learner.deleteAccountOtpCooldown).getTime() - Date.now()) / 1000);
      return res.status(429).json({
        success: false,
        message: `Please wait ${remainingSec}s before requesting a new code.`,
        remainingSec,
        cooldownSeconds: remainingSec
      });
    }

    // Invalidate previous OTP and previous deletion authorization
    const otp = generateSecureOtp();
    const hashedOtp = hashDeleteOtp(otp, learner._id);

    learner.deleteAccountOtp = hashedOtp;
    learner.deleteAccountOtpExpires = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes expiration
    learner.deleteAccountOtpAttempts = 0;
    learner.deleteAccountOtpCooldown = new Date(Date.now() + 60 * 1000); // 60 seconds cooldown
    learner.deleteAccountOtpPurpose = 'ACCOUNT_DELETION';
    learner.deleteAccountAuthToken = null;
    learner.deleteAccountAuthExpires = null;
    learner.deleteAccountAuthUsed = false;
    await learner.save();

    recordDeleteOtpAttempt(clientIp, learner.email);

    const emailDelivered = await sendDeletionOtpEmail(learner.email, otp, learner.fullName);

    const isDev = process.env.NODE_ENV !== 'production';
    const responsePayload = {
      success: true,
      message: emailDelivered
        ? `A 6-digit verification code has been sent to ${learner.email}.`
        : `Email delivery failed (SMTP auth error: check EMAIL_PASS in Backend/.env). In development, your OTP code is: ${otp}`,
      email: learner.email,
      emailDelivered,
      cooldownSeconds: 60,
      expiresInSeconds: 300
    };

    if (!emailDelivered || isDev) {
      responsePayload.devOtp = otp;
    }

    return res.status(200).json(responsePayload);
  } catch (err) {
    console.error('requestDeleteAccountOtp error:', err);
    return res.status(500).json({ success: false, message: 'Server error sending verification code.' });
  }
};

/**
 * Backward compatibility alias for legacy client calls
 */
exports.verifyDeleteAccountPassword = exports.requestDeleteAccountOtp;

/**
 * Step 2 (Resend): Resend Account Deletion OTP
 * POST /api/learners/me/delete-account/resend-otp
 */
exports.resendDeleteAccountOtp = async (req, res) => {
  try {
    if (req.user.role !== 'learner') {
      return res.status(403).json({
        success: false,
        message: 'Account deletion via this endpoint is only permitted for learner accounts.'
      });
    }

    const learnerId = req.user.id;
    const learner = await Learner.findById(learnerId).select('+password +deleteAccountOtp +deleteAccountOtpExpires +deleteAccountOtpAttempts +deleteAccountOtpCooldown +deleteAccountOtpPurpose +deleteAccountAuthToken +deleteAccountAuthExpires +deleteAccountAuthUsed +deletionStatus');
    if (!learner) {
      return res.status(404).json({ success: false, message: 'Learner account not found.' });
    }

    if (learner.deletionStatus === 'pending_deletion') {
      return res.status(400).json({
        success: false,
        message: 'This account is currently pending permanent deletion.'
      });
    }

    const clientIp = req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown';
    const rateLimitCheck = checkDeleteOtpRateLimit(clientIp, learner.email, req);
    if (rateLimitCheck.limited) {
      return res.status(429).json({
        success: false,
        message: rateLimitCheck.message,
        retryAfter: rateLimitCheck.retryAfter
      });
    }

    if (learner.deleteAccountOtpCooldown && new Date(learner.deleteAccountOtpCooldown) > new Date()) {
      const remainingSec = Math.ceil((new Date(learner.deleteAccountOtpCooldown).getTime() - Date.now()) / 1000);
      return res.status(429).json({
        success: false,
        message: `Please wait ${remainingSec}s before requesting a new code.`,
        remainingSec,
        cooldownSeconds: remainingSec
      });
    }

    const otp = generateSecureOtp();
    const hashedOtp = hashDeleteOtp(otp, learner._id);

    learner.deleteAccountOtp = hashedOtp;
    learner.deleteAccountOtpExpires = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes expiration
    learner.deleteAccountOtpAttempts = 0;
    learner.deleteAccountOtpCooldown = new Date(Date.now() + 60 * 1000); // 60 seconds cooldown
    learner.deleteAccountOtpPurpose = 'ACCOUNT_DELETION';
    learner.deleteAccountAuthToken = null;
    learner.deleteAccountAuthExpires = null;
    learner.deleteAccountAuthUsed = false;
    await learner.save();

    recordDeleteOtpAttempt(clientIp, learner.email);

    const emailDelivered = await sendDeletionOtpEmail(learner.email, otp, learner.fullName);

    const isDev = process.env.NODE_ENV !== 'production';
    const responsePayload = {
      success: true,
      message: emailDelivered
        ? `A fresh 6-digit verification code has been sent to ${learner.email}.`
        : `Email delivery failed (SMTP auth error: check EMAIL_PASS in Backend/.env). In development, your OTP code is: ${otp}`,
      email: learner.email,
      emailDelivered,
      cooldownSeconds: 60,
      expiresInSeconds: 300
    };

    if (!emailDelivered || isDev) {
      responsePayload.devOtp = otp;
    }

    return res.status(200).json(responsePayload);
  } catch (err) {
    console.error('resendDeleteAccountOtp error:', err);
    return res.status(500).json({ success: false, message: 'Server error resending verification code.' });
  }
};

/**
 * Step 3: Verify Deletion OTP
 * POST /api/learners/me/delete-account/verify-otp
 * Validates OTP and issues a single-use deletion authorization token
 */
exports.verifyDeleteAccountOtp = async (req, res) => {
  try {
    if (req.user.role !== 'learner') {
      return res.status(403).json({
        success: false,
        message: 'Account deletion via this endpoint is only permitted for learner accounts.'
      });
    }

    const learnerId = req.user.id;
    const { otp } = req.body;

    if (!otp || String(otp).trim().length !== 6) {
      return res.status(400).json({ success: false, message: 'Please enter the 6-digit verification code.' });
    }

    const learner = await Learner.findById(learnerId).select('+deleteAccountOtp +deleteAccountOtpExpires +deleteAccountOtpAttempts +deleteAccountOtpCooldown +deleteAccountOtpPurpose +deleteAccountAuthToken +deleteAccountAuthExpires +deleteAccountAuthUsed +deletionStatus');
    if (!learner) {
      return res.status(404).json({ success: false, message: 'Learner account not found.' });
    }

    if (!learner.deleteAccountOtp || !learner.deleteAccountOtpExpires) {
      return res.status(400).json({
        success: false,
        message: 'No active verification code found. Please request a verification code.'
      });
    }

    if (new Date() > new Date(learner.deleteAccountOtpExpires)) {
      return res.status(400).json({
        success: false,
        message: 'Verification code has expired. Please request a new code.'
      });
    }

    if (learner.deleteAccountOtpAttempts >= 5) {
      return res.status(429).json({
        success: false,
        message: 'Maximum verification attempts (5) exceeded. Please request a new verification code.'
      });
    }

    const incomingHash = hashDeleteOtp(otp, learner._id);
    if (incomingHash !== learner.deleteAccountOtp) {
      learner.deleteAccountOtpAttempts = (learner.deleteAccountOtpAttempts || 0) + 1;
      await learner.save();
      const remaining = 5 - learner.deleteAccountOtpAttempts;
      return res.status(400).json({
        success: false,
        message: `Incorrect verification code. ${remaining > 0 ? `${remaining} attempt(s) remaining.` : 'Code locked. Please request a new code.'}`,
        attemptsRemaining: Math.max(0, remaining)
      });
    }

    // OTP Verified! Issue single-use short-lived deletion authorization token
    const rawDeletionToken = crypto.randomBytes(32).toString('hex');
    const hashedDeletionToken = hashToken(rawDeletionToken);

    learner.deleteAccountAuthToken = hashedDeletionToken;
    learner.deleteAccountAuthExpires = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes validity
    learner.deleteAccountAuthUsed = false;

    // Invalidate consumed OTP
    learner.deleteAccountOtp = null;
    learner.deleteAccountOtpExpires = null;
    learner.deleteAccountOtpAttempts = 0;
    learner.deleteAccountOtpCooldown = null;
    await learner.save();

    return res.status(200).json({
      success: true,
      message: 'Verification code confirmed. Proceed to final confirmation.',
      deletionToken: rawDeletionToken
    });
  } catch (err) {
    console.error('verifyDeleteAccountOtp error:', err);
    return res.status(500).json({ success: false, message: 'Server error verifying code.' });
  }
};

/**
 * Step 4: Final Permanent Deletion Confirmation
 * POST /api/learners/me/delete-account/confirm
 */
exports.confirmDeleteAccount = async (req, res) => {
  try {
    if (req.user.role !== 'learner') {
      return res.status(403).json({
        success: false,
        message: 'Account deletion via this endpoint is only permitted for learner accounts.'
      });
    }

    const learnerId = req.user.id;
    const { deletionToken } = req.body;

    if (!deletionToken || typeof deletionToken !== 'string') {
      return res.status(400).json({
        success: false,
        message: 'Deletion authorization token is required.'
      });
    }

    const learner = await Learner.findById(learnerId).select('+deleteAccountAuthToken +deleteAccountAuthExpires +deleteAccountAuthUsed +deletionStatus');
    if (!learner) {
      return res.status(404).json({ success: false, message: 'Learner account not found.' });
    }

    if (!learner.deleteAccountAuthToken || !learner.deleteAccountAuthExpires) {
      return res.status(400).json({
        success: false,
        message: 'No active deletion authorization found. Please restart the deletion process.'
      });
    }

    if (learner.deleteAccountAuthUsed) {
      return res.status(400).json({
        success: false,
        message: 'This deletion authorization has already been used. Please restart the deletion process.'
      });
    }

    if (new Date() > new Date(learner.deleteAccountAuthExpires)) {
      return res.status(400).json({
        success: false,
        message: 'Deletion authorization has expired. Please restart the deletion process.'
      });
    }

    const incomingTokenHash = hashToken(deletionToken);
    if (incomingTokenHash !== learner.deleteAccountAuthToken) {
      return res.status(400).json({
        success: false,
        message: 'Invalid deletion authorization token.'
      });
    }

    // Atomically claim the single-use deletion token and transition to pending_deletion
    // to prevent duplicate/concurrent deletion races
    const claimedLearner = await Learner.findOneAndUpdate(
      {
        _id: learnerId,
        deleteAccountAuthToken: incomingTokenHash,
        deleteAccountAuthUsed: false,
        deleteAccountAuthExpires: { $gt: new Date() },
        deletionStatus: { $ne: 'pending_deletion' }
      },
      {
        $set: {
          deleteAccountAuthUsed: true,
          deletionStatus: 'pending_deletion'
        }
      },
      { new: true }
    );

    if (!claimedLearner) {
      return res.status(409).json({
        success: false,
        message: 'Account deletion is already in progress or this deletion token has already been used.'
      });
    }

    // Invalidate authentication cookies & disable caching immediately once deletion is claimed
    const { clearAuthCookies } = require('../utils/authCookie');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    clearAuthCookies(res);

    // Execute durable permanent deletion workflow
    const result = await executePermanentDeletion(learnerId, claimedLearner.email, claimedLearner.authProvider);

    return res.status(200).json({
      success: true,
      message: 'Your UpSkillR account has been permanently deleted.',
      jobId: result.jobId
    });
  } catch (err) {
    console.error('confirmDeleteAccount error:', err);
    return res.status(500).json({
      success: false,
      message: 'Permanent account deletion could not be completed at this time. Any pending cleanup has been recorded.',
      ...(err?.jobId ? { jobId: err.jobId } : {})
    });
  }
};

// ─── 14. GET /api/learners/me/milestones — Verified Learning Milestones ───
exports.getLearnerMilestones = async (req, res) => {
  try {
    const learnerId = req.user.id;
    const [learner, completedEnrolments, allEnrolments, firstModuleTx] = await Promise.all([
      Learner.findById(learnerId).select('role badges points currentStreak longestStreak createdAt lastCheckInDate').lean(),
      Enrolment.find({
        learnerId,
        $or: [{ status: 'completed' }, { progressPercentage: { $gte: 100 } }]
      }).select('completedAt lastAccessedAt').sort({ completedAt: 1, lastAccessedAt: 1 }).lean(),
      Enrolment.find({ learnerId }).select('completedLessons enrolledAt').lean(),
      PointTransaction.findOne({
        learnerId,
        type: { $in: ['MODULE_COMPLETION', 'module_completion'] }
      }).select('createdAt').sort({ createdAt: 1 }).lean()
    ]);
    if (!learner) return res.status(404).json({ success: false, message: 'Learner not found' });

    const coursesCompletedCount = completedEnrolments.length;

    let totalModulesCompleted = 0;
    allEnrolments.forEach(e => {
      totalModulesCompleted += (e.completedLessons || []).length;
    });

    const longestStreak = Math.max(learner.longestStreak || 0, learner.currentStreak || 0);
    const currentStreak = learner.currentStreak || 0;

    const milestones = [
      {
        id: 'first_course',
        title: 'First Course Completed',
        description: 'Complete your first full course on UpSkillR',
        category: 'course',
        target: 1,
        current: coursesCompletedCount,
        earned: coursesCompletedCount >= 1,
        achievedAt: coursesCompletedCount >= 1 ? (completedEnrolments[0]?.completedAt || completedEnrolments[0]?.lastAccessedAt || null) : null
      },
      {
        id: 'first_module',
        title: 'First Module Completed',
        description: 'Finish all lessons in any course module',
        category: 'module',
        target: 1,
        current: totalModulesCompleted,
        earned: totalModulesCompleted >= 1,
        achievedAt: totalModulesCompleted >= 1 ? (firstModuleTx?.createdAt || allEnrolments[0]?.enrolledAt || null) : null
      },
      {
        id: 'streak_3',
        title: '3-Day Learning Streak',
        description: 'Learn 3 consecutive days without missing a check-in',
        category: 'streak',
        target: 3,
        current: Math.min(longestStreak, 3),
        earned: longestStreak >= 3,
        achievedAt: longestStreak >= 3 ? (learner.lastCheckInDate || null) : null
      },
      {
        id: 'streak_7',
        title: '7-Day Learning Streak',
        description: 'Build a consistent habit of 7 consecutive learning days',
        category: 'streak',
        target: 7,
        current: Math.min(longestStreak, 7),
        earned: longestStreak >= 7,
        achievedAt: longestStreak >= 7 ? (learner.lastCheckInDate || null) : null
      },
      {
        id: 'streak_30',
        title: '30-Day Learning Streak',
        description: 'Achieve the master tier of 30 consecutive active days',
        category: 'streak',
        target: 30,
        current: Math.min(longestStreak, 30),
        earned: longestStreak >= 30,
        achievedAt: longestStreak >= 30 ? (learner.lastCheckInDate || null) : null
      },
      {
        id: 'courses_5',
        title: '5 Courses Completed',
        description: 'Demonstrate broad expertise by completing 5 full courses',
        category: 'course',
        target: 5,
        current: coursesCompletedCount,
        earned: coursesCompletedCount >= 5,
        achievedAt: coursesCompletedCount >= 5 ? (completedEnrolments[4]?.completedAt || null) : null
      },
      {
        id: 'courses_10',
        title: '10 Courses Completed',
        description: 'Join the top elite tier by completing 10 full courses',
        category: 'course',
        target: 10,
        current: coursesCompletedCount,
        earned: coursesCompletedCount >= 10,
        achievedAt: coursesCompletedCount >= 10 ? (completedEnrolments[9]?.completedAt || null) : null
      }
    ];

    const earnedCount = milestones.filter(m => m.earned).length;

    // Evaluate badges once and pass precomputed counts into badge progress
    const { evaluateAllBadges, getLearnerBadgeProgress } = require('../services/badgeService');
    const badgeEval = await evaluateAllBadges(learner);
    const badgeData = await getLearnerBadgeProgress(
      learner,
      badgeEval.completedCoursesCount,
      badgeEval.perfectionistQuizzesCount
    );

    return res.status(200).json({
      success: true,
      earnedCount,
      totalCount: milestones.length,
      milestones,
      badges: badgeData.badges,
      earnedBadges: badgeData.earnedBadges,
      badgesInProgress: badgeData.badgesInProgress,
      streakBadges: badgeData.streakBadges,
      knowledgeSeekerBadges: badgeData.knowledgeSeekerBadges,
      perfectionistBadges: badgeData.perfectionistBadges,
      stats: {
        coursesCompleted: coursesCompletedCount,
        modulesCompleted: totalModulesCompleted,
        currentStreak,
        longestStreak,
        points: learner.points || 0,
        badgesEarned: badgeData.stats.totalBadgesEarned,
        streakBadgesUnlocked: badgeData.stats.streakBadgesUnlocked,
        totalStreakBadges: badgeData.stats.totalStreakBadges,
        knowledgeSeekerBadgesUnlocked: badgeData.stats.knowledgeSeekerBadgesUnlocked,
        totalKnowledgeSeekerBadges: badgeData.stats.totalKnowledgeSeekerBadges,
        perfectionistBadgesUnlocked: badgeData.stats.perfectionistBadgesUnlocked,
        totalPerfectionistBadges: badgeData.stats.totalPerfectionistBadges,
        perfectionistQuizzesCount: badgeData.stats.perfectionistQuizzesCount
      }
    });
  } catch (error) {
    console.error('Error fetching learner milestones:', error);
    return res.status(500).json({ success: false, message: 'Failed to fetch milestones.' });
  }
};

/**
 * ─── 15. GET /api/learners/me/badges — Dedicated Learning Streak, Knowledge Seeker & Perfectionist Badges ───
 */
exports.getLearnerBadges = async (req, res) => {
  try {
    const learnerId = req.user.id;
    const learner = await Learner.findById(learnerId).select('role badges currentStreak longestStreak').lean();
    if (!learner) {
      return res.status(404).json({ success: false, message: 'Learner not found' });
    }

    const { evaluateAllBadges, getLearnerBadgeProgress } = require('../services/badgeService');
    const badgeEval = await evaluateAllBadges(learner);
    const result = await getLearnerBadgeProgress(
      learner,
      badgeEval.completedCoursesCount,
      badgeEval.perfectionistQuizzesCount
    );

    return res.status(200).json({
      success: true,
      badges: result.badges,
      earnedBadges: result.earnedBadges,
      badgesInProgress: result.badgesInProgress,
      streakBadges: result.streakBadges,
      knowledgeSeekerBadges: result.knowledgeSeekerBadges,
      perfectionistBadges: result.perfectionistBadges,
      stats: result.stats
    });
  } catch (error) {
    console.error('Error fetching learner badges:', error);
    return res.status(500).json({ success: false, message: 'Failed to fetch badges.' });
  }
};

/**
 * ─── 16. GET /api/learners/me/trending — Hybrid Admin Announcements & Market Trends Feed ───
 */
exports.getLearnerTrending = async (req, res) => {
  try {
    const learnerId = req.user.id;
    const { getLearnerTrendingFeed } = require('../services/trendingFeedService');
    const feed = await getLearnerTrendingFeed(learnerId);

    return res.status(200).json({
      success: true,
      items: feed.items,
      categories: feed.categories,
      categoryCounts: feed.categoryCounts,
      meta: feed.meta
    });
  } catch (error) {
    console.error('Error fetching learner trending feed:', error);
    return res.status(500).json({ success: false, message: 'Failed to load trending updates.' });
  }
};