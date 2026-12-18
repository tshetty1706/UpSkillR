const mongoose = require('mongoose');
const Bookmark = require('../model/Bookmark');
const Course = require('../model/Course');
const Enrolment = require('../model/Enrolment');

const escapeRegex = (val) => String(val).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Validates that an optional destination folderId is syntactically valid and owned by learnerId.
 * Rejects invalid ObjectIds and cross-learner folder access explicitly.
 */
const validateOwnedFolder = async (folderId, learnerId) => {
  if (folderId === undefined || folderId === null || folderId === '' || folderId === 'unorganized') {
    return { valid: true, folderId: null };
  }
  if (!mongoose.Types.ObjectId.isValid(folderId)) {
    return { valid: false, status: 400, message: 'Invalid folder ID.' };
  }
  const folder = await Bookmark.findOne({ _id: folderId, learnerId, type: 'folder' })
    .select('_id name description')
    .lean();
  if (!folder) {
    return { valid: false, status: 404, message: 'Folder not found or access denied.' };
  }
  return { valid: true, folderId: folder._id, folder };
};

// ═════════════════════════════════════════════════════════════════════════════
// 1. FOLDER MANAGEMENT (Stored in `bookmarks` with type === 'folder')
// ═════════════════════════════════════════════════════════════════════════════

exports.getFolders = async (req, res) => {
  try {
    const learnerId = req.user.id;
    const learnerObjId = new mongoose.Types.ObjectId(learnerId);

    const [folders, countAgg] = await Promise.all([
      Bookmark.find({ learnerId, type: 'folder' })
        .select('_id learnerId name description createdAt updatedAt')
        .sort({ createdAt: -1 })
        .lean(),
      Bookmark.aggregate([
        { $match: { learnerId: learnerObjId, type: { $in: ['bookmark', 'note'] } } },
        { $group: { _id: { folderId: '$folderId', type: '$type' }, count: { $sum: 1 } } }
      ])
    ]);

    const folderCountMap = new Map();
    let unorganizedBookmarksCount = 0;
    let unorganizedNotesCount = 0;

    for (const row of countAgg) {
      const fId = row._id?.folderId ? String(row._id.folderId) : null;
      const itemType = row._id?.type;
      if (!fId) {
        if (itemType === 'bookmark') unorganizedBookmarksCount += row.count;
        else if (itemType === 'note') unorganizedNotesCount += row.count;
      } else {
        const prev = folderCountMap.get(fId) || { bookmarksCount: 0, notesCount: 0 };
        if (itemType === 'bookmark') prev.bookmarksCount += row.count;
        else if (itemType === 'note') prev.notesCount += row.count;
        folderCountMap.set(fId, prev);
      }
    }

    const enrichedFolders = folders.map((folder) => {
      const counts = folderCountMap.get(String(folder._id)) || { bookmarksCount: 0, notesCount: 0 };
      return {
        ...folder,
        bookmarksCount: counts.bookmarksCount,
        notesCount: counts.notesCount,
        totalCount: counts.bookmarksCount + counts.notesCount
      };
    });

    return res.status(200).json({
      success: true,
      count: enrichedFolders.length,
      folders: enrichedFolders,
      unorganized: {
        bookmarksCount: unorganizedBookmarksCount,
        notesCount: unorganizedNotesCount,
        totalCount: unorganizedBookmarksCount + unorganizedNotesCount
      }
    });
  } catch (err) {
    console.error('getFolders error:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve folders.' });
  }
};

exports.createFolder = async (req, res) => {
  try {
    const learnerId = req.user.id;
    const { name, description = '' } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: 'Folder name is required.' });
    }

    const trimmedName = name.trim();

    const existing = await Bookmark.findOne({
      type: 'folder',
      learnerId,
      name: { $regex: new RegExp(`^${escapeRegex(trimmedName)}$`, 'i') }
    });

    if (existing) {
      return res.status(400).json({ success: false, message: 'A folder with this name already exists.' });
    }

    const folder = await Bookmark.create({
      type: 'folder',
      learnerId,
      name: trimmedName,
      description: description ? description.trim() : ''
    });

    return res.status(201).json({
      success: true,
      folder: {
        ...folder.toObject(),
        bookmarksCount: 0,
        notesCount: 0,
        totalCount: 0
      },
      message: 'Folder created successfully.'
    });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(400).json({ success: false, message: 'A folder with this name already exists.' });
    }
    console.error('createFolder error:', err);
    return res.status(500).json({ success: false, message: 'Failed to create folder.' });
  }
};

