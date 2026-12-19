/**
 * Safe migration script: convert existing public Cloudinary course videos (/video/upload/)
 * to authenticated delivery type (/video/authenticated/) and clear raw permanent URLs from DB.
 *
 * Usage:
 *   node scripts/migrate_cloudinary_authenticated_videos.js          # DRY RUN (default, read-only)
 *   node scripts/migrate_cloudinary_authenticated_videos.js --apply  # Execute migration
 */
require('dotenv').config();
const crypto = require('crypto');
const mongoose = require('mongoose');
const axios = require('axios');
const Course = require('../model/Course');
const { getCloudinaryConfig, parseCloudinaryVideoInfo, redactVideoSecrets } = require('../utils/videoSecurity');

const isApply = process.argv.slice(2).includes('--apply');
const mode = isApply ? 'APPLY' : 'DRY_RUN';

async function checkCloudinaryAsset(cfg, publicId, deliveryType) {
  const res = await axios.get(
    `https://api.cloudinary.com/v1_1/${cfg.cloudName}/resources/video/${deliveryType}/${encodeURIComponent(publicId)}`,
    {
      auth: { username: cfg.apiKey, password: cfg.apiSecret },
      timeout: 10000
    }
  );
  return res.data;
}

async function renameToAuthenticated(cfg, publicId) {
  const timestamp = Math.round(Date.now() / 1000);
  const fields = {
    from_public_id: publicId,
    invalidate: 'true',
    overwrite: 'true',
    timestamp: timestamp.toString(),
    to_public_id: publicId,
    to_type: 'authenticated',
    type: 'upload'
  };
  const paramsToSign = Object.keys(fields)
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join('&') + cfg.apiSecret;
  const signature = crypto.createHash('sha1').update(paramsToSign).digest('hex');

  const params = new URLSearchParams();
  Object.entries(fields).forEach(([k, v]) => params.append(k, v));
  params.append('api_key', cfg.apiKey);
  params.append('signature', signature);

  const res = await axios.post(
    `https://api.cloudinary.com/v1_1/${cfg.cloudName}/video/rename`,
    params.toString(),
    { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 15000 }
  );
  return res.data;
}

async function main() {
  const mongoUrl = process.env.MONGO_URL;
  const cfg = getCloudinaryConfig();

  if (!mongoUrl) {
    console.error('ERROR: MONGO_URL is not configured.');
    process.exit(1);
  }
  if (!cfg.cloudName || !cfg.apiKey || !cfg.apiSecret) {
    console.error('ERROR: Cloudinary credentials are not configured.');
    process.exit(1);
  }

  console.log(`\n=== Cloudinary Authenticated Video Migration [MODE: ${mode}] ===`);
  await mongoose.connect(mongoUrl, { dbName: 'UpSkillr', serverSelectionTimeoutMS: 10000 });

  const courses = await Course.find({});
  const summary = {
    mode,
    totalCloudinaryVideos: 0,
    alreadyAuthenticated: 0,
    plannedToMigrate: 0,
    migrated: 0,
    failed: []
  };

  for (const course of courses) {
    let courseModified = false;

    for (const mod of course.modules || []) {
      for (const lesson of mod.lessons || []) {
        for (const item of lesson.items || []) {
          if (String(item.type || '').toLowerCase() !== 'video') continue;
          const v = item.video || {};
          const rawUrl = (v.videoUrl || v.url || v.fileUrl || item.fileUrl || item.mediaUrl || '').trim();
          const storedCldId = (v.cloudinaryPublicId || (v.muxAssetId && String(v.muxAssetId).includes('/') ? v.muxAssetId : '')).trim();

          if (!rawUrl.includes('cloudinary.com') && !storedCldId) continue;
          summary.totalCloudinaryVideos += 1;

          const parsed = parseCloudinaryVideoInfo(storedCldId || rawUrl, v.deliveryType || '');
          const publicId = parsed.publicId;
          const label = `[${course.title} | ${lesson.title} | item=${item._id}]`;

          if (!publicId) {
            console.error(`SKIP ${label} -> could not parse Cloudinary public_id`);
            summary.failed.push({ itemId: String(item._id), reason: 'unparseable_public_id' });
            continue;
          }

          let liveType = parsed.deliveryType;
          try {
            await checkCloudinaryAsset(cfg, publicId, 'authenticated');
            liveType = 'authenticated';
          } catch (authErr) {
            try {
              await checkCloudinaryAsset(cfg, publicId, 'upload');
              liveType = 'upload';
            } catch (uploadErr) {
              const reason = redactVideoSecrets(uploadErr.response?.data?.error?.message || uploadErr.message);
              console.error(`ERROR ${label} -> asset ${publicId} not found in Cloudinary (${reason})`);
              summary.failed.push({ itemId: String(item._id), publicId, reason });
              continue;
            }
          }

          if (mode === 'DRY_RUN') {
            console.log(`\n${label}`);
            console.log(`  public_id: ${publicId}`);
            console.log(`  current deliveryType (Cloudinary): ${liveType}`);
            console.log(`  current DB muxAssetId holds cld id?: ${Boolean(v.muxAssetId && v.muxAssetId.includes('/'))}`);
            if (liveType === 'authenticated') {
              summary.alreadyAuthenticated += 1;
              console.log(`  PLAN: Already authenticated on Cloudinary; normalize DB metadata and clear raw permanent URL`);
            } else {
              summary.plannedToMigrate += 1;
              console.log(`  PLAN: Rename/convert upload -> authenticated on Cloudinary, store cloudinaryPublicId + deliveryType="authenticated", clear raw permanent URL & muxAssetId`);
            }
            continue;
          }

          try {
            if (liveType !== 'authenticated') {
              await renameToAuthenticated(cfg, publicId);
              console.log(`MIGRATED ${publicId} -> type="authenticated" on Cloudinary`);
              summary.migrated += 1;
            } else {
              console.log(`ALREADY AUTHENTICATED ${publicId} on Cloudinary`);
              summary.alreadyAuthenticated += 1;
            }

            item.video.provider = 'cloudinary';
            item.video.cloudinaryPublicId = publicId;
            item.video.deliveryType = 'authenticated';
            if (item.video.muxAssetId && item.video.muxAssetId.includes('/')) {
              item.video.muxAssetId = '';
            }
            // Remove raw permanent public URL from DB
            item.video.videoUrl = '';
            item.video.url = '';
            item.video.fileUrl = '';
            item.fileUrl = '';
            item.mediaUrl = '';
            courseModified = true;
            console.log(`UPDATED DB ${label} -> deliveryType="authenticated", raw URL cleared`);
          } catch (err) {
            const reason = redactVideoSecrets(err.response?.data?.error?.message || err.message);
            console.error(`FAILED ${label} (${publicId}): ${reason}`);
            summary.failed.push({ itemId: String(item._id), publicId, reason });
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
