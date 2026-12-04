const Instructor = require('../model/Instructor');
const InstructorApplication = require('../model/InstructorApplication');
const Course = require('../model/Course');
const Enrolment = require('../model/Enrolment');
const InactivityConfig = require('../model/InactivityConfig');
const AdminActivity = require('../model/AdminActivity');
const { sendInactivityWarningEmail } = require('./emailService');

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const WARNING_2_AFTER_DAYS = 10;
const PAUSE_AFTER_WARNING_2_DAYS = 5;
let schedulerHandle = null;
let isCheckRunning = false;

/**
 * Computes total threshold days from { months, days } (1 month = 30 days, capped at 365 days).
 */
const computeTotalThresholdDays = (months = 0, days = 30) => {
  const m = Math.max(0, Math.min(12, Number(months) || 0));
  const d = Math.max(0, Math.min(365, Number(days) || 0));
  return Math.min(365, m * 30 + d);
};

exports.computeTotalThresholdDays = computeTotalThresholdDays;

/**
 * Fetches or initializes the persistent InactivityConfig document.
 */
exports.getInactivityThreshold = async () => {
  let config = await InactivityConfig.findOne({ key: 'default' }).lean();
  if (!config) {
    config = await InactivityConfig.create({ key: 'default', months: 0, days: 30 });
    config = config.toObject();
  }
  const totalDays = Math.max(1, computeTotalThresholdDays(config.months, config.days));
  return {
    months: config.months || 0,
    days: config.days || 0,
    totalDays,
    updatedAt: config.updatedAt
  };
};

/**
 * Records course-content activity for an instructor and resets inactivity warnings.
 * Only resets if the instructor is not paused.
 */
exports.recordInstructorContentActivity = async (instructorId, courseId = null) => {
  try {
    if (!instructorId) return;
    const instructor = await Instructor.findById(instructorId).select('accountStatus inactivityMonitoring');
    if (!instructor || instructor.accountStatus === 'paused') return;

    // If courseId is provided, verify it is not completed
    if (courseId) {
      const course = await Course.findById(courseId).select('status state').lean();
      if (course && (course.status === 'completed' || course.state === 'completed')) {
        return;
      }
    }

    const now = new Date();
    await Instructor.updateOne(
      { _id: instructorId, accountStatus: { $ne: 'paused' } },
      {
        $set: {
          lastContentActivityAt: now,
          'inactivityMonitoring.warningsSent': 0,
          'inactivityMonitoring.warning1SentAt': null,
          'inactivityMonitoring.warning2SentAt': null,
          'inactivityMonitoring.scheduledPauseAt': null,
          'inactivityMonitoring.lastWarningAt': null,
          'inactivityMonitoring.status': 'active'
        }
      }
    );
  } catch (err) {
    console.warn('[INACTIVITY] recordInstructorContentActivity warning:', err.message);
  }
};

/**
 * Computes eligible ongoing enrolled courses and latest content activity per instructor.
 */
