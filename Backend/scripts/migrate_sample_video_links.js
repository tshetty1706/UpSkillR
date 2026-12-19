/**
 * Safe migration script: copy legacy InstructorApplication.teachingExperience.sampleVideoUrl
 * into teachingExperience.sampleVideoLinks ([String]).
 *
 * Usage:
 *   node scripts/migrate_sample_video_links.js          # DRY RUN (default, read-only)
 *   node scripts/migrate_sample_video_links.js --apply  # Apply updates to MongoDB
 */
require('dotenv').config();
const mongoose = require('mongoose');
const InstructorApplication = require('../model/InstructorApplication');
const { validateSampleVideoLinks } = require('../utils/sampleVideoLinks');

const isApply = process.argv.includes('--apply');
const mode = isApply ? 'APPLY' : 'DRY_RUN';

async function main() {
  const mongoUrl = process.env.MONGO_URL;
  if (!mongoUrl) {
    console.error('ERROR: MONGO_URL is not configured.');
    process.exit(1);
  }

  console.log(`\n=== InstructorApplication sampleVideoLinks Migration [MODE: ${mode}] ===`);
  await mongoose.connect(mongoUrl, { dbName: 'UpSkillr', serverSelectionTimeoutMS: 10000 });

  const candidates = await InstructorApplication.find({
    'teachingExperience.sampleVideoUrl': { $exists: true, $type: 'string', $nin: ['', null] }
  });

  let alreadyPopulated = 0;
  let plannedCount = 0;
  let invalidWarningCount = 0;
  let updatedCount = 0;
  let emptyLegacyCount = 0;

  for (const app of candidates) {
    const teach = app.teachingExperience || {};
    const existingArray = Array.isArray(teach.sampleVideoLinks)
      ? teach.sampleVideoLinks.filter((v) => typeof v === 'string' && v.trim().length > 0)
      : [];

    if (existingArray.length > 0) {
      alreadyPopulated += 1;
      continue;
    }

    const legacyUrl = typeof teach.sampleVideoUrl === 'string' ? teach.sampleVideoUrl.trim() : '';
    if (!legacyUrl) {
      emptyLegacyCount += 1;
      continue;
    }

    plannedCount += 1;
    const validation = validateSampleVideoLinks([legacyUrl], { allowEmpty: false });
    const statusLabel = app.applicationStatus || 'unknown';
    const nameLabel = app.fullName || '(no name)';

    console.log(
      `[${mode === 'APPLY' ? 'UPDATE' : 'PLAN'}] id=${app._id} | name=${nameLabel} | status=${statusLabel}`
    );
    console.log(`  legacy sampleVideoUrl : ${legacyUrl}`);
    console.log(`  planned sampleVideoLinks: ${JSON.stringify([legacyUrl])}`);

    if (!validation.ok) {
      invalidWarningCount += 1;
      console.warn(`  WARNING: legacy URL fails current strict validation -> ${validation.message}`);
    }

    if (isApply) {
      app.teachingExperience.sampleVideoLinks = [legacyUrl];
      app.teachingExperience.sampleVideoUrl = legacyUrl;
      app.markModified('teachingExperience');
      await app.save();
      updatedCount += 1;
    }
  }

  console.log('\n--- Summary ---');
  console.log(`Scanned docs with sampleVideoUrl string : ${candidates.length}`);
  console.log(`Already had non-empty sampleVideoLinks  : ${alreadyPopulated}`);
  console.log(`Whitespace-only legacy sampleVideoUrl   : ${emptyLegacyCount}`);
  console.log(`Planned migrations                      : ${plannedCount}`);
  console.log(`Legacy URLs with validation warnings    : ${invalidWarningCount}`);
  if (isApply) {
    console.log(`Updated documents                       : ${updatedCount}`);
  } else {
    console.log('Dry run only — no documents were modified. Re-run with --apply to persist changes.');
  }

  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error('Migration failed:', err.message);
  try {
    await mongoose.disconnect();
  } catch (_) {}
  process.exit(1);
});
