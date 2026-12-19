const mongoose = require('mongoose');
const Instructor = require('../model/Instructor');
const InstructorApplication = require('../model/InstructorApplication');
const InstructorMessage = require('../model/InstructorMessage');
const Course = require('../model/Course');
const {
  sendInstructorApprovalEmail,
  sendInstructorRejectionEmail,
  sendInstructorChangesRequestedEmail,
  sendInstructorAdminMessageEmail
} = require('../services/emailService');
const {
  streamDocumentToResponse,
  resolveSafeAvatarUrl
} = require('../utils/documentProxyHelper');
const { runInBackground } = require('../utils/asyncSideEffects');
const { appCache } = require('../utils/memoryCache');
const InactivityConfig = require('../model/InactivityConfig');
const {
  getInactivityThreshold,
  computeInstructorInactivitySnapshots,
  computeTotalThresholdDays,
  runInactivityCheck
} = require('../services/inactivityService');

const ACTIVE_APP_STATUSES = ['pending', 'submitted', 'changes_requested'];

const normalizePendingStatus = (status) => {
  if (status === 'submitted') return 'pending';
  return status || 'not_started';
};

const findApplicationAndInstructor = async (idOrInstructorId) => {
  if (!idOrInstructorId || !mongoose.Types.ObjectId.isValid(idOrInstructorId)) {
    return { application: null, instructor: null };
  }
  let application = await InstructorApplication.findById(idOrInstructorId);
  if (!application) {
    application = await InstructorApplication.findOne({ instructorId: idOrInstructorId });
  }
  if (!application) {
    return { application: null, instructor: null };
  }
  const instructor = application.instructorId
    ? await Instructor.findById(application.instructorId)
    : null;
  return { application, instructor };
};

const buildActivityLogList = (application, instructor) => {
  const entries = Array.isArray(application?.activityLog)
    ? application.activityLog.map((e) => (e.toObject ? e.toObject() : { ...e }))
    : [];

  if (entries.length === 0) {
    const submittedTs = application?.submittedAt || application?.createdAt;
    if (submittedTs) {
      entries.push({
        _id: 'legacy-submitted',
        action: 'Application Submitted',
        details: 'Instructor application submitted for review.',
        actorName: instructor?.fullName || 'Applicant',
        actorRole: 'instructor',
        statusAfter: normalizePendingStatus(application.applicationStatus),
        createdAt: submittedTs
      });
    }
    if (application?.applicationStatus === 'approved' && (application.approvedAt || instructor?.approvedAt || application.updatedAt)) {
      entries.push({
        _id: 'legacy-approved',
        action: 'Application Approved',
        details: 'Application approved by administrator.',
        actorName: application.approvedBy || instructor?.approvedBy || 'Administrator',
        actorRole: 'admin',
        statusAfter: 'approved',
        createdAt: application.approvedAt || instructor?.approvedAt || application.updatedAt
      });
    } else if (application?.applicationStatus === 'rejected' && (application.rejectedAt || application.updatedAt)) {
      entries.push({
        _id: 'legacy-rejected',
        action: 'Application Rejected',
        details: application.rejectionReason || 'Application rejected by administrator.',
        actorName: application.rejectedBy || 'Administrator',
        actorRole: 'admin',
        statusAfter: 'rejected',
        createdAt: application.rejectedAt || application.updatedAt
      });
    }
  }

  return entries.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
};

const formatHydratedDetail = async (application, instructor) => {
  const { resolveEffectiveSampleVideoLinks } = require('../utils/sampleVideoLinks');
  const appObj = application.toObject ? application.toObject() : { ...application };
  const instObj = instructor ? (instructor.toObject ? instructor.toObject() : { ...instructor }) : {};
  const safeAvatar = await resolveSafeAvatarUrl(appObj.avatar || instObj.avatar || '');
  const effectiveSampleVideoLinks = resolveEffectiveSampleVideoLinks(appObj.teachingExperience);

  return {
    application: {
      ...appObj,
      teachingExperience: {
        ...(appObj.teachingExperience || {}),
        sampleVideoLinks: effectiveSampleVideoLinks,
        sampleVideoUrl: effectiveSampleVideoLinks[0] || ''
      },
      normalizedStatus: normalizePendingStatus(appObj.applicationStatus),
      activityLog: buildActivityLogList(appObj, instObj),
      emailNotifications: Array.isArray(appObj.emailNotifications)
        ? [...appObj.emailNotifications].sort((a, b) => new Date(b.sentAt) - new Date(a.sentAt))
        : []
    },
    instructor: {
      _id: instObj._id || appObj._id,
      fullName: appObj.fullName || instObj.fullName || '',
      email: appObj.email || instObj.email || '',
      avatar: safeAvatar,
      designation: appObj.designation || instObj.designation || '',
      bio: appObj.bio || instObj.bio || '',
      keySkills: Array.isArray(appObj.keySkills) && appObj.keySkills.length > 0
        ? appObj.keySkills
        : (Array.isArray(instObj.keySkills) ? instObj.keySkills : []),
      isVerified: Boolean(appObj.isVerified ?? instObj.isVerified),
      isApproved: Boolean(instObj.isApproved || appObj.applicationStatus === 'approved'),
      accountStatus: instObj.accountStatus || 'active',
      pausedAt: instObj.pausedAt || null,
      pausedBy: instObj.pausedBy || '',
      pauseReason: instObj.pauseReason || '',
      approvedAt: appObj.approvedAt || instObj.approvedAt || null,
      approvedBy: appObj.approvedBy || instObj.approvedBy || '',
      createdAt: appObj.createdAt || instObj.createdAt || null
    }
  };
};