exports.updateFolder = async (req, res) => {
  try {
    const learnerId = req.user.id;
    const { id } = req.params;
    const { name, description } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid folder ID.' });
    }

    const folder = await Bookmark.findOne({ _id: id, learnerId, type: 'folder' });
    if (!folder) {
      return res.status(404).json({ success: false, message: 'Folder not found.' });
    }

    if (name !== undefined) {
      const trimmedName = String(name || '').trim();
      if (!trimmedName) {
        return res.status(400).json({ success: false, message: 'Folder name is required.' });
      }
      const duplicate = await Bookmark.findOne({
        type: 'folder',
        learnerId,
        _id: { $ne: id },
        name: { $regex: new RegExp(`^${escapeRegex(trimmedName)}$`, 'i') }
      });
      if (duplicate) {
        return res.status(400).json({ success: false, message: 'Another folder with this name already exists.' });
      }
      folder.name = trimmedName;
    }

    if (description !== undefined) {
      folder.description = String(description || '').trim();
    }

    folder.updatedAt = new Date();
    await folder.save();

    const [bookmarksCount, notesCount] = await Promise.all([
      Bookmark.countDocuments({ learnerId, type: 'bookmark', folderId: folder._id }),
      Bookmark.countDocuments({ learnerId, type: 'note', folderId: folder._id })
    ]);

    return res.status(200).json({
      success: true,
      folder: {
        ...folder.toObject(),
        bookmarksCount,
        notesCount,
        totalCount: bookmarksCount + notesCount
      },
      message: 'Folder updated successfully.'
    });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(400).json({ success: false, message: 'Another folder with this name already exists.' });
    }
    console.error('updateFolder error:', err);
    return res.status(500).json({ success: false, message: 'Failed to update folder.' });
  }
};

exports.deleteFolder = async (req, res) => {
  try {
    const learnerId = req.user.id;
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid folder ID.' });
    }

    const folder = await Bookmark.findOne({ _id: id, learnerId, type: 'folder' });
    if (!folder) {
      return res.status(404).json({ success: false, message: 'Folder not found.' });
    }

    // Safely move all bookmarks and personal notes in this folder back to unfiled (folderId = null)
    await Bookmark.updateMany(
      { learnerId, type: { $in: ['bookmark', 'note'] }, folderId: id },
      { $set: { folderId: null, updatedAt: new Date() } }
    );

    await Bookmark.findOneAndDelete({ _id: id, learnerId, type: 'folder' });

    return res.status(200).json({
      success: true,
      message: 'Folder deleted and all saved items moved to Unorganized.'
    });
  } catch (err) {
    console.error('deleteFolder error:', err);
    return res.status(500).json({ success: false, message: 'Failed to delete folder.' });
  }
};

// ═════════════════════════════════════════════════════════════════════════════
// 2. BOOKMARKS CRUD & WORKSPACE INTEGRATION (type === 'bookmark')
// ═════════════════════════════════════════════════════════════════════════════

