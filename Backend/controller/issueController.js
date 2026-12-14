const IssueReport = require('../model/IssueReport');
const Course = require('../model/Course');
const Notification = require('../model/Notification');

const STATUS_PRIORITY = {
  Pending: 0,
  'In Progress': 1,
  Completed: 2
};

/**
 * POST /api/issues
 * Learner submits a new issue for a course/quiz/assessment.
 */
exports.createIssue = async (req, res) => {
  try {
    const learnerId = req.user.id;
    const { courseId, itemType = 'quiz', itemId = '', itemTitle = '', description } = req.body;

    if (!courseId || !description || !description.trim()) {
      return res.status(400).json({ success: false, message: 'Course ID and issue description are required.' });
    }

    const course = await Course.findById(courseId).select('instructorId title').lean();
    if (!course || !course.instructorId) {
      return res.status(404).json({ success: false, message: 'Course or assigned instructor not found.' });
    }

    const issue = await IssueReport.create({
      learnerId,
      instructorId: course.instructorId,
      courseId,
      itemType: ['quiz', 'assessment', 'course'].includes(itemType) ? itemType : 'quiz',
      itemId: String(itemId || ''),
      itemTitle: String(itemTitle || '').trim(),
      description: description.trim(),
      status: 'Pending',
      isReadByInstructor: false
    });

    await Notification.create({
      recipientId: course.instructorId,
      courseId,
      courseTitle: course.title || '',
      type: 'ISSUE_REPORTED',
      section: 'general',
      issueId: String(issue._id),
      referenceId: String(issue._id),
      title: 'New Issue Reported by Learner',
      message: `A learner reported an issue in "${course.title || 'your course'}": ${description.trim().slice(0, 120)}`
    }).catch((err) => console.warn('Issue reported notification error:', err.message));

    return res.status(201).json({
      success: true,
      message: 'Issue reported successfully.',
      issue
    });
  } catch (error) {
    console.error('createIssue error:', error);
    return res.status(500).json({ success: false, message: 'Failed to submit issue.' });
  }
};

/**
 * GET /api/issues/learner
 * Returns all issues reported by the authenticated learner, newest first.
 */
exports.getLearnerIssues = async (req, res) => {
  try {
    const issues = await IssueReport.find({ learnerId: req.user.id })
      .populate('courseId', 'title')
      .populate('instructorId', 'fullName')
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({ success: true, issues });
  } catch (error) {
    console.error('getLearnerIssues error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load reported issues.' });
  }
};

/**
 * DELETE /api/issues/learner/:issueId
 * Learner permanently deletes their own Completed issue.
 */
exports.deleteLearnerIssue = async (req, res) => {
  try {
    const issue = await IssueReport.findOne({ _id: req.params.issueId, learnerId: req.user.id });
    if (!issue) {
      return res.status(404).json({ success: false, message: 'Issue not found.' });
    }
    if (issue.status !== 'Completed') {
      return res.status(403).json({
        success: false,
        message: 'Only Completed issues can be deleted.'
      });
    }

    await IssueReport.deleteOne({ _id: issue._id, learnerId: req.user.id });
    return res.status(200).json({ success: true, message: 'Issue deleted permanently.' });
  } catch (error) {
    console.error('deleteLearnerIssue error:', error);
    return res.status(500).json({ success: false, message: 'Failed to delete issue.' });
  }
};

/**
 * GET /api/issues/instructor
 * Returns all issues assigned to the authenticated instructor, sorted:
 * 1. Pending (newest first)
 * 2. In Progress (newest first)
 * 3. Completed (oldest first)
 */
exports.getInstructorIssues = async (req, res) => {
  try {
    const issues = await IssueReport.find({ instructorId: req.user.id })
      .populate('learnerId', 'fullName email')
      .populate('courseId', 'title')
      .lean();

    issues.sort((a, b) => {
      const pA = STATUS_PRIORITY[a.status] ?? 99;
      const pB = STATUS_PRIORITY[b.status] ?? 99;
      if (pA !== pB) return pA - pB;

      const tA = new Date(a.createdAt).getTime();
      const tB = new Date(b.createdAt).getTime();
      if (a.status === 'Completed') return tA - tB; // oldest first
      return tB - tA; // newest first for Pending & In Progress
    });

    return res.status(200).json({ success: true, issues });
  } catch (error) {
    console.error('getInstructorIssues error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load instructor issues.' });
  }
};

/**
 * GET /api/issues/instructor/unread-count
 */
exports.getInstructorUnreadCount = async (req, res) => {
  try {
    const unreadCount = await IssueReport.countDocuments({
      instructorId: req.user.id,
      isReadByInstructor: false
    });
    return res.status(200).json({ success: true, unreadCount });
  } catch (error) {
    console.error('getInstructorUnreadCount error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load unread issue count.' });
  }
};

/**
 * PATCH /api/issues/instructor/mark-read
 */
exports.markInstructorIssuesRead = async (req, res) => {
  try {
    await IssueReport.updateMany(
      { instructorId: req.user.id, isReadByInstructor: false },
      { $set: { isReadByInstructor: true } }
    );
    return res.status(200).json({ success: true, unreadCount: 0 });
  } catch (error) {
    console.error('markInstructorIssuesRead error:', error);
    return res.status(500).json({ success: false, message: 'Failed to mark issues as read.' });
  }
};

/**
 * PATCH /api/issues/instructor/:issueId/status
 */
exports.updateIssueStatus = async (req, res) => {
  try {
    const { status } = req.body;
    if (!['Pending', 'In Progress', 'Completed'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid status value.' });
    }

    const existing = await IssueReport.findOne({ _id: req.params.issueId, instructorId: req.user.id }).lean();
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Issue not found or unauthorized.' });
    }

    const updated = await IssueReport.findOneAndUpdate(
      { _id: req.params.issueId, instructorId: req.user.id },
      { $set: { status, isReadByInstructor: true } },
      { new: true }
    )
      .populate('learnerId', 'fullName email')
      .populate('courseId', 'title')
      .lean();

    if (status === 'Completed' && existing.status !== 'Completed') {
      await Notification.create({
        recipientId: existing.learnerId,
        courseId: existing.courseId,
        courseTitle: updated.courseId?.title || '',
        type: 'ISSUE_RESOLVED',
        section: 'general',
        issueId: String(updated._id),
        referenceId: String(updated._id),
        title: 'Your Reported Issue Has Been Resolved!',
        message: `Your reported issue, "${updated.itemTitle || 'Reported Issue'}", has been marked as completed by the instructor.`
      }).catch((err) => console.warn('Issue resolved notification error:', err.message));
    }

    return res.status(200).json({ success: true, issue: updated });
  } catch (error) {
    console.error('updateIssueStatus error:', error);
    return res.status(500).json({ success: false, message: 'Failed to update issue status.' });
  }
};