exports.computeInstructorInactivitySnapshots = async (thresholdDays) => {
  const approvedApps = await InstructorApplication.find({ applicationStatus: 'approved' })
    .select('instructorId approvedAt')
    .lean();
  const approvedIds = approvedApps.map((a) => a.instructorId).filter(Boolean);
  if (approvedIds.length === 0) return [];

  const instructors = await Instructor.find({
    _id: { $in: approvedIds }
  })
    .select('fullName email avatar accountStatus lastContentActivityAt inactivityMonitoring approvedAt createdAt')
    .lean();

  // Fetch all ongoing (draft or published, NOT completed) courses for approved instructors
  const ongoingCourses = await Course.find({
    instructorId: { $in: approvedIds },
    status: { $in: ['draft', 'published'] },
    state: { $ne: 'completed' }
  })
    .select('_id instructorId updatedAt createdAt status')
    .lean();

  const ongoingCourseIds = ongoingCourses.map((c) => c._id);
  const enrolCounts = ongoingCourseIds.length > 0
    ? await Enrolment.aggregate([
      { $match: { courseId: { $in: ongoingCourseIds } } },
      { $group: { _id: '$courseId', count: { $sum: 1 } } }
    ])
    : [];
  const enrolledCourseSet = new Set(enrolCounts.filter((e) => e.count >= 1).map((e) => String(e._id)));

  // Map instructorId -> latest eligible course content timestamp
  const latestCourseTsByInstructor = new Map();
  const eligibleCountByInstructor = new Map();

  for (const c of ongoingCourses) {
    if (!enrolledCourseSet.has(String(c._id))) continue;
    const iid = String(c.instructorId);
    eligibleCountByInstructor.set(iid, (eligibleCountByInstructor.get(iid) || 0) + 1);
    const ts = new Date(c.updatedAt || c.createdAt).getTime();
    const prev = latestCourseTsByInstructor.get(iid) || 0;
    if (ts > prev) latestCourseTsByInstructor.set(iid, ts);
  }

  const nowMs = Date.now();
  return instructors.map((inst) => {
    const iid = String(inst._id);
    const eligibleCoursesCount = eligibleCountByInstructor.get(iid) || 0;
    const courseTs = latestCourseTsByInstructor.get(iid) || 0;
    const contentTs = inst.lastContentActivityAt ? new Date(inst.lastContentActivityAt).getTime() : 0;
    const latestActivityMs = Math.max(courseTs, contentTs);

    const lastActiveAt = latestActivityMs > 0
      ? new Date(latestActivityMs)
      : (inst.approvedAt || inst.createdAt || new Date());

    const inactiveDays = eligibleCoursesCount > 0 && latestActivityMs > 0
      ? Math.max(0, Math.floor((nowMs - latestActivityMs) / MS_PER_DAY))
      : 0;

    const mon = inst.inactivityMonitoring || {};
    const warningsSent = Math.min(2, Math.max(0, Number(mon.warningsSent) || 0));

    let stage = 'active';
    if (inst.accountStatus === 'paused' || warningsSent >= 2) {
      stage = 'admin_review';
    } else if (warningsSent === 1) {
      stage = 'warning_1';
    }

    return {
      _id: inst._id,
      fullName: inst.fullName || '',
      email: inst.email || '',
      avatar: inst.avatar || '',
      accountStatus: inst.accountStatus || 'active',
      eligibleCoursesCount,
      lastActiveAt,
      inactiveDays,
      warningsSent,
      warning1SentAt: mon.warning1SentAt || null,
      warning2SentAt: mon.warning2SentAt || null,
      scheduledPauseAt: mon.scheduledPauseAt || null,
      stage,
      thresholdDays
    };
  });
};

/**
 * Automatic background inactivity check:
 * - Excludes paused instructors and instructors with 0 eligible ongoing enrolled courses.
 * - Sends Warning 1 at 1x threshold, Warning 2 at +1x threshold after Warning 1, and auto-pauses.
 * - Never sends more than 2 warnings.
 */
