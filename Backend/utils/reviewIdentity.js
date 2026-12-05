const mongoose = require('mongoose');

const isPopulatedUserObject = (val) =>
  Boolean(
    val &&
      typeof val === 'object' &&
      !(val instanceof mongoose.Types.ObjectId) &&
      val._bsontype !== 'ObjectId'
  );

/**
 * Resolves a reviewer's public display identity strictly from their registered user name
 * (`fullName` / `name`), never exposing `username`, `email`, or internal IDs.
 * Falls back gracefully to `'Learner'` if the user record is missing or deleted.
 */
const resolveReviewerIdentity = (learnerRecord) => {
  if (!isPopulatedUserObject(learnerRecord)) {
    return { learnerName: 'Learner', learnerAvatar: '' };
  }

  const rawFull = typeof learnerRecord.fullName === 'string' ? learnerRecord.fullName.trim() : '';
  const rawName = typeof learnerRecord.name === 'string' ? learnerRecord.name.trim() : '';
  const candidate = rawFull || rawName;

  // Never surface @handles, email strings, or values identical to a handle-only fallback
  const safeName =
    candidate && !candidate.startsWith('@') && !candidate.includes('@')
      ? candidate
      : 'Learner';

  return {
    learnerName: safeName,
    learnerAvatar: typeof learnerRecord.avatar === 'string' ? learnerRecord.avatar : ''
  };
};

/**
 * Maps a CourseReview or legacy Enrolment review document into a public-safe response
 * containing registered `learnerName` and excluding `learnerId`, `username`, and `email`.
 */
const formatPublicReview = (review, learnerOverride = null) => {
  if (!review) return null;
  const doc = typeof review.toObject === 'function' ? review.toObject() : review;

  const populatedLearner =
    learnerOverride !== null && learnerOverride !== undefined
      ? learnerOverride
      : isPopulatedUserObject(doc.learnerId)
        ? doc.learnerId
        : null;

  const { learnerName, learnerAvatar } = resolveReviewerIdentity(populatedLearner);
  const ratedAt = doc.ratedAt || doc.updatedAt || doc.createdAt || null;

  return {
    _id: doc._id,
    courseId: doc.courseId,
    rating: doc.rating,
    feedback: doc.feedback || '',
    tags: Array.isArray(doc.tags)
      ? doc.tags
      : Array.isArray(doc.feedbackTags)
        ? doc.feedbackTags
        : [],
    createdAt: doc.createdAt || ratedAt,
    updatedAt: doc.updatedAt || ratedAt,
    ratedAt,
    learnerName,
    learnerAvatar
  };
};

/**
 * Fetches course reviews strictly from the canonical `CourseReview` (`course_reviews`) collection,
 * resolves registered names in a single batch `Learner` lookup, and returns sanitized review payloads.
 * Does not synthesize reviews from orphaned `Enrolment` records when no `CourseReview` exists.
 */
const fetchAndFormatCourseReviews = async (
  courseId,
  { CourseReview, Learner }
) => {
  const courseReviews = await CourseReview.find({ courseId })
    .sort({ createdAt: -1 })
    .lean();

  if (!Array.isArray(courseReviews) || courseReviews.length === 0) {
    return [];
  }

  // Batch lookup referenced Learner records for registered `fullName` & `avatar` (never select `username`/`email`)
  const idMap = new Map();
  for (const r of courseReviews) {
    if (!r?.learnerId) continue;
    const rawId = isPopulatedUserObject(r.learnerId) ? r.learnerId._id : r.learnerId;
    if (rawId && mongoose.Types.ObjectId.isValid(rawId)) {
      idMap.set(String(rawId), rawId);
    }
  }

  const learnerIds = Array.from(idMap.values());
  const learners =
    learnerIds.length > 0
      ? await Learner.find({ _id: { $in: learnerIds } })
          .select('fullName name avatar')
          .lean()
      : [];

  const learnerById = new Map(learners.map((l) => [String(l._id), l]));

  return courseReviews.map((r) => {
    const rawId = isPopulatedUserObject(r.learnerId) ? r.learnerId._id : r.learnerId;
    const lid = rawId ? String(rawId) : '';
    const learnerDoc = lid ? learnerById.get(lid) || null : null;
    return formatPublicReview(r, learnerDoc);
  });
};

module.exports = {
  resolveReviewerIdentity,
  formatPublicReview,
  fetchAndFormatCourseReviews
};