exports.getBookmarks = async (req, res) => {
  try {
    const learnerId = req.user.id;
    const { courseId, resourceType, folderId, search } = req.query;

    const query = { learnerId, type: 'bookmark' };

    if (courseId && courseId !== 'all') {
      query.courseId = courseId;
    }

    if (resourceType && resourceType !== 'all') {
      if (resourceType === 'notes' || resourceType === 'note') {
        query.resourceType = { $in: ['note', 'article', 'lesson'] };
      } else if (resourceType === 'videos' || resourceType === 'video') {
        query.resourceType = 'video';
      } else if (resourceType === 'quizzes' || resourceType === 'quiz') {
        query.resourceType = 'quiz';
      } else {
        query.resourceType = resourceType;
      }
    }

    if (folderId) {
      if (folderId === 'unorganized') {
        query.folderId = null;
      } else if (mongoose.Types.ObjectId.isValid(folderId)) {
        query.folderId = folderId;
      } else {
        return res.status(400).json({ success: false, message: 'Invalid folder ID.' });
      }
    }

    if (search && search.trim()) {
      const searchRegex = new RegExp(escapeRegex(search.trim()), 'i');
      query.$or = [
        { title: searchRegex },
        { courseTitle: searchRegex },
        { moduleTitle: searchRegex },
        { lessonTitle: searchRegex },
        { contentPreview: searchRegex }
      ];
    }

    const pageNum = Math.max(1, parseInt(req.query.page, 10) || 1);
    const hasLimit = req.query.limit !== undefined || req.query.page !== undefined;
    const limitNum = hasLimit ? Math.min(Math.max(1, parseInt(req.query.limit, 10) || 30), 100) : 100;
    const skip = (pageNum - 1) * limitNum;

    const [bookmarks, total] = await Promise.all([
      Bookmark.find(query)
        .select('_id type learnerId folderId courseId courseTitle resourceId resourceType moduleId moduleTitle lessonId lessonTitle title contentPreview thumbnail url category duration totalMarks totalQuestions createdAt updatedAt')
        .populate('folderId', '_id name description')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      hasLimit ? Bookmark.countDocuments(query) : Promise.resolve(null)
    ]);

    const totalCount = total !== null ? total : bookmarks.length;

    return res.status(200).json({
      success: true,
      count: totalCount,
      bookmarks,
      pagination: {
        currentPage: pageNum,
        limit: limitNum,
        total: totalCount,
        totalPages: Math.max(1, Math.ceil(totalCount / limitNum))
      }
    });
  } catch (err) {
    console.error('getBookmarks error:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve bookmarks.' });
  }
};

exports.checkBookmarkStatus = async (req, res) => {
  try {
    const learnerId = req.user.id;
    const { courseId, resourceId, resourceType } = req.query;

    if (!courseId) {
      return res.status(400).json({ success: false, message: 'courseId is required.' });
    }

    const query = { learnerId, type: 'bookmark', courseId };
    if (resourceId) query.resourceId = resourceId;
    if (resourceType) query.resourceType = resourceType.toLowerCase();

    const existing = await Bookmark.findOne(query).select('_id folderId').lean();

    return res.status(200).json({
      success: true,
      isBookmarked: Boolean(existing),
      bookmarkId: existing?._id || null,
      folderId: existing?.folderId || null
    });
  } catch (err) {
    console.error('checkBookmarkStatus error:', err);
    return res.status(500).json({ success: false, message: 'Failed to verify bookmark status.' });
  }
};