exports.runInactivityCheck = async () => {
  if (isCheckRunning) {
    console.log('[INACTIVITY SCHEDULER] Check already in progress, skipping overlapping run.');
    return;
  }
  isCheckRunning = true;
  try {
    const { totalDays } = await exports.getInactivityThreshold();
    const snapshots = await exports.computeInstructorInactivitySnapshots(totalDays);
    const now = new Date();
    const nowMs = now.getTime();

    for (const snap of snapshots) {
      if (snap.accountStatus === 'paused') continue;
      if (snap.eligibleCoursesCount === 0) continue;

      if (snap.inactiveDays < totalDays) {
        if (snap.warningsSent > 0) {
          await Instructor.updateOne(
            { _id: snap._id },
            {
              $set: {
                'inactivityMonitoring.warningsSent': 0,
                'inactivityMonitoring.warning1SentAt': null,
                'inactivityMonitoring.warning2SentAt': null,
                'inactivityMonitoring.scheduledPauseAt': null,
                'inactivityMonitoring.lastWarningAt': null,
                'inactivityMonitoring.status': 'active',
                'inactivityMonitoring.lastCheckedAt': now
              }
            }
          );
        }
        continue;
      }

      // Crossed threshold
      if (snap.warningsSent === 0) {
        const emailRes = await sendInactivityWarningEmail({
          to: snap.email,
          fullName: snap.fullName,
          warningNumber: 1,
          inactiveDays: snap.inactiveDays,
          thresholdDays: totalDays
        });

        if (!emailRes?.success) {
          console.error(`[INACTIVITY] Warning 1 email failed for ${snap.email}:`, emailRes?.error || 'Unknown error');
          await Instructor.updateOne(
            { _id: snap._id },
            { $set: { 'inactivityMonitoring.lastCheckedAt': now } }
          );
          continue;
        }

        await Instructor.updateOne(
          { _id: snap._id, 'inactivityMonitoring.warningsSent': 0 },
          {
            $set: {
              'inactivityMonitoring.warningsSent': 1,
              'inactivityMonitoring.warning1SentAt': now,
              'inactivityMonitoring.lastWarningAt': now,
              'inactivityMonitoring.status': 'warning_1',
              'inactivityMonitoring.lastCheckedAt': now
            }
          }
        );
      } else if (snap.warningsSent === 1 && snap.warning1SentAt) {
        const daysSinceWarning1 = Math.floor((nowMs - new Date(snap.warning1SentAt).getTime()) / MS_PER_DAY);
        if (daysSinceWarning1 >= WARNING_2_AFTER_DAYS) {
          const scheduledPauseAt = new Date(nowMs + PAUSE_AFTER_WARNING_2_DAYS * MS_PER_DAY);
          const emailRes = await sendInactivityWarningEmail({
            to: snap.email,
            fullName: snap.fullName,
            warningNumber: 2,
            inactiveDays: snap.inactiveDays,
            thresholdDays: totalDays,
            scheduledPauseAt
          });

          if (!emailRes?.success) {
            console.error(`[INACTIVITY] Warning 2 email failed for ${snap.email}:`, emailRes?.error || 'Unknown error');
            await Instructor.updateOne(
              { _id: snap._id },
              { $set: { 'inactivityMonitoring.lastCheckedAt': now } }
            );
            continue;
          }

          await Instructor.updateOne(
            { _id: snap._id, 'inactivityMonitoring.warningsSent': 1, accountStatus: { $ne: 'paused' } },
            {
              $set: {
                'inactivityMonitoring.warningsSent': 2,
                'inactivityMonitoring.warning2SentAt': now,
                'inactivityMonitoring.scheduledPauseAt': scheduledPauseAt,
                'inactivityMonitoring.lastWarningAt': now,
                'inactivityMonitoring.status': 'warning_2',
                'inactivityMonitoring.lastCheckedAt': now
              }
            }
          );
        }
      } else if (snap.warningsSent === 2 && snap.accountStatus !== 'paused') {
        const pauseAtMs = snap.scheduledPauseAt
          ? new Date(snap.scheduledPauseAt).getTime()
          : (snap.warning2SentAt ? new Date(snap.warning2SentAt).getTime() + PAUSE_AFTER_WARNING_2_DAYS * MS_PER_DAY : 0);

        if (pauseAtMs > 0 && nowMs >= pauseAtMs) {
          await Instructor.updateOne(
            { _id: snap._id, 'inactivityMonitoring.warningsSent': 2, accountStatus: { $ne: 'paused' } },
            {
              $set: {
                accountStatus: 'paused',
                pausedAt: now,
                pausedBy: 'System (Inactivity Monitoring)',
                pauseReason: `Automatically paused 5 days after Warning 2 (${snap.inactiveDays} days inactive).`,
                'inactivityMonitoring.status': 'paused',
                'inactivityMonitoring.lastCheckedAt': now
              }
            }
          );

          await AdminActivity.create({
            adminName: 'System',
            action: 'Auto-paused instructor 5 days after Warning 2',
            type: 'Instructor',
            target: snap.fullName || snap.email
          }).catch(() => {});
        }
      }
    }
  } catch (err) {
    console.error('[INACTIVITY SCHEDULER] runInactivityCheck error:', err.message);
  } finally {
    isCheckRunning = false;
  }
};

exports.startInactivityScheduler = () => {
  if (schedulerHandle) return;
  const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
  setTimeout(() => {
    exports.runInactivityCheck().catch(() => { });
  }, 15000).unref();
  schedulerHandle = setInterval(() => {
    exports.runInactivityCheck().catch(() => { });
  }, SIX_HOURS_MS);
  if (typeof schedulerHandle.unref === 'function') {
    schedulerHandle.unref();
  }
  console.log('[INACTIVITY SCHEDULER] Background inactivity monitor started (every 6h).');
};
