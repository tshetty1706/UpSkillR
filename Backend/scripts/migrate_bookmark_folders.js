require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const mongoose = require('mongoose');

async function migrate() {
  const mongoUrl = process.env.MONGO_URL;
  if (!mongoUrl) {
    throw new Error('MONGO_URL is not set in Backend/.env');
  }

  await mongoose.connect(mongoUrl);
  const db = mongoose.connection.db;

  const bookmarksCol = db.collection('bookmarks');
  const collections = await db.listCollections({ name: 'bookmark_folders' }).toArray();

  // 1. Drop legacy non-partial unique index on bookmarks if present
  try {
    const indexes = await bookmarksCol.indexes();
    for (const idx of indexes) {
      if (
        idx.unique &&
        idx.key &&
        idx.key.learnerId === 1 &&
        idx.key.courseId === 1 &&
        !idx.partialFilterExpression
      ) {
        await bookmarksCol.dropIndex(idx.name);
        console.log(`Dropped legacy index: ${idx.name}`);
      }
    }
  } catch (err) {
    console.warn('Index check/drop warning:', err.message);
  }

  // 2. Ensure all existing bookmark documents have type: 'bookmark'
  const updateResult = await bookmarksCol.updateMany(
    { type: { $exists: false } },
    { $set: { type: 'bookmark' } }
  );
  console.log(`Tagged ${updateResult.modifiedCount} existing bookmark(s) with type: "bookmark".`);

  // 3. Migrate bookmark_folders -> bookmarks (type: 'folder')
  if (collections.length === 0) {
    console.log('Collection bookmark_folders does not exist. Nothing to migrate.');
    await mongoose.disconnect();
    return;
  }

  const foldersCol = db.collection('bookmark_folders');
  const sourceFolders = await foldersCol.find({}).toArray();
  console.log(`Found ${sourceFolders.length} folder(s) in bookmark_folders.`);

  let migratedCount = 0;
  for (const folder of sourceFolders) {
    await bookmarksCol.updateOne(
      { _id: folder._id },
      {
        $setOnInsert: {
          _id: folder._id,
          type: 'folder',
          learnerId: folder.learnerId,
          name: folder.name,
          description: folder.description || '',
          color: folder.color || '#10b981',
          createdAt: folder.createdAt || new Date(),
          updatedAt: folder.updatedAt || new Date()
        }
      },
      { upsert: true }
    );
    migratedCount += 1;
  }

  // 4. Verify counts
  const destFolderCount = await bookmarksCol.countDocuments({ type: 'folder' });
  console.log(`Migrated ${migratedCount} folder(s). Destination folder count: ${destFolderCount}`);

  if (destFolderCount >= sourceFolders.length) {
    await foldersCol.drop();
    console.log('Verified migration. Dropped old bookmark_folders collection.');
  } else {
    throw new Error('Migration verification failed: destination folder count is less than source.');
  }

  await mongoose.disconnect();
  console.log('Migration complete.');
}

migrate().catch((err) => {
  console.error('Migration error:', err);
  process.exit(1);
});