exports.addOrToggleBookmark = async (req, res) => {
  try {
    const learnerId = req.user.id;
    const {
      courseId,
      resourceId = null,
      resourceType = 'lesson',
      title,
      courseTitle,
      courseThumbnail,
      category,
      moduleId = null,
      moduleTitle = '',
      lessonId = null,
      lessonTitle = '',
      contentPreview = '',
      duration = '',
      totalMarks = null,
      totalQuestions = null,
      folderId = null,
      url,
      action // Optional: explicit 'add' or 'remove'
    } = req.body;

    if (!courseId || !mongoose.Types.ObjectId.isValid(courseId)) {
      return res.status(400).json({ success: false, message: 'Valid courseId is required.' });
    }

    const normType = (resourceType || 'lesson').toLowerCase();
    const normResourceId = resourceId || null;

    // Resource uniqueness key (folderId is intentionally NOT part of this identity)
    const identityQuery = {
      learnerId,
      type: 'bookmark',
      courseId,
      resourceType: normType,
      resourceId: normResourceId
    };

    const existing = await Bookmark.findOne(identityQuery);

    if (existing && action !== 'add') {
      await Bookmark.findOneAndDelete({ _id: existing._id, learnerId, type: 'bookmark' });
      return res.status(200).json({
        success: true,
        action: 'removed',
        isBookmarked: false,
        message: 'Removed from bookmarks.'
      });
    }

    // Enforce folder ownership & ID validity before creating or moving
    const folderCheck = await validateOwnedFolder(folderId, learnerId);
    if (!folderCheck.valid) {
      return res.status(folderCheck.status).json({ success: false, message: folderCheck.message });
    }
    const validFolderId = folderCheck.folderId;

    // Resolve course metadata if missing
    let resolvedTitle = title;
    let resolvedCourseTitle = courseTitle;
    let resolvedThumb = courseThumbnail;
    let resolvedCategory = category;

    if (!resolvedCourseTitle || !resolvedThumb) {
      const course = await Course.findById(courseId).select('title thumbnail category').lean();
      if (course) {
        resolvedCourseTitle = resolvedCourseTitle || course.title;
        resolvedTitle = resolvedTitle || course.title;
        resolvedThumb = resolvedThumb || course.thumbnail;
        resolvedCategory = resolvedCategory || course.category;
      }
    }

    // Update existing single bookmark record in place (Scenario B / C / D: no duplicate created)
    if (existing && action === 'add') {
      existing.folderId = validFolderId;
      if (resolvedTitle) existing.title = resolvedTitle;
      if (contentPreview) existing.contentPreview = String(contentPreview).slice(0, 300);
      existing.updatedAt = new Date();
      await existing.save();

      const populatedExisting = await Bookmark.findById(existing._id)
        .populate('folderId', '_id name description');

      return res.status(200).json({
        success: true,
        action: 'updated',
        isBookmarked: true,
        bookmark: populatedExisting,
        message: 'Bookmark updated.'
      });
    }

    const resolvedUrl = url || `/learn/${courseId}`;

    let bookmark;
    let wasRaceUpdated = false;
    try {
      bookmark = await Bookmark.create({
        type: 'bookmark',
        learnerId,
        courseId,
        resourceId: normResourceId,
        resourceType: normType,
        title: resolvedTitle || lessonTitle || 'Bookmarked Resource',
        courseTitle: resolvedCourseTitle || 'Course',
        courseThumbnail: resolvedThumb || '',
        category: resolvedCategory || 'General',
        moduleId,
        moduleTitle,
        lessonId,
        lessonTitle,
        contentPreview: contentPreview ? String(contentPreview).slice(0, 300) : '',
        duration,
        totalMarks,
        totalQuestions,
        folderId: validFolderId,
        url: resolvedUrl
      });
    } catch (createErr) {
      // Concurrency safety: if a simultaneous request created the bookmark first, update it in place
      if (createErr?.code === 11000) {
        bookmark = await Bookmark.findOneAndUpdate(
          identityQuery,
          {
            $set: {
              folderId: validFolderId,
              ...(resolvedTitle ? { title: resolvedTitle } : {}),
              updatedAt: new Date()
            }
          },
          { new: true }
        );
        wasRaceUpdated = Boolean(bookmark);
        if (!bookmark) throw createErr;
      } else {
        throw createErr;
      }
    }

    const populated = await Bookmark.findById(bookmark._id).populate('folderId', '_id name description');

    if (!wasRaceUpdated) {
      try {
        const { logLearnerActivity } = require('../services/activityService');
        logLearnerActivity(learnerId, {
          activityType: 'bookmark_added',
          title: 'Bookmark Added',
          description: `Bookmarked "${resolvedTitle || lessonTitle || 'Resource'}" to learning library`,
          courseId,
          courseTitle: resolvedCourseTitle || 'Course',
          moduleId,
          moduleTitle,
          lessonId,
          lessonTitle,
          referenceId: `bm_${bookmark._id}`,
          points: 0,
          metadata: { resourceType: normType },
          createdAt: new Date()
        }).catch(() => {});
      } catch (_) {}
    }

    return res.status(wasRaceUpdated ? 200 : 201).json({
      success: true,
      action: wasRaceUpdated ? 'updated' : 'added',
      isBookmarked: true,
      bookmark: populated,
      message: wasRaceUpdated ? 'Bookmark updated.' : 'Saved to My Learning Library.'
    });
  } catch (err) {
    console.error('addOrToggleBookmark error:', err);
    return res.status(500).json({ success: false, message: 'Failed to save bookmark.' });
  }
};