/**
 * GET /api/admin/applications
 * Returns active applications requiring review or updates (Pending & Changes Requested only).
 */
exports.getApplications = async (req, res) => {
  try {
    const rawApps = await InstructorApplication.find({
      applicationStatus: { $in: ACTIVE_APP_STATUSES }
    })
      .select('instructorId fullName email username avatar designation bio keySkills accountStatus isVerified applicationStatus submittedAt updatedAt createdAt')
      .populate('instructorId', 'fullName email username avatar designation accountStatus isVerified createdAt')
      .sort({ submittedAt: -1, updatedAt: -1 })
      .lean();

    const mapped = rawApps.map((app) => {
      const normalizedStatus = normalizePendingStatus(app.applicationStatus);
      const instructorData = app.instructorId || {
        _id: app._id,
        fullName: app.fullName,
        email: app.email,
        username: app.username,
        designation: app.designation,
        bio: app.bio,
        keySkills: app.keySkills,
        accountStatus: 'active',
        isVerified: app.isVerified,
        createdAt: app.createdAt
      };
      return {
        ...app,
        normalizedStatus,
        rawAvatar: app.instructorId?.avatar || app.avatar || '',
        instructorId: instructorData
      };
    });

    const counts = {
      all: mapped.length,
      pending: mapped.filter((a) => a.normalizedStatus === 'pending').length,
      changes_requested: mapped.filter((a) => a.normalizedStatus === 'changes_requested').length
    };

    const statusParam = (req.query.status || 'all').trim();
    const searchParam = (req.query.search || '').trim().toLowerCase();
    const filtered = mapped.filter((a) => {
      const matchesStatus = statusParam === 'all' || a.normalizedStatus === statusParam;
      const matchesSearch =
        !searchParam ||
        (a.instructorId?.fullName || '').toLowerCase().includes(searchParam) ||
        (a.instructorId?.email || '').toLowerCase().includes(searchParam);
      return matchesStatus && matchesSearch;
    });

    const currentPage = Math.max(1, parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const totalRecords = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalRecords / pageSize));
    const pageSlice = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

    const pagedApplications = await Promise.all(
      pageSlice.map(async ({ rawAvatar, ...app }) => ({
        ...app,
        instructorId: {
          ...app.instructorId,
          avatar: await resolveSafeAvatarUrl(rawAvatar)
        }
      }))
    );

    return res.status(200).json({
      success: true,
      counts,
      applications: pagedApplications,
      pagination: { currentPage, pageSize, totalRecords, totalPages }
    });
  } catch (error) {
    console.error('Admin getApplications error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load instructor applications.' });
  }
};

/**
 * GET /api/admin/applications/:id
 */
exports.getApplicationDetail = async (req, res) => {
  try {
    const { application, instructor } = await findApplicationAndInstructor(req.params.id);
    if (!application) {
      return res.status(404).json({ success: false, message: 'Instructor application not found.' });
    }

    const detail = await formatHydratedDetail(application, instructor);
    return res.status(200).json({
      success: true,
      ...detail
    });
  } catch (error) {
    console.error('Admin getApplicationDetail error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load application details.' });
  }
};

/**
 * PATCH /api/admin/applications/:id/notes
 */
exports.saveReviewNotes = async (req, res) => {
  try {
    const { application } = await findApplicationAndInstructor(req.params.id);
    if (!application) {
      return res.status(404).json({ success: false, message: 'Instructor application not found.' });
    }

    application.reviewNotes = typeof req.body?.reviewNotes === 'string' ? req.body.reviewNotes.trim() : '';
    await application.save();

    return res.status(200).json({
      success: true,
      message: 'Review notes saved.',
      reviewNotes: application.reviewNotes
    });
  } catch (error) {
    console.error('Admin saveReviewNotes error:', error);
    return res.status(500).json({ success: false, message: 'Failed to save review notes.' });
  }
};

/**
 * POST /api/admin/applications/:id/approve
 */
