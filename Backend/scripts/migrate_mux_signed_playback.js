/**
 * Safe two-step migration script: switch existing Mux video assets to signed playback.
 *
 * Usage:
 *   node scripts/migrate_mux_signed_playback.js                 # DRY RUN (default, read-only)
 *   node scripts/migrate_mux_signed_playback.js --apply         # Step 1: add signed playback IDs & update DB (keeps old public IDs)
 *   node scripts/migrate_mux_signed_playback.js --delete-public # Step 2: DELETE old public playback IDs from Mux (only after verification!)
 */
require('dotenv').config();
const mongoose = require('mongoose');
const axios = require('axios');
const Course = require('../model/Course');
const { isMuxSigningConfigured, isMockPlaybackId, redactVideoSecrets } = require('../utils/videoSecurity');

const args = process.argv.slice(2);
const isApply = args.includes('--apply');
const isDeletePublic = args.includes('--delete-public');

if (isApply && isDeletePublic) {
  console.error('ERROR: Run --apply and --delete-public as separate steps, never together.');
  process.exit(1);
}

const mode = isDeletePublic ? 'DELETE_PUBLIC' : (isApply ? 'APPLY_SIGNED' : 'DRY_RUN');

async function main() {
  const tokenId = process.env.MUX_TOKEN_ID;
  const tokenSecret = process.env.MUX_TOKEN_SECRET;
  const mongoUrl = process.env.MONGO_URL;

  if (!mongoUrl) {
    console.error('ERROR: MONGO_URL is not configured.');
    process.exit(1);
  }
  if (!tokenId || !tokenSecret) {
    console.error('ERROR: MUX_TOKEN_ID and MUX_TOKEN_SECRET are required.');
    process.exit(1);
  }
  if ((isApply || isDeletePublic) && !isMuxSigningConfigured()) {
    console.error(
      'ERROR: MUX_SIGNING_KEY_ID and MUX_SIGNING_PRIVATE_KEY must be set before running --apply or --delete-public.\n' +
      'Aborting to avoid breaking playback.'
    );
    process.exit(1);
  }

  console.log(`\n=== Mux Signed Playback Migration [MODE: ${mode}] ===`);
  await mongoose.connect(mongoUrl, { dbName: 'UpSkillr', serverSelectionTimeoutMS: 10000 });

  const auth = { username: tokenId, password: tokenSecret };
  const courses = await Course.find({});

  const summary = {
    mode,
    totalMuxItems: 0,
    alreadySigned: 0,
    plannedAddSigned: 0,
    addedSigned: 0,
    plannedDeletePublic: 0,
    deletedPublic: 0,
    skipped: 0,
    errors: []
  };

  for (const course of courses) {
    let courseModified = false;

    for (const mod of course.modules || []) {
      for (const lesson of mod.lessons || []) {
        for (const item of lesson.items || []) {
          if (String(item.type || '').toLowerCase() !== 'video') continue;
          const v = item.video || {};
          const assetId = (v.muxAssetId || '').trim();
          const currentPlaybackId = (v.muxPlaybackId || '').trim();
          const hasMuxAsset = assetId && !assetId.includes('/') && !assetId.startsWith('local_') && !isMockPlaybackId(assetId);
          const hasMuxPlayback = currentPlaybackId && !isMockPlaybackId(currentPlaybackId);

          if (!hasMuxAsset && !hasMuxPlayback) continue;
          summary.totalMuxItems += 1;

          const label = `[${course.title} | ${lesson.title} | item=${item._id}]`;
          if (!hasMuxAsset) {
            console.log(`SKIP ${label} -> missing valid muxAssetId`);
            summary.skipped += 1;
            continue;
          }

          try {
            const assetRes = await axios.get(`https://api.mux.com/video/v1/assets/${assetId}`, { auth, timeout: 10000 });
            const asset = assetRes.data?.data;
            const playbackIds = Array.isArray(asset?.playback_ids) ? asset.playback_ids : [];
            const signedEntries = playbackIds.filter((p) => p.policy === 'signed');
            const publicEntries = playbackIds.filter((p) => p.policy === 'public');

            if (mode === 'DRY_RUN') {
              console.log(`\n${label}`);
              console.log(`  assetId: ${assetId} (status=${asset?.status}, mp4_support=${asset?.mp4_support})`);
              console.log(`  current playback_ids: ${JSON.stringify(playbackIds.map((p) => ({ id: p.id, policy: p.policy })))}`);
              if (signedEntries.length > 0) {
                summary.alreadySigned += 1;
                console.log(`  PLAN (Step 1): Reuse existing signed playback ID ${signedEntries[0].id} and update DB to playbackPolicy="signed"`);
              } else {
                summary.plannedAddSigned += 1;
                console.log(`  PLAN (Step 1): Create new playback ID with policy="signed" on Mux, store as muxSignedPlaybackId/muxPlaybackId, preserve old public ID temporarily`);
              }
              if (publicEntries.length > 0) {
                summary.plannedDeletePublic += publicEntries.length;
                console.log(`  PLAN (Step 2, --delete-public): Delete ${publicEntries.length} public playback ID(s): ${publicEntries.map((p) => p.id).join(', ')}`);
              }
              continue;
            }

            if (mode === 'APPLY_SIGNED') {
              let signedId = signedEntries[0]?.id || '';
              if (!signedId) {
                const createRes = await axios.post(
                  `https://api.mux.com/video/v1/assets/${assetId}/playback-ids`,
                  { policy: 'signed' },
                  { auth, timeout: 10000 }
                );
                signedId = createRes.data?.data?.id || '';
                if (!signedId) throw new Error('Mux did not return a new signed playback ID.');
                console.log(`CREATED signed playback ID ${signedId} for asset ${assetId}`);
                summary.addedSigned += 1;
              } else {
                console.log(`REUSED existing signed playback ID ${signedId} for asset ${assetId}`);
                summary.alreadySigned += 1;
              }

              const preservedPublicId = publicEntries[0]?.id || v.muxPublicPlaybackId || (v.playbackPolicy !== 'signed' ? currentPlaybackId : '');
              item.video.muxPublicPlaybackId = preservedPublicId && preservedPublicId !== signedId ? preservedPublicId : '';
              item.video.muxSignedPlaybackId = signedId;
              item.video.muxPlaybackId = signedId;
              item.video.playbackPolicy = 'signed';
              item.video.provider = 'mux';
              // Clear permanent public URLs from DB (tokens are always generated fresh per request)
              item.video.videoUrl = '';
              item.video.url = '';
              item.video.fileUrl = '';
              item.fileUrl = '';
              item.mediaUrl = '';
              courseModified = true;
              console.log(`UPDATED DB ${label} -> playbackPolicy="signed" (old public ID preserved for rollback)`);
              continue;
            }

            if (mode === 'DELETE_PUBLIC') {
              if (signedEntries.length === 0 || !v.muxSignedPlaybackId || v.playbackPolicy !== 'signed') {
                console.warn(`REFUSED ${label} -> asset does not have a verified signed playback ID in both Mux and DB. Run --apply and verify first!`);
                summary.skipped += 1;
                continue;
              }

              for (const pub of publicEntries) {
                await axios.delete(
                  `https://api.mux.com/video/v1/assets/${assetId}/playback-ids/${pub.id}`,
                  { auth, timeout: 10000 }
                );
                summary.deletedPublic += 1;
                console.log(`DELETED public playback ID ${pub.id} from asset ${assetId}`);
              }

              if (item.video.muxPublicPlaybackId) {
                item.video.muxPublicPlaybackId = '';
                courseModified = true;
              }
            }
          } catch (err) {
            const msg = redactVideoSecrets(err.response?.data?.error?.messages?.[0] || err.message);
            console.error(`ERROR ${label}: ${msg}`);
            summary.errors.push({ itemId: String(item._id), assetId, error: msg });
          }
        }
      }
    }

    if (courseModified) {
      await course.save();
      console.log(`SAVED course ${course._id} (${course.title})`);
    }
  }

  console.log('\n=== Migration Summary ===');
  console.log(JSON.stringify(summary, null, 2));
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error('Migration fatal error:', redactVideoSecrets(err.message));
  try { await mongoose.disconnect(); } catch (_) {}
  process.exit(1);
});
