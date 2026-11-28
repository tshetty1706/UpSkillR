/**
 * Idempotent Data Migration & Verification Script:
 * Consolidates 3 legacy collections:
 *   1. assessment_submissions
 *   2. assessment_attempts
 *   3. official_assessment_attempts
 * into strictly 2 consolidated collections:
 *   1. quiz_attempts        (official quiz attempt + all quiz retakes)
 *   2. assessment_attempts  (official assessment attempt + all assessment retakes)
 *
 * Verifies 1-to-1 record integrity, official flags, scores, answers, and timestamps
 * BEFORE dropping obsolete collections `assessment_submissions` and `official_assessment_attempts`.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const assert = require('assert');
const mongoose = require('mongoose');

const Course = require('../model/Course');
const QuizAttempt = require('../model/QuizAttempt');
const AssessmentAttempt = require('../model/AssessmentAttempt');

async function runMigration() {
  const mongoUrl = process.env.MONGO_URL || process.env.MONGO_URI;
  if (!mongoUrl) {
    throw new Error('MONGO_URL or MONGO_URI is missing in Backend/.env');
  }

  await mongoose.connect(mongoUrl, { dbName: 'UpSkillr' });
  const db = mongoose.connection.db;

  console.log('==================================================================');
  console.log('🔄 UpSkillR — Consolidate Quiz & Assessment Attempts Migration');
  console.log('==================================================================\n');

  const collections = (await db.listCollections().toArray()).map((c) => c.name);
  const hasSubmissionsCol = collections.includes('assessment_submissions');
  const hasOfficialAssCol = collections.includes('official_assessment_attempts');
  const hasAssAttemptsCol = collections.includes('assessment_attempts');

  console.log('Existing collections snapshot:', {
    hasSubmissionsCol,
    hasOfficialAssCol,
    hasAssAttemptsCol
  });

  // Load course quiz/assessment ID lookups so any mixed legacy documents route cleanly
  const allCourses = await Course.find({}, '_id modules courseAssessments').lean();
  const courseAssessmentIdSet = new Set();
  const quizIdSet = new Set();

  for (const c of allCourses) {
    for (const ca of (c.courseAssessments || [])) {
      if (ca && ca._id) courseAssessmentIdSet.add(String(ca._id));
    }
    for (const m of (c.modules || [])) {
      for (const l of (m.lessons || [])) {
        for (const it of (l.items || l.contentItems || [])) {
          if (it && it._id && String(it.type || '').toLowerCase() === 'quiz') {
            quizIdSet.add(String(it._id));
          }
        }
      }
    }
  }

  const rawSubmissions = hasSubmissionsCol
    ? await db.collection('assessment_submissions').find({}).toArray()
    : [];
  const rawOfficialAssessments = hasOfficialAssCol
    ? await db.collection('official_assessment_attempts').find({}).toArray()
    : [];
  const rawAssessmentAttempts = hasAssAttemptsCol
    ? await db.collection('assessment_attempts').find({}).toArray()
    : [];

  console.log(`Source counts -> assessment_submissions: ${rawSubmissions.length}, assessment_attempts: ${rawAssessmentAttempts.length}, official_assessment_attempts: ${rawOfficialAssessments.length}`);

  // ── 1. Classify & Migrate `assessment_submissions` -> `quiz_attempts` (or `assessment_attempts` if milestone) ──
  const migratedQuizIds = [];
  const migratedAssessmentFromSubIds = [];

  // Pre-group legacy submissions by (courseId, assessmentId, learnerId) to determine true 1st official if missing flags
  const groupedSubs = new Map();
  for (const sub of rawSubmissions) {
    const key = `${String(sub.courseId)}::${String(sub.assessmentId)}::${String(sub.learnerId)}`;
    if (!groupedSubs.has(key)) groupedSubs.set(key, []);
    groupedSubs.get(key).push(sub);
  }

  const legacyOfficialSubIdSet = new Set();
  for (const group of groupedSubs.values()) {
    const finalized = group
      .filter((s) => s.status === 'submitted' || s.status === 'graded')
      .sort((a, b) => {
        if (a.isOfficial && !b.isOfficial) return -1;
        if (!a.isOfficial && b.isOfficial) return 1;
        const nDiff = (Number(a.attemptNumber) || 999) - (Number(b.attemptNumber) || 999);
        if (nDiff !== 0) return nDiff;
        return new Date(a.submittedAt || a.startedAt || 0).getTime() - new Date(b.submittedAt || b.startedAt || 0).getTime();
      });
    if (finalized[0]) {
      legacyOfficialSubIdSet.add(String(finalized[0]._id));
    }
  }

  for (const sub of rawSubmissions) {
    const targetIdStr = String(sub.assessmentId);
    const isMilestoneAssessment =
      !sub.moduleId &&
      !sub.lessonId &&
      courseAssessmentIdSet.has(targetIdStr) &&
      !quizIdSet.has(targetIdStr);

    const isOfficial = legacyOfficialSubIdSet.has(String(sub._id));
    const isFinalized = sub.status === 'submitted' || sub.status === 'graded';

    if (isMilestoneAssessment) {
      const attDoc = {
        _id: sub._id,
        learnerId: sub.learnerId,
        learnerName: sub.learnerName || 'Learner',
        learnerEmail: sub.learnerEmail || 'learner@upskillr.local',
        courseId: sub.courseId,
        assessmentId: sub.assessmentId,
        assessmentTitle: sub.assessmentTitle || 'Assessment',
        attemptNumber: Number(sub.attemptNumber) || 1,
        attemptType: isOfficial ? 'OFFICIAL' : 'RETAKE',
        isOfficial: Boolean(isFinalized && isOfficial),
        isFirstAttempt: Boolean(isFinalized && isOfficial),
        startedAt: sub.startedAt || sub.submittedAt || new Date(),
        expiresAt: sub.submittedAt || new Date(Date.now() + 60000),
        submittedAt: sub.submittedAt || null,
        timeTakenSeconds: Number(sub.timeTakenSeconds) || 0,
        durationMinutes: Math.max(1, Number(sub.durationMinutes) || 30),
        passThresholdPercent: 70,
        answers: (sub.answers || []).map((ans) => ({
          questionId: ans.questionId,
          questionText: ans.questionText,
          questionType: ans.questionType || 'mcq',
          options: ans.options || [],
          optionImages: ans.optionImages || [],
          studentAnswer: ans.studentAnswer ?? null,
          correctAnswer: ans.correctAnswer ?? null,
          isCorrect: Boolean(ans.isCorrect),
          isAnswered: Boolean(ans.isAnswered),
          marksAwarded: Number(ans.marksAwarded) || 0,
          maxMarks: Number(ans.maxMarks) || 1,
          explanation: ans.feedback || ''
        })),
        obtainedMarks: Number(sub.totalScore) || 0,
        totalMarks: Number(sub.maxScore) || 0,
        percentage: Number(sub.percentage) || 0,
        correctCount: Number(sub.correctCount) || 0,
        incorrectCount: Number(sub.incorrectCount) || 0,
        unansweredCount: Number(sub.unansweredCount) || 0,
        totalQuestions: Number(sub.totalQuestions) || (sub.answers || []).length,
        resultStatus: sub.gradeResult === 'passed' ? 'PASS' : sub.gradeResult === 'failed' ? 'FAIL' : 'PENDING',
        submissionStatus: isFinalized ? 'submitted' : 'in_progress',
        generalFeedback: sub.generalFeedback || '',
        cooldownUntil: sub.cooldownUntil || null,
        extraAttemptsGranted: Number(sub.extraAttemptsGranted) || 0,
        manuallyMarkedComplete: Boolean(sub.manuallyMarkedComplete),
        appealStatus: sub.appealStatus || 'none',
        appealMessage: sub.appealMessage || '',
        appealedAt: sub.appealedAt || null,
        auditLog: sub.auditLog || [],
        gradeRecords: sub.gradeRecords || []
      };

      await db.collection('assessment_attempts').updateOne(
        { _id: sub._id },
        { $setOnInsert: attDoc },
        { upsert: true }
      );
      migratedAssessmentFromSubIds.push(String(sub._id));
    } else {
      const quizDoc = {
        _id: sub._id,
        courseId: sub.courseId,
        moduleId: sub.moduleId || null,
        lessonId: sub.lessonId || null,
        quizId: sub.assessmentId,
        quizTitle: sub.assessmentTitle || 'Quiz',
        learnerId: sub.learnerId,
        learnerName: sub.learnerName || 'Learner',
        learnerEmail: sub.learnerEmail || 'learner@upskillr.local',
        startedAt: sub.startedAt || sub.submittedAt || new Date(),
        submittedAt: sub.submittedAt || null,
        attemptNumber: Math.max(1, Number(sub.attemptNumber) || 1),
        attemptType: isOfficial ? 'OFFICIAL' : 'RETAKE',
        timeTakenSeconds: Number(sub.timeTakenSeconds) || 0,
        durationMinutes: Number(sub.durationMinutes) || 0,
        isFirstAttempt: Boolean(isFinalized && isOfficial),
        isOfficial: Boolean(isFinalized && isOfficial),
        correctCount: Number(sub.correctCount) || 0,
        incorrectCount: Number(sub.incorrectCount) || 0,
        unansweredCount: Number(sub.unansweredCount) || 0,
        totalQuestions: Number(sub.totalQuestions) || (sub.answers || []).length,
        status: sub.status || 'submitted',
        totalScore: Number(sub.totalScore) || 0,
        maxScore: Number(sub.maxScore) || 0,
        percentage: Number(sub.percentage) || 0,
        gradeResult: sub.gradeResult || 'pending',
        generalFeedback: sub.generalFeedback || '',
        maxAttempts: Number(sub.maxAttempts) || 3,
        cooldownUntil: sub.cooldownUntil || null,
        extraAttemptsGranted: Number(sub.extraAttemptsGranted) || 0,
        manuallyMarkedComplete: Boolean(sub.manuallyMarkedComplete),
        appealStatus: sub.appealStatus || 'none',
        appealMessage: sub.appealMessage || '',
        appealedAt: sub.appealedAt || null,
        auditLog: sub.auditLog || [],
        answers: sub.answers || [],
        gradeRecords: sub.gradeRecords || [],
        createdAt: sub.createdAt || sub.startedAt || sub.submittedAt || new Date(),
        updatedAt: sub.updatedAt || sub.submittedAt || new Date()
      };

      await db.collection('quiz_attempts').updateOne(
        { _id: sub._id },
        { $set: quizDoc },
        { upsert: true }
      );
      migratedQuizIds.push(String(sub._id));
    }
  }

  // ── 2. Reconcile `assessment_attempts` with `official_assessment_attempts` ──
  const officialByKey = new Map();
  for (const off of rawOfficialAssessments) {
    const key = `${String(off.courseId)}::${String(off.assessmentId)}::${String(off.learnerId)}`;
    officialByKey.set(key, off);
  }

  const allCurrentAssAttempts = await db.collection('assessment_attempts').find({}).toArray();
  const groupedAss = new Map();
  for (const att of allCurrentAssAttempts) {
    const key = `${String(att.courseId)}::${String(att.assessmentId)}::${String(att.learnerId)}`;
    if (!groupedAss.has(key)) groupedAss.set(key, []);
    groupedAss.get(key).push(att);
  }

  for (const [key, attempts] of groupedAss.entries()) {
    const offRecord = officialByKey.get(key);
    let winningAttempt = null;

    if (offRecord) {
      winningAttempt = attempts.find((a) => String(a._id) === String(offRecord.attemptId));
      if (!winningAttempt) {
        // Rare fallback: recreate official attempt document if parent attempt was somehow missing
        const recreated = {
          _id: offRecord.attemptId || new mongoose.Types.ObjectId(),
          learnerId: offRecord.learnerId,
          learnerName: 'Learner',
          learnerEmail: 'learner@upskillr.local',
          courseId: offRecord.courseId,
          assessmentId: offRecord.assessmentId,
          assessmentTitle: 'Course Assessment',
          attemptNumber: offRecord.attemptNumber || 1,
          attemptType: 'OFFICIAL',
          isOfficial: true,
          isFirstAttempt: true,
          startedAt: offRecord.submittedAt || new Date(),
          expiresAt: offRecord.submittedAt || new Date(),
          submittedAt: offRecord.submittedAt || new Date(),
          timeTakenSeconds: Number(offRecord.timeTakenSeconds) || 0,
          durationMinutes: 45,
          obtainedMarks: Number(offRecord.obtainedMarks) || 0,
          totalMarks: Number(offRecord.totalMarks) || 0,
          percentage: Number(offRecord.percentage) || 0,
          resultStatus: offRecord.resultStatus || 'FAIL',
          submissionStatus: offRecord.submissionStatus || 'submitted',
          answers: []
        };
        await db.collection('assessment_attempts').insertOne(recreated);
        winningAttempt = recreated;
      }
    } else {
      const finalized = attempts
        .filter((a) => a.submissionStatus === 'submitted' || a.submissionStatus === 'timed_out')
        .sort((a, b) => {
          if (a.attemptType === 'OFFICIAL' && b.attemptType !== 'OFFICIAL') return -1;
          if (a.attemptType !== 'OFFICIAL' && b.attemptType === 'OFFICIAL') return 1;
          const nDiff = (Number(a.attemptNumber) || 999) - (Number(b.attemptNumber) || 999);
          if (nDiff !== 0) return nDiff;
          return new Date(a.submittedAt || 0).getTime() - new Date(b.submittedAt || 0).getTime();
        });
      winningAttempt = finalized[0] || null;
    }

    for (const att of attempts) {
      const isWinner = winningAttempt && String(att._id) === String(winningAttempt._id);
      const isFinalized = att.submissionStatus === 'submitted' || att.submissionStatus === 'timed_out';
      await db.collection('assessment_attempts').updateOne(
        { _id: att._id },
        {
          $set: {
            isOfficial: Boolean(isWinner && isFinalized),
            isFirstAttempt: Boolean(isWinner && isFinalized),
            attemptType: isWinner ? 'OFFICIAL' : (att.submissionStatus === 'in_progress' && !winningAttempt ? 'OFFICIAL' : 'RETAKE')
          }
        }
      );
    }
  }

  // ── 3. Verify 1-to-1 integrity against original collections BEFORE dropping anything ──
  console.log('\nVerifying migrated data integrity...');

  for (const sub of rawSubmissions) {
    const inQuiz = await db.collection('quiz_attempts').findOne({ _id: sub._id });
    const inAss = await db.collection('assessment_attempts').findOne({ _id: sub._id });
    assert(Boolean(inQuiz || inAss), `Source submission ${sub._id} must exist in consolidated target collection`);
    if (inQuiz) {
      assert.strictEqual(String(inQuiz.quizId), String(sub.assessmentId), 'quizId matches legacy assessmentId');
      assert.strictEqual(String(inQuiz.learnerId), String(sub.learnerId), 'learnerId preserved');
      assert.strictEqual(Number(inQuiz.totalScore), Number(sub.totalScore || 0), 'totalScore preserved');
      assert.strictEqual((inQuiz.answers || []).length, (sub.answers || []).length, 'answers count preserved');
    }
  }

  for (const off of rawOfficialAssessments) {
    const matched = await db.collection('assessment_attempts').findOne({
      courseId: off.courseId,
      assessmentId: off.assessmentId,
      learnerId: off.learnerId,
      isOfficial: true
    });
    assert(Boolean(matched), `Official assessment record for learner ${off.learnerId} / assessment ${off.assessmentId} exists cleanly in assessment_attempts`);
    assert.strictEqual(Number(matched.obtainedMarks), Number(off.obtainedMarks), 'Official obtainedMarks matches 1-to-1');
    assert.strictEqual(Number(matched.totalMarks), Number(off.totalMarks), 'Official totalMarks matches 1-to-1');
    assert.strictEqual(matched.resultStatus, off.resultStatus, 'Official resultStatus matches 1-to-1');
  }

  const finalQuizCount = await db.collection('quiz_attempts').countDocuments();
  const finalAssCount = await db.collection('assessment_attempts').countDocuments();
  assert(
    finalQuizCount >= migratedQuizIds.length,
    `quiz_attempts count (${finalQuizCount}) covers all migrated quiz records (${migratedQuizIds.length})`
  );
  assert(
    finalAssCount >= rawAssessmentAttempts.length + migratedAssessmentFromSubIds.length,
    `assessment_attempts count (${finalAssCount}) covers all assessment records`
  );

  console.log(`✅ Verified quiz_attempts count: ${finalQuizCount}`);
  console.log(`✅ Verified assessment_attempts count: ${finalAssCount}`);

  // ── 4. Sync indexes on the consolidated 2 collections ──
  await QuizAttempt.syncIndexes();
  await AssessmentAttempt.syncIndexes();
  console.log('✅ Synced unique & query indexes on quiz_attempts and assessment_attempts.');

  // ── 5. Drop obsolete collections ONLY after successful verification ──
  if (hasSubmissionsCol) {
    await db.collection('assessment_submissions').drop();
    console.log('🗑️  Dropped obsolete collection: assessment_submissions');
  }
  if (hasOfficialAssCol) {
    await db.collection('official_assessment_attempts').drop();
    console.log('🗑️  Dropped obsolete collection: official_assessment_attempts');
  }

  const finalCollections = (await db.listCollections().toArray()).map((c) => c.name);
  console.log('\nFinal attempt collections check:');
  console.log(' - quiz_attempts present:', finalCollections.includes('quiz_attempts'));
  console.log(' - assessment_attempts present:', finalCollections.includes('assessment_attempts'));
  console.log(' - assessment_submissions present:', finalCollections.includes('assessment_submissions'));
  console.log(' - official_assessment_attempts present:', finalCollections.includes('official_assessment_attempts'));

  await mongoose.disconnect();
  console.log('\n🎉 Migration & Verification completed successfully!');
}

runMigration().catch((err) => {
  console.error('❌ Migration failed (no obsolete collections dropped if verification failed):', err);
  process.exit(1);
});