exports.approveApplication = async (req, res) => {
  try {
    const { application, instructor: existingInstructor } = await findApplicationAndInstructor(req.params.id);
    if (!application) {
      return res.status(404).json({ success: false, message: 'Instructor application not found.' });
    }

    if (application.applicationStatus === 'approved' && existingInstructor) {
      const detail = await formatHydratedDetail(application, existingInstructor);
      return res.status(200).json({
        success: true,
        message: 'This application has already been approved.',
        alreadyApproved: true,
        ...detail
      });
    }

    const adminName = req.user?.fullName || 'Administrator';
    const notes = typeof req.body?.reviewNotes === 'string' ? req.body.reviewNotes.trim() : '';
    const now = new Date();

    application.applicationStatus = 'approved';
    application.approvedAt = now;
    application.approvedBy = adminName;
    if (notes) {
      application.reviewNotes = notes;
    }

    application.activityLog = Array.isArray(application.activityLog) ? application.activityLog : [];
    application.activityLog.push({
      action: 'Application Approved',
      details: notes
        ? `Approved by ${adminName}. Notes: ${notes}`
        : `Approved by ${adminName}. Instructor account activated.`,
      actorName: adminName,
      actorRole: 'admin',
      statusAfter: 'approved',
      createdAt: now
    });

    const instructor = await Instructor.findOneAndUpdate(
      { applicationId: application._id },
      {
        $setOnInsert: {
          applicationId: application._id,
          role: 'instructor',
          isVerified: true,
          isApproved: true,
          accountStatus: 'active',
          approvedAt: now,
          approvedBy: adminName
        }
      },
      { upsert: true, new: true }
    );

    application.instructorId = instructor._id;
    await application.save();

    // Send approval email only if not already delivered for this decision
    let emailResult = { success: false, skipped: true };
    const alreadySentApproval = (application.emailNotifications || []).some(
      (n) => n.type === 'approval' && n.status === 'sent'
    );
    if (!alreadySentApproval && application.email) {
      emailResult = await sendInstructorApprovalEmail({
        to: application.email,
        fullName: application.fullName
      });
    }

    const detail = await formatHydratedDetail(application, instructor);
    return res.status(200).json({
      success: true,
      message: emailResult.success
        ? 'Application approved and notification email sent.'
        : 'Application approved. Notification email could not be sent (logged for retry).',
      emailSent: Boolean(emailResult.success),
      emailError: emailResult.success ? '' : (emailResult.error || ''),
      ...detail
    });
  } catch (error) {
    console.error('Admin approveApplication error:', error);
    return res.status(500).json({ success: false, message: 'Failed to approve instructor application.' });
  }
};

/**
 * POST /api/admin/applications/:id/reject
 * Sends rejection email, logs audit history in AdminActivity, and removes the rejected application
 * from the active instructorApplications collection without deleting the instructor user account.
 */
exports.rejectApplication = async (req, res) => {
  try {
    const { application } = await findApplicationAndInstructor(req.params.id);
    if (!application) {
      return res.status(404).json({ success: false, message: 'Instructor application not found.' });
    }

    const adminName = req.user?.fullName || 'Administrator';
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';

    let emailResult = { success: false, skipped: true };
    if (application.email) {
      emailResult = await sendInstructorRejectionEmail({
        to: application.email,
        fullName: application.fullName,
        reason
      });
    }

    await InstructorApplication.deleteOne({ _id: application._id });

    return res.status(200).json({
      success: true,
      removed: true,
      message: emailResult.success
        ? 'Application rejected and email sent.'
        : 'Application rejected but email could not be delivered.',
      emailSent: Boolean(emailResult.success),
      emailError: emailResult.success ? '' : (emailResult.error || '')
    });
  } catch (error) {
    console.error('Admin rejectApplication error:', error);
    return res.status(500).json({ success: false, message: 'Failed to reject instructor application.' });
  }
};

/**
 * POST /api/admin/applications/:id/request-changes
 */
exports.requestChanges = async (req, res) => {
  try {
    const instructions = typeof req.body?.instructions === 'string' ? req.body.instructions.trim() : '';
    if (!instructions) {
      return res.status(400).json({
        success: false,
        message: 'Please enter the exact changes or corrections required.'
      });
    }

    const { application, instructor } = await findApplicationAndInstructor(req.params.id);
    if (!application) {
      return res.status(404).json({ success: false, message: 'Instructor application not found.' });
    }

    if (application.applicationStatus === 'approved' || application.applicationStatus === 'rejected') {
      return res.status(400).json({
        success: false,
        message: `Cannot request changes for an already ${application.applicationStatus} application.`
      });
    }

    const adminName = req.user?.fullName || 'Administrator';
    const notes = typeof req.body?.reviewNotes === 'string' ? req.body.reviewNotes.trim() : '';
    const now = new Date();

    application.applicationStatus = 'changes_requested';
    application.changesRequestedReason = instructions;
    application.changesRequestedAt = now;
    application.changesRequestedBy = adminName;
    if (notes) {
      application.reviewNotes = notes;
    }

    application.activityLog = Array.isArray(application.activityLog) ? application.activityLog : [];
    application.activityLog.push({
      action: 'Changes Requested',
      details: `Requested changes by ${adminName}: ${instructions}`,
      actorName: adminName,
      actorRole: 'admin',
      statusAfter: 'changes_requested',
      createdAt: now
    });

    if (instructor) {
      instructor.isApproved = false;
      await instructor.save();
    }
    await application.save();

    let emailResult = { success: false, skipped: true };
    const recipientEmail = instructor?.email || application.email;
    const recipientName = instructor?.fullName || application.fullName;
    if (recipientEmail) {
      emailResult = await sendInstructorChangesRequestedEmail({
        to: recipientEmail,
        fullName: recipientName,
        instructions
      });
      application.emailNotifications.push({
        type: 'changes_requested',
        recipient: recipientEmail,
        subject: emailResult.subject || 'Action Required – Update Your UpSkillR Instructor Application',
        status: emailResult.success ? 'sent' : 'failed',
        error: emailResult.success ? '' : emailResult.error || 'Email delivery failed',
        messageId: emailResult.messageId || '',
        sentAt: new Date()
      });
      await application.save();
    }

    const detail = await formatHydratedDetail(application, instructor);
    return res.status(200).json({
      success: true,
      message: emailResult.success
        ? 'Changes requested and email sent to applicant.'
        : 'Changes requested and saved. Email notification failed to send.',
      emailSent: Boolean(emailResult.success),
      emailError: emailResult.success ? '' : (emailResult.error || ''),
      ...detail
    });
  } catch (error) {
    console.error('Admin requestChanges error:', error);
    return res.status(500).json({ success: false, message: 'Failed to request changes on application.' });
  }
};