exports.moveBookmarkToFolder = async (req, res) => {
  try {
    const learnerId = req.user.id;
    const { id } = req.params;
    const { folderId } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid bookmark ID.' });
    }

    const bookmark = await Bookmark.findOne({ _id: id, learnerId, type: 'bookmark' });
    if (!bookmark) {
      return res.status(404).json({ success: false, message: 'Bookmark not found.' });
    }

    const folderCheck = await validateOwnedFolder(folderId, learnerId);
    if (!folderCheck.valid) {
      return res.status(folderCheck.status).json({ success: false, message: folderCheck.message });
    }
    const validFolderId = folderCheck.folderId;

    // Move in place: update folderId on the single bookmark document
    bookmark.folderId = validFolderId;
    bookmark.updatedAt = new Date();
    await bookmark.save();

    const populated = await Bookmark.findById(bookmark._id).populate('folderId', '_id name description');

    return res.status(200).json({
      success: true,
      bookmark: populated,
      message: validFolderId ? 'Bookmark moved to folder.' : 'Bookmark moved to Unorganized.'
    });
  } catch (err) {
    console.error('moveBookmarkToFolder error:', err);
    return res.status(500).json({ success: false, message: 'Failed to move bookmark.' });
  }
};

exports.deleteBookmark = async (req, res) => {
  try {
    const learnerId = req.user.id;
    const { id } = req.params;
    const { courseId, resourceId, resourceType } = req.query;

    if (id) {
      if (!mongoose.Types.ObjectId.isValid(id)) {
        return res.status(400).json({ success: false, message: 'Invalid bookmark ID.' });
      }
      await Bookmark.findOneAndDelete({ _id: id, learnerId, type: 'bookmark' });
    } else if (courseId) {
      const q = { learnerId, type: 'bookmark', courseId };
      if (resourceType) q.resourceType = resourceType.toLowerCase();
      if (resourceId) q.resourceId = resourceId;
      await Bookmark.findOneAndDelete(q);
    } else {
      return res.status(400).json({ success: false, message: 'Bookmark ID or resource parameters required.' });
    }

    return res.status(200).json({ success: true, message: 'Bookmark removed successfully.' });
  } catch (err) {
    console.error('deleteBookmark error:', err);
    return res.status(500).json({ success: false, message: 'Failed to remove bookmark.' });
  }
};

// ═════════════════════════════════════════════════════════════════════════════
// 3. PERSONAL NOTES CRUD (Stored in `bookmarks` with type === 'note')
// ═════════════════════════════════════════════════════════════════════════════

exports.getNotes = async (req, res) => {
  try {
    const learnerId = req.user.id;
    const { courseId, folderId, search } = req.query;

    const query = { learnerId, type: 'note' };

    if (courseId && courseId !== 'all') {
      query.courseId = courseId;
    }

    if (folderId) {
      if (folderId === 'unorganized') {
        query.folderId = null;
      } else if (mongoose.Types.ObjectId.isValid(folderId)) {
        query.folderId = folderId;
      } else {
        return res.status(400).json({ success: false, message: 'Invalid folder ID.' });
      }
    }

    if (search && search.trim()) {
      const searchRegex = new RegExp(escapeRegex(search.trim()), 'i');
      query.$or = [
        { title: searchRegex },
        { content: searchRegex },
        { courseTitle: searchRegex },
        { moduleTitle: searchRegex },
        { lessonTitle: searchRegex }
      ];
    }

    const pageNum = Math.max(1, parseInt(req.query.page, 10) || 1);
    const hasLimit = req.query.limit !== undefined || req.query.page !== undefined;
    const limitNum = hasLimit ? Math.min(Math.max(1, parseInt(req.query.limit, 10) || 30), 100) : 100;
    const skip = (pageNum - 1) * limitNum;

    const [notes, total] = await Promise.all([
      Bookmark.find(query)
        .select('_id type learnerId folderId courseId courseTitle moduleId moduleTitle lessonId lessonTitle title content url createdAt updatedAt')
        .populate('folderId', '_id name description')
        .sort({ updatedAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      hasLimit ? Bookmark.countDocuments(query) : Promise.resolve(null)
    ]);

    const totalCount = total !== null ? total : notes.length;

    return res.status(200).json({
      success: true,
      count: totalCount,
      notes,
      pagination: {
        currentPage: pageNum,
        limit: limitNum,
        total: totalCount,
        totalPages: Math.max(1, Math.ceil(totalCount / limitNum))
      }
    });
  } catch (err) {
    console.error('getNotes error:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve personal notes.' });
  }
};

exports.getNoteById = async (req, res) => {
  try {
    const learnerId = req.user.id;
    const { id } = req.params;

    if (!id || id === 'undefined' || id === 'null' || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or missing note ID'
      });
    }

    const note = await Bookmark.findOne({ _id: id, learnerId, type: 'note' })
      .populate('folderId', '_id name description')
      .lean();

    if (!note) {
      return res.status(404).json({ success: false, message: 'Note not found or access denied.' });
    }

    return res.status(200).json({ success: true, note });
  } catch (err) {
    console.error('getNoteById error:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve note.' });
  }
};

