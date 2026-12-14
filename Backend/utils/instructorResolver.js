const mongoose = require('mongoose');
const Instructor = require('../model/Instructor');
const InstructorApplication = require('../model/InstructorApplication');

/**
 * Extract a string ID from an instructorId field (ObjectId, string, or populated object).
 */
const extractInstructorId = (instructorId) => {
  if (!instructorId) return null;
  if (typeof instructorId === 'object' && instructorId._id) {
    return String(instructorId._id);
  }
  return String(instructorId);
};

/**
 * Pick the most recently updated non-empty value between Instructor and InstructorApplication.
 */
const pickFreshest = (instDoc, appDoc, field, fallback = null) => {
  const instVal = instDoc?.[field];
  const appVal = appDoc?.[field];

  if (instVal && appVal) {
    const instTime = instDoc.updatedAt ? new Date(instDoc.updatedAt).getTime() : 0;
    const appTime = appDoc.updatedAt ? new Date(appDoc.updatedAt).getTime() : 0;
    return appTime >= instTime ? appVal : instVal;
  }
  return appVal || instVal || fallback;
};

/**
 * Batch-resolve real-time instructor info from Instructor and InstructorApplication collections.
 * Returns a Map<string, ResolvedInstructor> keyed by instructorId / applicationId.
 */
const resolveInstructorMap = async (rawIds = []) => {
  const uniqueIds = [...new Set(rawIds.map(extractInstructorId).filter((id) => id && mongoose.Types.ObjectId.isValid(id)))];
  const resultMap = new Map();
  if (uniqueIds.length === 0) return resultMap;

  const [instructorDocs, applicationDocs] = await Promise.all([
    Instructor.find({ _id: { $in: uniqueIds } })
      .select('fullName name avatar profilePhoto designation specialization bio email applicationId updatedAt')
      .lean(),
    InstructorApplication.find({
      $or: [{ instructorId: { $in: uniqueIds } }, { _id: { $in: uniqueIds } }]
    })
      .select('instructorId fullName avatar profilePhoto designation specialization bio email updatedAt')
      .lean()
  ]);

  const instById = new Map(instructorDocs.map((d) => [String(d._id), d]));
  const appByKey = new Map();
  for (const app of applicationDocs) {
    if (app._id) appByKey.set(String(app._id), app);
    if (app.instructorId) appByKey.set(String(app.instructorId), app);
  }

  for (const id of uniqueIds) {
    const instDoc = instById.get(id) || null;
    const appDoc = appByKey.get(id) || (instDoc?.applicationId ? appByKey.get(String(instDoc.applicationId)) : null) || null;

    if (!instDoc && !appDoc) continue;

    const fullName = pickFreshest(instDoc, appDoc, 'fullName') || instDoc?.name || 'UpSkillr Instructor';
    const avatar =
      pickFreshest(instDoc, appDoc, 'avatar') ||
      pickFreshest(instDoc, appDoc, 'profilePhoto') ||
      null;
    const designation =
      pickFreshest(instDoc, appDoc, 'designation') ||
      pickFreshest(instDoc, appDoc, 'specialization') ||
      'Software Engineer';
    const bio = pickFreshest(instDoc, appDoc, 'bio', '');
    const email = pickFreshest(instDoc, appDoc, 'email', '');

    resultMap.set(id, {
      _id: instDoc?._id || appDoc?.instructorId || appDoc?._id || id,
      applicationId: appDoc?._id || instDoc?.applicationId || null,
      name: fullName,
      fullName,
      avatar,
      designation,
      bio,
      email
    });
  }

  return resultMap;
};

/**
 * Hydrate an array of course objects with real-time instructor info from Instructor / InstructorApplication.
 * Falls back to existing course fields only if neither collection has a record.
 */
const attachResolvedInstructorToCourses = async (courses = []) => {
  if (!Array.isArray(courses) || courses.length === 0) return courses;

  const instructorMap = await resolveInstructorMap(courses.map((c) => c?.instructorId));

  for (const c of courses) {
    if (!c) continue;
    const instKey = extractInstructorId(c.instructorId);
    const resolved = instKey ? instructorMap.get(instKey) : null;

    if (resolved) {
      c.instructorName = resolved.fullName;
      c.instructorAvatar = resolved.avatar;
      c.instructorDesignation = resolved.designation;
      c.instructor = {
        _id: resolved._id,
        name: resolved.fullName,
        fullName: resolved.fullName,
        avatar: resolved.avatar,
        designation: resolved.designation,
        bio: resolved.bio
      };
    } else {
      const fallbackName = c.instructorName || 'UpSkillr Instructor';
      const fallbackAvatar = c.instructorAvatar || null;
      const fallbackDesignation = c.instructorDesignation || 'Software Engineer';
      c.instructorName = fallbackName;
      c.instructorAvatar = fallbackAvatar;
      c.instructorDesignation = fallbackDesignation;
      c.instructor = {
        _id: instKey || null,
        name: fallbackName,
        fullName: fallbackName,
        avatar: fallbackAvatar,
        designation: fallbackDesignation,
        bio: ''
      };
    }
  }

  return courses;
};

module.exports = {
  extractInstructorId,
  resolveInstructorMap,
  attachResolvedInstructorToCourses
};