/**
 * GET /api/admin/instructors
 * Returns ONLY approved instructors along with their accountStatus (active/paused).
 */
exports.getApprovedInstructors = async (req, res) => {
  try {
    const approvedApps = await InstructorApplication.find({ applicationStatus: 'approved' })
      .select('instructorId fullName email avatar designation keySkills coursesExpertise.primaryCategory personalInfo.professionalTitle approvedAt submittedAt updatedAt')
      .populate(
        'instructorId',
        'fullName email avatar designation keySkills isVerified accountStatus pausedAt approvedAt createdAt'
      )
      .sort({ approvedAt: -1, updatedAt: -1 })
      .lean();

    const validApproved = approvedApps.filter((app) => app.instructorId);

    const mapped = validApproved.map((app) => {
      const inst = app.instructorId;
      return {
        app,
        inst,
        accountStatus: inst.accountStatus || 'active',
        fullName: app.fullName || inst.fullName || '',
        email: app.email || inst.email || ''
      };
    });

    const counts = {
      all: mapped.length,
      active: mapped.filter((i) => i.accountStatus !== 'paused').length,
      paused: mapped.filter((i) => i.accountStatus === 'paused').length
    };

    const statusParam = (req.query.status || 'all').trim();
    const searchParam = (req.query.search || '').trim().toLowerCase();
    const filtered = mapped.filter((i) => {
      const acctStatus = i.accountStatus === 'paused' ? 'paused' : 'active';
      const matchesStatus = statusParam === 'all' || acctStatus === statusParam;
      const matchesSearch =
        !searchParam ||
        i.fullName.toLowerCase().includes(searchParam) ||
        i.email.toLowerCase().includes(searchParam);
      return matchesStatus && matchesSearch;
    });

    const currentPage = Math.max(1, parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const totalRecords = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalRecords / pageSize));
    const pageSlice = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

    const pageInstructorIds = pageSlice.map((entry) => entry.inst._id);
    const [courseCounts, messageCounts] = pageInstructorIds.length > 0
      ? await Promise.all([
          Course.aggregate([
            { $match: { instructorId: { $in: pageInstructorIds } } },
            {
              $group: {
                _id: '$instructorId',
                totalCourses: { $sum: 1 },
                publishedCourses: {
                  $sum: { $cond: [{ $eq: ['$status', 'published'] }, 1, 0] }
                }
              }
            }
          ]),
          InstructorMessage.aggregate([
            { $match: { instructorId: { $in: pageInstructorIds } } },
            { $group: { _id: '$instructorId', messageCount: { $sum: 1 } } }
          ])
        ])
      : [[], []];

    const courseMap = new Map(courseCounts.map((c) => [String(c._id), c]));
    const msgMap = new Map(messageCounts.map((m) => [String(m._id), m.messageCount]));

    const pagedInstructors = await Promise.all(
      pageSlice.map(async ({ app, inst, accountStatus, fullName, email }) => {
        const safeAvatar = await resolveSafeAvatarUrl(app.avatar || inst.avatar || '');
        const cStats = courseMap.get(String(inst._id)) || { totalCourses: 0, publishedCourses: 0 };
        return {
          _id: inst._id,
          applicationId: app._id,
          fullName,
          email,
          avatar: safeAvatar,
          designation: app.designation || inst.designation || app.personalInfo?.professionalTitle || '',
          keySkills: Array.isArray(app.keySkills) && app.keySkills.length > 0
            ? app.keySkills
            : (Array.isArray(inst.keySkills) ? inst.keySkills : []),
          primaryCategory: app.coursesExpertise?.primaryCategory || '',
          applicationStatus: 'approved',
          accountStatus,
          pausedAt: inst.pausedAt || null,
          joinedDate: app.approvedAt || inst.approvedAt || app.submittedAt || inst.createdAt,
          totalCourses: cStats.totalCourses,
          publishedCourses: cStats.publishedCourses,
          messageCount: msgMap.get(String(inst._id)) || 0
        };
      })
    );

    return res.status(200).json({
      success: true,
      counts,
      instructors: pagedInstructors,
      pagination: { currentPage, pageSize, totalRecords, totalPages }
    });
  } catch (error) {
    console.error('Admin getApprovedInstructors error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load approved instructors.' });
  }
};