exports.createNote = async (req, res) => {
  try {
    const learnerId = req.user.id;
    const {
      title,
      content,
      courseId = null,
      courseTitle = '',
      moduleId = null,
      moduleTitle = '',
      lessonId = null,
      lessonTitle = '',
      folderId = null,
      url = ''
    } = req.body;

    if (!title || !title.trim()) {
      return res.status(400).json({ success: false, message: 'Note title is required.' });
    }

    if (!content || !content.trim()) {
      return res.status(400).json({ success: false, message: 'Note content is required.' });
    }

    const folderCheck = await validateOwnedFolder(folderId, learnerId);
    if (!folderCheck.valid) {
      return res.status(folderCheck.status).json({ success: false, message: folderCheck.message });
    }

    let resolvedCourseTitle = courseTitle;
    let validCourseId = null;

    if (courseId && mongoose.Types.ObjectId.isValid(courseId)) {
      validCourseId = courseId;
      if (!resolvedCourseTitle) {
        const c = await Course.findById(courseId).select('title').lean();
        if (c) resolvedCourseTitle = c.title;
      }
    }

    const note = await Bookmark.create({
      type: 'note',
      learnerId,
      title: title.trim(),
      content: content.trim(),
      courseId: validCourseId,
      courseTitle: resolvedCourseTitle ? resolvedCourseTitle.trim() : '',
      moduleId,
      moduleTitle: moduleTitle ? moduleTitle.trim() : '',
      lessonId,
      lessonTitle: lessonTitle ? lessonTitle.trim() : '',
      folderId: folderCheck.folderId,
      url: url || (validCourseId ? `/learn/${validCourseId}` : '')
    });

    const populated = await Bookmark.findById(note._id).populate('folderId', '_id name description');

    try {
      const { logLearnerActivity } = require('../services/activityService');
      logLearnerActivity(learnerId, {
        activityType: 'note_created',
        title: 'Personal Note Created',
        description: `Created personal note: "${title.trim()}"`,
        courseId: validCourseId,
        courseTitle: resolvedCourseTitle ? resolvedCourseTitle.trim() : '',
        moduleId,
        moduleTitle: moduleTitle ? moduleTitle.trim() : '',
        lessonId,
        lessonTitle: lessonTitle ? lessonTitle.trim() : '',
        referenceId: `note_${note._id}`,
        points: 0,
        createdAt: new Date()
      }).catch(() => {});
    } catch (_) {}

    return res.status(201).json({
      success: true,
      note: populated,
      message: 'Personal note saved.'
    });
  } catch (err) {
    console.error('createNote error:', err);
    return res.status(500).json({ success: false, message: 'Failed to save personal note.' });
  }
};