/**
 * GET /api/admin/instructors/:instructorId
 */
exports.getInstructorDetail = async (req, res) => {
  try {
    const { application, instructor } = await findApplicationAndInstructor(req.params.instructorId);
    if (!application || !instructor) {
      return res.status(404).json({ success: false, message: 'Instructor record not found.' });
    }

    if (application.applicationStatus !== 'approved') {
      return res.status(403).json({
        success: false,
        message: 'Only approved instructors appear in the Instructor section.'
      });
    }

    const [detail, messages, coursesCount, publishedCoursesCount] = await Promise.all([
      formatHydratedDetail(application, instructor),
      InstructorMessage.find({ instructorId: instructor._id, deletedByAdmin: { $ne: true } }).sort({ createdAt: -1 }).lean(),
      Course.countDocuments({ instructorId: instructor._id }),
      Course.countDocuments({ instructorId: instructor._id, status: { $in: ['published', 'completed'] } })
    ]);

    return res.status(200).json({
      success: true,
      ...detail,
      messages,
      stats: {
        coursesCount,
        publishedCoursesCount
      }
    });
  } catch (error) {
    console.error('Admin getInstructorDetail error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load instructor details.' });
  }
};

/**
 * POST /api/admin/instructors/:instructorId/messages
 */
exports.sendMessageToInstructor = async (req, res) => {
  try {
    const { application, instructor } = await findApplicationAndInstructor(req.params.instructorId);
    if (!application || !instructor) {
      return res.status(404).json({ success: false, message: 'Instructor record not found.' });
    }

    if (application.applicationStatus !== 'approved') {
      return res.status(400).json({
        success: false,
        message: 'Direct admin messages can only be sent to approved instructors.'
      });
    }

    const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
    const messageText = typeof req.body?.message === 'string' ? req.body.message.trim() : '';

    if (!messageText) {
      return res.status(400).json({ success: false, message: 'Message content is required.' });
    }

    const adminName = req.user?.fullName || 'Administrator';
    const adminEmail = req.user?.email || '';
    const isPaused = instructor.accountStatus === 'paused';

    const createdMessage = await InstructorMessage.create({
      instructorId: instructor._id,
      senderRole: 'admin',
      senderName: adminName,
      senderEmail: adminEmail,
      subject,
      message: messageText,
      isReadByInstructor: false,
      emailStatus: isPaused ? 'failed' : 'not_applicable'
    });

    const Notification = require('../model/Notification');
    runInBackground('sendMessageToInstructor-notification', async () => {
      await Notification.create({
        recipientId: instructor._id,
        type: 'ADMIN_MESSAGE',
        section: 'general',
        referenceId: String(createdMessage._id),
        title: subject ? `Message from Admin: ${subject}` : 'New Message from Admin',
        message: messageText.slice(0, 160)
      });
    });

    let emailSent = false;
    let emailError = '';

    if (isPaused && instructor.email) {
      const emailResult = await sendInstructorAdminMessageEmail({
        to: instructor.email,
        fullName: instructor.fullName,
        subject,
        message: messageText,
        sentAt: createdMessage.createdAt || new Date()
      });
      emailSent = Boolean(emailResult.success);
      emailError = emailResult.success ? '' : (emailResult.error || 'Email delivery failed.');
      createdMessage.emailStatus = emailSent ? 'sent' : 'failed';
      createdMessage.emailError = emailError;
      createdMessage.emailSentAt = emailSent ? new Date() : null;
      await createdMessage.save();
    }

    application.activityLog = Array.isArray(application.activityLog) ? application.activityLog : [];
    application.activityLog.push({
      action: isPaused ? 'Admin Message Sent (Email + Dashboard)' : 'Admin Message Sent',
      details: subject ? `Subject: ${subject} — ${messageText.slice(0, 140)}` : messageText.slice(0, 160),
      actorName: adminName,
      actorRole: 'admin',
      statusAfter: application.applicationStatus,
      createdAt: createdMessage.createdAt || new Date()
    });
    await application.save();

    const messages = await InstructorMessage.find({ instructorId: instructor._id, deletedByAdmin: { $ne: true } })
      .sort({ createdAt: -1 })
      .lean();

    return res.status(201).json({
      success: true,
      message: isPaused
        ? emailSent
          ? 'Message saved and emailed to the paused instructor.'
          : 'Message saved in database, but email delivery failed. You can retry sending the email.'
        : 'Message sent to instructor successfully.',
      isPausedTarget: isPaused,
      emailSent,
      emailError,
      createdMessage,
      messages
    });
  } catch (error) {
    console.error('Admin sendMessageToInstructor error:', error);
    return res.status(500).json({ success: false, message: 'Failed to send message to instructor.' });
  }
};

/**
 * POST /api/admin/instructors/:instructorId/messages/:messageId/retry-email
 * Retries sending email for an existing admin message without creating a duplicate record.
 */
exports.retryInstructorMessageEmail = async (req, res) => {
  try {
    const { instructorId, messageId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(instructorId) || !mongoose.Types.ObjectId.isValid(messageId)) {
      return res.status(400).json({ success: false, message: 'Invalid instructor or message ID.' });
    }

    const [instructor, msg] = await Promise.all([
      Instructor.findById(instructorId).select('fullName email accountStatus'),
      InstructorMessage.findOne({ _id: messageId, instructorId })
    ]);

    if (!instructor || !msg) {
      return res.status(404).json({ success: false, message: 'Instructor or message not found.' });
    }

    if (msg.emailStatus === 'sent') {
      return res.status(200).json({
        success: true,
        emailSent: true,
        message: 'Email was already delivered for this message.'
      });
    }

    const emailResult = await sendInstructorAdminMessageEmail({
      to: instructor.email,
      fullName: instructor.fullName,
      subject: msg.subject,
      message: msg.message,
      sentAt: msg.createdAt || new Date()
    });

    msg.emailStatus = emailResult.success ? 'sent' : 'failed';
    msg.emailError = emailResult.success ? '' : (emailResult.error || 'Email delivery failed.');
    msg.emailSentAt = emailResult.success ? new Date() : null;
    await msg.save();

    const messages = await InstructorMessage.find({ instructorId: instructor._id, deletedByAdmin: { $ne: true } })
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: emailResult.success,
      emailSent: Boolean(emailResult.success),
      emailError: msg.emailError,
      message: emailResult.success
        ? 'Email delivered to instructor successfully.'
        : 'Email retry failed. Message remains preserved in database.',
      messages
    });
  } catch (error) {
    console.error('Admin retryInstructorMessageEmail error:', error);
    return res.status(500).json({ success: false, message: 'Failed to retry email delivery.' });
  }
};

/**
 * PATCH /api/admin/instructors/:instructorId/pause
 */
exports.pauseInstructorAccount = async (req, res) => {
  try {
    const { application, instructor } = await findApplicationAndInstructor(req.params.instructorId);
    if (!application || !instructor) {
      return res.status(404).json({ success: false, message: 'Instructor not found.' });
    }

    if (application.applicationStatus !== 'approved') {
      return res.status(400).json({
        success: false,
        message: 'Only approved instructors can be paused.'
      });
    }

    if (instructor.accountStatus === 'paused') {
      return res.status(400).json({
        success: false,
        message: 'Instructor account is already paused.'
      });
    }

    const adminName = req.user?.fullName || 'Administrator';
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    const now = new Date();

    instructor.accountStatus = 'paused';
    instructor.pausedAt = now;
    instructor.pausedBy = adminName;
    instructor.pauseReason = reason;
    await instructor.save();

    application.activityLog = Array.isArray(application.activityLog) ? application.activityLog : [];
    application.activityLog.push({
      action: 'Instructor Account Paused',
      details: reason
        ? `Account paused by ${adminName}. Reason: ${reason}`
        : `Account paused by ${adminName}.`,
      actorName: adminName,
      actorRole: 'admin',
      statusAfter: 'approved',
      createdAt: now
    });
    await application.save();

    const recipientEmail = instructor.email || application.email;
    if (recipientEmail) {
      const pauseMessage = reason
        ? `Your UpSkillr instructor account has been paused by ${adminName}. Reason: ${reason}`
        : `Your UpSkillr instructor account has been paused by ${adminName}.`;
      runInBackground('pauseInstructorAccount-email', async () => {
        await sendInstructorAdminMessageEmail({
          to: recipientEmail,
          fullName: instructor.fullName || application.fullName,
          subject: 'Your UpSkillr Instructor Account Has Been Paused',
          message: pauseMessage,
          sentAt: now
        });
      });
    }
    appCache.invalidatePrefix('admin:overview:');

    const detail = await formatHydratedDetail(application, instructor);
    return res.status(200).json({
      success: true,
      message: 'Instructor account paused. Dashboard access has been restricted.',
      ...detail
    });
  } catch (error) {
    console.error('Admin pauseInstructorAccount error:', error);
    return res.status(500).json({ success: false, message: 'Failed to pause instructor account.' });
  }
};

/**
 * PATCH /api/admin/instructors/:instructorId/resume
 */