exports.updateNote = async (req, res) => {
  try {
    const learnerId = req.user.id;
    const { id } = req.params;

    if (!id || id === 'undefined' || id === 'null' || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or missing note ID'
      });
    }

    const {
      title,
      content,
      courseId,
      courseTitle,
      moduleId,
      moduleTitle,
      lessonId,
      lessonTitle,
      folderId,
      url
    } = req.body;

    const note = await Bookmark.findOne({ _id: id, learnerId, type: 'note' });
    if (!note) {
      return res.status(404).json({ success: false, message: 'Note not found or access denied.' });
    }

    if (folderId !== undefined) {
      const folderCheck = await validateOwnedFolder(folderId, learnerId);
      if (!folderCheck.valid) {
        return res.status(folderCheck.status).json({ success: false, message: folderCheck.message });
      }
      note.folderId = folderCheck.folderId;
    }

    if (title !== undefined) {
      if (!title.trim()) {
        return res.status(400).json({ success: false, message: 'Note title cannot be empty.' });
      }
      note.title = title.trim();
    }

    if (content !== undefined) {
      if (!content.trim()) {
        return res.status(400).json({ success: false, message: 'Note content cannot be empty.' });
      }
      note.content = content.trim();
    }

    if (courseId !== undefined) {
      if (courseId && mongoose.Types.ObjectId.isValid(courseId)) {
        note.courseId = courseId;
        if (!courseTitle) {
          const c = await Course.findById(courseId).select('title').lean();
          if (c) note.courseTitle = c.title;
        } else {
          note.courseTitle = courseTitle.trim();
        }
      } else {
        note.courseId = null;
        note.courseTitle = '';
      }
    }

    if (moduleId !== undefined) note.moduleId = moduleId;
    if (moduleTitle !== undefined) note.moduleTitle = moduleTitle ? moduleTitle.trim() : '';
    if (lessonId !== undefined) note.lessonId = lessonId;
    if (lessonTitle !== undefined) note.lessonTitle = lessonTitle ? lessonTitle.trim() : '';
    if (url !== undefined) note.url = url;

    note.updatedAt = new Date();
    await note.save();

    const populated = await Bookmark.findById(note._id).populate('folderId', '_id name description');

    return res.status(200).json({
      success: true,
      note: populated,
      message: 'Note updated successfully.'
    });
  } catch (err) {
    console.error('updateNote error:', err);
    return res.status(500).json({ success: false, message: 'Failed to update note.' });
  }
};

exports.deleteNote = async (req, res) => {
  try {
    const learnerId = req.user.id;
    const { id } = req.params;

    if (!id || id === 'undefined' || id === 'null' || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or missing note ID'
      });
    }

    const note = await Bookmark.findOneAndDelete({ _id: id, learnerId, type: 'note' });
    if (!note) {
      return res.status(404).json({ success: false, message: 'Note not found or access denied.' });
    }

    return res.status(200).json({
      success: true,
      message: 'Personal note deleted successfully.'
    });
  } catch (err) {
    console.error('deleteNote error:', err);
    return res.status(500).json({ success: false, message: 'Failed to delete note.' });
  }
};

// ═════════════════════════════════════════════════════════════════════════════
// 4. ENROLLED COURSES FOR LIBRARY FILTER
// ═════════════════════════════════════════════════════════════════════════════

exports.getLibraryCourses = async (req, res) => {
  try {
    const learnerId = req.user.id;

    const [enrolments, libraryCourseIds] = await Promise.all([
      Enrolment.find({ learnerId })
        .select('courseId courseTitle')
        .populate('courseId', '_id title thumbnail category')
        .lean(),
      Bookmark.distinct('courseId', {
        learnerId,
        type: { $in: ['bookmark', 'note'] },
        courseId: { $ne: null }
      })
    ]);

    const coursesMap = new Map();

    for (const e of enrolments) {
      if (e.courseId && e.courseId._id) {
        const c = e.courseId;
        coursesMap.set(String(c._id), {
          _id: c._id,
          title: c.title,
          thumbnail: c.thumbnail,
          category: c.category || 'General'
        });
      } else if (e.courseId) {
        coursesMap.set(String(e.courseId), {
          _id: e.courseId,
          title: e.courseTitle || 'Course',
          thumbnail: '',
          category: 'General'
        });
      }
    }

    const missingCourseIds = libraryCourseIds.filter((cId) => cId && !coursesMap.has(String(cId)));
    if (missingCourseIds.length > 0) {
      const missingCourses = await Course.find({ _id: { $in: missingCourseIds } })
        .select('_id title thumbnail category')
        .lean();
      for (const c of missingCourses) {
        coursesMap.set(String(c._id), {
          _id: c._id,
          title: c.title,
          thumbnail: c.thumbnail,
          category: c.category || 'General'
        });
      }
    }

    return res.status(200).json({
      success: true,
      courses: Array.from(coursesMap.values())
    });
  } catch (err) {
    console.error('getLibraryCourses error:', err);
    return res.status(500).json({ success: false, message: 'Failed to fetch library courses.' });
  }
};