exports.resumeInstructorAccount = async (req, res) => {
  try {
    const { application, instructor } = await findApplicationAndInstructor(req.params.instructorId);
    if (!application || !instructor) {
      return res.status(404).json({ success: false, message: 'Instructor not found.' });
    }

    if (application.applicationStatus !== 'approved') {
      return res.status(400).json({
        success: false,
        message: 'Only approved instructors can be resumed.'
      });
    }

    if (instructor.accountStatus !== 'paused') {
      return res.status(400).json({
        success: false,
        message: 'Instructor account is already active.'
      });
    }

    const adminName = req.user?.fullName || 'Administrator';
    const now = new Date();

    instructor.accountStatus = 'active';
    instructor.pausedAt = null;
    instructor.pausedBy = '';
    instructor.pauseReason = '';
    await instructor.save();

    application.activityLog = Array.isArray(application.activityLog) ? application.activityLog : [];
    application.activityLog.push({
      action: 'Instructor Account Resumed',
      details: `Account resumed by ${adminName}. Dashboard access restored.`,
      actorName: adminName,
      actorRole: 'admin',
      statusAfter: 'approved',
      createdAt: now
    });
    await application.save();

    const recipientEmail = instructor.email || application.email;
    if (recipientEmail) {
      const resumeMessage = `Your UpSkillr instructor account has been resumed by ${adminName}. Your dashboard access has been restored.`;
      runInBackground('resumeInstructorAccount-email', async () => {
        await sendInstructorAdminMessageEmail({
          to: recipientEmail,
          fullName: instructor.fullName || application.fullName,
          subject: 'Your UpSkillr Instructor Account Has Been Resumed',
          message: resumeMessage,
          sentAt: now
        });
      });
    }
    appCache.invalidatePrefix('admin:overview:');

    const detail = await formatHydratedDetail(application, instructor);
    return res.status(200).json({
      success: true,
      message: 'Instructor account resumed. Dashboard access restored.',
      ...detail
    });
  } catch (error) {
    console.error('Admin resumeInstructorAccount error:', error);
    return res.status(500).json({ success: false, message: 'Failed to resume instructor account.' });
  }
};

/**
 * GET /api/admin/documents/proxy?url=...&filename=...&download=0|1
 * Admin-authenticated document proxy for viewing and downloading Cloudinary/local/data-URI documents.
 */
exports.proxyAdminDocument = async (req, res) => {
  try {
    return await streamDocumentToResponse({
      fileUrl: req.query.url,
      filename: req.query.filename || '',
      download: req.query.download === '1' || req.query.download === 'true',
      res
    });
  } catch (error) {
    console.error('Admin proxyAdminDocument error:', error.message);
    if (!res.headersSent) {
      return res.status(500).json({ success: false, message: 'Failed to load document.' });
    }
  }
};

/**
 * GET /api/admin/inactivity
 * Returns paginated inactivity monitoring data using course-content activity and configured thresholds.
 */
exports.getInactivityMonitoring = async (req, res) => {
  try {
    const threshold = await getInactivityThreshold();
    const allSnapshots = await computeInstructorInactivitySnapshots(threshold.totalDays);

    // Strictly include ONLY non-paused instructors with >= 1 eligible ongoing enrolled course
    // who have reached or crossed the configured inactivity threshold
    const qualifying = allSnapshots.filter(
      (s) =>
        s.accountStatus !== 'paused' &&
        s.eligibleCoursesCount > 0 &&
        s.inactiveDays >= threshold.totalDays
    );

    const counts = {
      all: qualifying.length,
      warning_1: qualifying.filter((s) => s.warningsSent === 1).length,
      warning_2: qualifying.filter((s) => s.warningsSent >= 2).length,
      admin_review: qualifying.filter((s) => s.stage === 'admin_review' || s.warningsSent >= 2).length
    };

    const statusParam = (req.query.status || 'all').trim();
    const searchParam = (req.query.search || '').trim().toLowerCase();

    const filtered = qualifying.filter((s) => {
      const matchesStatus =
        statusParam === 'all' ||
        (statusParam === 'warning_2'
          ? s.warningsSent >= 2
          : statusParam === 'admin_review'
            ? s.stage === 'admin_review' || s.warningsSent >= 2
            : s.stage === statusParam);
      const matchesSearch =
        !searchParam ||
        s.fullName.toLowerCase().includes(searchParam) ||
        s.email.toLowerCase().includes(searchParam);
      return matchesStatus && matchesSearch;
    });

    const currentPage = Math.max(1, parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const totalRecords = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalRecords / pageSize));
    const paged = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

    const instructors = await Promise.all(
      paged.map(async (item) => ({
        ...item,
        avatar: await resolveSafeAvatarUrl(item.avatar)
      }))
    );

    return res.status(200).json({
      success: true,
      threshold,
      counts,
      instructors,
      pagination: { currentPage, pageSize, totalRecords, totalPages }
    });
  } catch (error) {
    console.error('Admin getInactivityMonitoring error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load inactivity monitoring data.' });
  }
};

/**
 * PUT /api/admin/inactivity/config
 * Updates persistent inactivity threshold (months: 0-12, days: 0-365, combined <= 365 days, not both 0).
 */
exports.updateInactivityConfig = async (req, res) => {
  try {
    const rawMonths = req.body?.months;
    const rawDays = req.body?.days;

    if (rawMonths === undefined || rawDays === undefined) {
      return res.status(400).json({ success: false, message: 'Both months and days are required.' });
    }

    const months = Number(rawMonths);
    const days = Number(rawDays);

    if (!Number.isInteger(months) || !Number.isInteger(days)) {
      return res.status(400).json({ success: false, message: 'Months and days must be whole numbers.' });
    }
    if (months < 0 || months > 12) {
      return res.status(400).json({ success: false, message: 'Months must be between 0 and 12.' });
    }
    if (days < 0 || days > 365) {
      return res.status(400).json({ success: false, message: 'Days must be between 0 and 365.' });
    }
    if (months === 0 && days === 0) {
      return res.status(400).json({ success: false, message: 'Threshold cannot be 0 months and 0 days.' });
    }

    const combinedDays = months * 30 + days;
    if (combinedDays > 365) {
      return res.status(400).json({
        success: false,
        message: 'Combined threshold duration must not exceed 365 days (1 year).'
      });
    }

    const adminName = req.user?.fullName || 'Administrator';
    const updated = await InactivityConfig.findOneAndUpdate(
      { key: 'default' },
      { $set: { months, days, updatedBy: adminName } },
      { upsert: true, new: true }
    ).lean();

    const totalDays = computeTotalThresholdDays(updated.months, updated.days);

    // Immediately evaluate inactivity against the newly saved threshold
    runInactivityCheck().catch(() => { });

    return res.status(200).json({
      success: true,
      message: 'Inactivity threshold updated successfully.',
      threshold: {
        months: updated.months,
        days: updated.days,
        totalDays,
        updatedAt: updated.updatedAt
      }
    });
  } catch (error) {
    console.error('Admin updateInactivityConfig error:', error);
    return res.status(500).json({ success: false, message: 'Failed to update inactivity threshold.' });
  }
};

/**
 * GET /api/admin/instructor-messages
 * Read-only paginated list of messages submitted by paused instructors.
 */
exports.getPausedInstructorMessages = async (req, res) => {
  try {
    const currentPage = Math.max(1, parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const search = (req.query.search || '').trim();

    const filter = { senderRole: 'instructor', deletedByAdmin: { $ne: true } };
    if (search) {
      filter.$or = [
        { senderName: { $regex: search, $options: 'i' } },
        { senderEmail: { $regex: search, $options: 'i' } },
        { subject: { $regex: search, $options: 'i' } },
        { message: { $regex: search, $options: 'i' } }
      ];
    }

    const [totalRecords, messages] = await Promise.all([
      InstructorMessage.countDocuments(filter),
      InstructorMessage.find(filter)
        .sort({ createdAt: -1 })
        .skip((currentPage - 1) * pageSize)
        .limit(pageSize)
        .lean()
    ]);

    return res.status(200).json({
      success: true,
      messages,
      pagination: {
        currentPage,
        pageSize,
        totalRecords,
        totalPages: Math.max(1, Math.ceil(totalRecords / pageSize))
      }
    });
  } catch (error) {
    console.error('Admin getPausedInstructorMessages error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load instructor messages.' });
  }
};

/**
 * PATCH /api/admin/instructor-messages/:id/read
 * Marks an instructor message as read using shared readAt timestamp.
 */
exports.markPausedInstructorMessageRead = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid message ID.' });
    }
    const msg = await InstructorMessage.findOne({
      _id: id,
      senderRole: 'instructor',
      deletedByAdmin: { $ne: true }
    });
    if (!msg) {
      return res.status(404).json({ success: false, message: 'Message not found.' });
    }
    if (!msg.readAt) {
      msg.readAt = new Date();
      await msg.save();
    }
    return res.status(200).json({ success: true, messageRecord: msg });
  } catch (error) {
    console.error('Admin markPausedInstructorMessageRead error:', error);
    return res.status(500).json({ success: false, message: 'Failed to mark message as read.' });
  }
};

/**
 * DELETE /api/admin/instructor-messages/:id
 * Soft-deletes for admin; permanently deletes if instructor also deleted it.
 */
exports.deletePausedInstructorMessage = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid message ID.' });
    }
    const msg = await InstructorMessage.findById(id);
    if (!msg || msg.deletedByAdmin) {
      return res.status(404).json({ success: false, message: 'Message not found.' });
    }
    // Special rule: if admin is the sender and instructor has NOT read it yet, retract & permanently delete
    if (msg.senderRole === 'admin' && !msg.readAt) {
      await InstructorMessage.deleteOne({ _id: id });
      return res.status(200).json({ success: true, retracted: true, message: 'Unread message retracted and deleted.' });
    }
    if (msg.deletedByInstructor) {
      await InstructorMessage.deleteOne({ _id: id });
    } else {
      await InstructorMessage.updateOne({ _id: id }, { $set: { deletedByAdmin: true } });
    }
    return res.status(200).json({ success: true, retracted: false, message: 'Message deleted.' });
  } catch (error) {
    console.error('Admin deletePausedInstructorMessage error:', error);
    return res.status(500).json({ success: false, message: 'Failed to delete message.' });
  }
};
