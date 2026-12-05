const axios = require('axios');
const crypto = require('crypto');
const os = require('os');
const mongoose = require('mongoose');
const MarketTrendSnapshot = require('../model/MarketTrendSnapshot');
const {
  sanitizePlainText,
  validateExternalUrl,
  normalizeUrlForDedup,
  normalizeTitleForDedup,
  formatShortDate,
  estimateReadTime,
  getInitials,
  makeSlug,
  classifyTechCategory,
  extractTags
} = require('../utils/trendingCategoryHelper');

const SNAPSHOT_KEY = 'daily_tech_news';
const DAILY_REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24 hours
const SCHEDULER_CHECK_INTERVAL_MS = 60 * 60 * 1000; // Hourly check against 24h DB timestamp
const LOCK_LEASE_MS = 5 * 60 * 1000; // 5-minute distributed lock lease
const REQUEST_TIMEOUT_MS = 7000;

const FRESH_WINDOW_MS = 48 * 60 * 60 * 1000; // Prioritize 24-48h window
const NEW_BADGE_WINDOW_MS = 24 * 60 * 60 * 1000; // 'NEW' badge only within last 24h
const EXPANDED_WINDOW_MS = 7 * 24 * 60 * 60 * 1000; // First expansion: 48h - 7 days
const MAX_ARTICLE_AGE_MS = 14 * 24 * 60 * 60 * 1000; // Hard cap: reject articles older than 14 days
const FUTURE_CLOCK_SKEW_MS = 24 * 60 * 60 * 1000;

const INSTANCE_ID = `${os.hostname()}-${process.pid}-${crypto.randomBytes(3).toString('hex')}`;

let memoryCache = {
  items: [],
  lastSuccessfulRefreshAt: null,
  lastAttemptStatus: 'idle',
  inflightPromise: null
};

let schedulerIntervalHandle = null;
let startupTimeoutHandle = null;

const RSS_FEED_SOURCES = [
  { name: 'InfoQ', url: 'https://feed.infoq.com/', defaultCategory: 'Technology Trends' },
  { name: 'TechCrunch', url: 'https://techcrunch.com/category/artificial-intelligence/feed/', defaultCategory: 'AI & Machine Learning' },
  { name: 'BleepingComputer', url: 'https://www.bleepingcomputer.com/feed/', defaultCategory: 'Cybersecurity' },
  { name: 'GitHub Blog', url: 'https://github.blog/feed/', defaultCategory: 'Technology Trends' },
  { name: 'Smashing Magazine', url: 'https://www.smashingmagazine.com/feed/', defaultCategory: 'Web Development' },
  { name: 'Kubernetes Blog', url: 'https://kubernetes.io/feed.xml', defaultCategory: 'Cloud & DevOps' }
];

const isDbConnected = () =>
  Boolean(mongoose.connection && mongoose.connection.readyState === 1);

const parseVerifiedPublishDate = (rawDate, nowMs = Date.now()) => {
  if (!rawDate) return null;
  const cleaned = typeof rawDate === 'string' ? sanitizePlainText(rawDate, 64) : rawDate;
  if (!cleaned) return null;
  const parsed = new Date(cleaned);
  const ms = parsed.getTime();
  if (Number.isNaN(ms)) return null;
  // Never invent or accept wildly future/ancient timestamps
  if (ms > nowMs + FUTURE_CLOCK_SKEW_MS) return null;
  if (nowMs - ms > MAX_ARTICLE_AGE_MS) return null;
  return parsed.toISOString();
};

const extractTagBlock = (xml, tagName) => {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'i');
  const match = xml.match(re);
  return match ? match[1] : '';
};

const extractAllTagBlocks = (xml, tagName) => {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'gi');
  const results = [];
  let match;
  while ((match = re.exec(xml)) !== null) {
    results.push(match[1]);
  }
  return results;
};

const extractAttribute = (tagString, attrName) => {
  const re = new RegExp(`${attrName}\\s*=\\s*["']([^"']+)["']`, 'i');
  const m = String(tagString || '').match(re);
  return m ? m[1] : '';
};

const extractRssImage = (itemXml, rawDescription) => {
  const mediaMatch = itemXml.match(/<(?:media:content|media:thumbnail|enclosure)[^>]+>/i);
  if (mediaMatch) {
    const url = extractAttribute(mediaMatch[0], 'url');
    const type = extractAttribute(mediaMatch[0], 'type');
    if (url && (!type || type.startsWith('image/'))) {
      const valid = validateExternalUrl(url);
      if (valid) return valid;
    }
  }
  const imgMatch = String(rawDescription || '').match(/<img[^>]+src\s*=\s*["']([^"']+)["']/i);
  if (imgMatch && imgMatch[1]) {
    return validateExternalUrl(imgMatch[1]);
  }
  return null;
};

const extractAtomLink = (entryXml) => {
  const links = entryXml.match(/<link\b[^>]*>/gi) || [];
  for (const linkTag of links) {
    const rel = extractAttribute(linkTag, 'rel');
    const href = extractAttribute(linkTag, 'href');
    if ((!rel || rel === 'alternate') && href) {
      return href;
    }
  }
  return extractTagBlock(entryXml, 'link');
};

const badgeForAge = (publishIso, nowMs) => {
  const ageMs = nowMs - new Date(publishIso).getTime();
  if (ageMs <= NEW_BADGE_WINDOW_MS) return 'NEW';
  if (ageMs <= EXPANDED_WINDOW_MS) return 'TRENDING';
  return null;
};

const buildCanonicalId = (canonicalKey, rawUrl) => {
  const base = canonicalKey || normalizeUrlForDedup(rawUrl) || rawUrl;
  return crypto.createHash('sha1').update(String(base)).digest('hex').slice(0, 12);
};

const parseRssOrAtomItems = (xmlText, sourceMeta, nowMs = Date.now()) => {
  if (!xmlText || typeof xmlText !== 'string') return [];

  const isAtom = /<feed[\s>]/i.test(xmlText) && /<entry[\s>]/i.test(xmlText);
  const blockTag = isAtom ? 'entry' : 'item';
  const blocks = extractAllTagBlocks(xmlText, blockTag).slice(0, 12);

  const items = [];
  for (const block of blocks) {
    const rawTitle = extractTagBlock(block, 'title');
    const rawLink = isAtom ? extractAtomLink(block) : extractTagBlock(block, 'link');
    const rawDesc =
      extractTagBlock(block, 'description') ||
      extractTagBlock(block, 'summary') ||
      extractTagBlock(block, 'content:encoded') ||
      extractTagBlock(block, 'content');
    const rawDate =
      extractTagBlock(block, 'pubDate') ||
      extractTagBlock(block, 'published') ||
      extractTagBlock(block, 'updated') ||
      extractTagBlock(block, 'dc:date');
    const rawAuthor =
      extractTagBlock(block, 'dc:creator') ||
      extractTagBlock(block, 'name') ||
      extractTagBlock(block, 'author');
    const rawCategories = extractAllTagBlocks(block, 'category')
      .map((c) => sanitizePlainText(c, 30))
      .filter(Boolean);

    const title = sanitizePlainText(rawTitle, 180);
    const sourceUrl = validateExternalUrl(sanitizePlainText(rawLink, 500));
    const publishIso = parseVerifiedPublishDate(rawDate, nowMs);
    if (!title || !sourceUrl || !publishIso) continue;

    const description =
      sanitizePlainText(rawDesc, 260) || `${title} — read the full story on ${sourceMeta.name}.`;
    const coverImage = extractRssImage(block, rawDesc);

    const category = classifyTechCategory({
      title,
      description,
      tags: rawCategories,
      allowUpcoming: false
    });
    const finalCategory =
      category === 'Technology Trends' && sourceMeta.defaultCategory
        ? sourceMeta.defaultCategory
        : category;

    const tags = extractTags({
      explicitTags: rawCategories,
      title,
      description,
      category: finalCategory,
      maxTags: 4
    });

    const canonicalUrl = normalizeUrlForDedup(sourceUrl);
    const idHash = buildCanonicalId(canonicalUrl, sourceUrl);
    const publisherName = sourceMeta.name || sanitizePlainText(rawAuthor, 50) || 'Tech News';

    items.push({
      id: `trend-${idHash}`,
      slug: makeSlug(title, idHash.slice(0, 6)),
      sourceType: 'market_trend',
      title,
      description,
      category: finalCategory,
      badge: badgeForAge(publishIso, nowMs),
      upcomingDate: null,
      readTime: estimateReadTime(`${title} ${description}`),
      publishDate: publishIso,
      formattedDate: formatShortDate(publishIso),
      coverImage,
      tags,
      publisherName,
      publisherAvatarInitials: getInitials(publisherName, 'TN'),
      publisherRole: 'External Tech News',
      sourceUrl,
      canonicalUrl,
      isPinned: false
    });
  }

  return items;
};

const normalizeDevToArticles = (articles, nowMs = Date.now()) => {
  if (!Array.isArray(articles)) return [];

  const items = [];
  for (const art of articles) {
    const title = sanitizePlainText(art?.title, 180);
    const sourceUrl = validateExternalUrl(art?.canonical_url || art?.url);
    const publishIso = parseVerifiedPublishDate(art?.published_at, nowMs);
    if (!title || !sourceUrl || !publishIso) continue;

    const description =
      sanitizePlainText(art?.description, 260) ||
      `${title} — developer insights on DEV Community.`;
    const rawTags = Array.isArray(art?.tag_list) ? art.tag_list : [];
    const category = classifyTechCategory({
      title,
      description,
      tags: rawTags,
      allowUpcoming: false
    });
    const coverImage = validateExternalUrl(art?.cover_image || art?.social_image);
    const canonicalUrl = normalizeUrlForDedup(art?.canonical_url || sourceUrl);
    const idHash = buildCanonicalId(canonicalUrl, sourceUrl);
    const publisherName =
      sanitizePlainText(art?.organization?.name || art?.user?.name, 50) || 'DEV Community';

    items.push({
      id: `trend-${idHash}`,
      slug: makeSlug(title, idHash.slice(0, 6)),
      sourceType: 'market_trend',
      title,
      description,
      category,
      badge: badgeForAge(publishIso, nowMs),
      upcomingDate: null,
      readTime: art?.reading_time_minutes
        ? `${art.reading_time_minutes} min read`
        : estimateReadTime(`${title} ${description}`),
      publishDate: publishIso,
      formattedDate: formatShortDate(publishIso),
      coverImage,
      tags: extractTags({ explicitTags: rawTags, title, description, category, maxTags: 4 }),
      publisherName,
      publisherAvatarInitials: getInitials(publisherName, 'DV'),
      publisherRole: 'DEV Community',
      sourceUrl,
      canonicalUrl,
      isPinned: false
    });
  }
  return items;
};

const fetchDevToArticles = async (nowMs = Date.now()) => {
  // Primary 48h popular feed + expanded 7d fallback feed
  const [recentRes, weeklyRes] = await Promise.allSettled([
    axios.get('https://dev.to/api/articles?top=2&per_page=20', {
      timeout: REQUEST_TIMEOUT_MS,
      headers: { 'User-Agent': 'UpSkillR-Trends/1.0' }
    }),
    axios.get('https://dev.to/api/articles?top=7&per_page=15', {
      timeout: REQUEST_TIMEOUT_MS,
      headers: { 'User-Agent': 'UpSkillR-Trends/1.0' }
    })
  ]);

  if (recentRes.status === 'rejected' && weeklyRes.status === 'rejected') {
    throw recentRes.reason || new Error('DEV Community API unavailable');
  }

  const rawList = [];
  if (recentRes.status === 'fulfilled' && Array.isArray(recentRes.value?.data)) {
    rawList.push(...recentRes.value.data);
  }
  if (weeklyRes.status === 'fulfilled' && Array.isArray(weeklyRes.value?.data)) {
    rawList.push(...weeklyRes.value.data);
  }

  return normalizeDevToArticles(rawList, nowMs);
};

const fetchOptionalEnvNewsApi = async (nowMs = Date.now()) => {
  const from48hIso = new Date(nowMs - FRESH_WINDOW_MS).toISOString();

  const gnewsKey = process.env.GNEWS_API_KEY?.trim();
  if (gnewsKey) {
    const res = await axios.get('https://gnews.io/api/v4/top-headlines', {
      params: { topic: 'technology', lang: 'en', max: 10, from: from48hIso, token: gnewsKey },
      timeout: REQUEST_TIMEOUT_MS
    });
    const articles = Array.isArray(res.data?.articles) ? res.data.articles : [];
    return articles
      .map((a) => {
        const title = sanitizePlainText(a?.title, 180);
        const sourceUrl = validateExternalUrl(a?.url);
        const publishIso = parseVerifiedPublishDate(a?.publishedAt, nowMs);
        if (!title || !sourceUrl || !publishIso) return null;
        const description = sanitizePlainText(a?.description, 260) || title;
        const category = classifyTechCategory({ title, description, allowUpcoming: false });
        const canonicalUrl = normalizeUrlForDedup(sourceUrl);
        const idHash = buildCanonicalId(canonicalUrl, sourceUrl);
        const publisherName = sanitizePlainText(a?.source?.name, 50) || 'Tech News';
        return {
          id: `trend-${idHash}`,
          slug: makeSlug(title, idHash.slice(0, 6)),
          sourceType: 'market_trend',
          title,
          description,
          category,
          badge: badgeForAge(publishIso, nowMs),
          upcomingDate: null,
          readTime: estimateReadTime(`${title} ${description}`),
          publishDate: publishIso,
          formattedDate: formatShortDate(publishIso),
          coverImage: validateExternalUrl(a?.image),
          tags: extractTags({ title, description, category, maxTags: 4 }),
          publisherName,
          publisherAvatarInitials: getInitials(publisherName, 'GN'),
          publisherRole: 'External Tech News',
          sourceUrl,
          canonicalUrl,
          isPinned: false
        };
      })
      .filter(Boolean);
  }

  const newsApiKey = process.env.NEWS_API_KEY?.trim();
  if (newsApiKey) {
    const res = await axios.get('https://newsapi.org/v2/top-headlines', {
      params: { category: 'technology', language: 'en', pageSize: 10 },
      headers: { 'X-Api-Key': newsApiKey },
      timeout: REQUEST_TIMEOUT_MS
    });
    const articles = Array.isArray(res.data?.articles) ? res.data.articles : [];
    return articles
      .map((a) => {
        const title = sanitizePlainText(a?.title, 180);
        const sourceUrl = validateExternalUrl(a?.url);
        const publishIso = parseVerifiedPublishDate(a?.publishedAt, nowMs);
        if (!title || !sourceUrl || !publishIso || title === '[Removed]') return null;
        const description = sanitizePlainText(a?.description, 260) || title;
        const category = classifyTechCategory({ title, description, allowUpcoming: false });
        const canonicalUrl = normalizeUrlForDedup(sourceUrl);
        const idHash = buildCanonicalId(canonicalUrl, sourceUrl);
        const publisherName = sanitizePlainText(a?.source?.name, 50) || 'Tech News';
        return {
          id: `trend-${idHash}`,
          slug: makeSlug(title, idHash.slice(0, 6)),
          sourceType: 'market_trend',
          title,
          description,
          category,
          badge: badgeForAge(publishIso, nowMs),
          upcomingDate: null,
          readTime: estimateReadTime(`${title} ${description}`),
          publishDate: publishIso,
          formattedDate: formatShortDate(publishIso),
          coverImage: validateExternalUrl(a?.urlToImage),
          tags: extractTags({ title, description, category, maxTags: 4 }),
          publisherName,
          publisherAvatarInitials: getInitials(publisherName, 'NA'),
          publisherRole: 'External Tech News',
          sourceUrl,
          canonicalUrl,
          isPinned: false
        };
      })
      .filter(Boolean);
  }

  return [];
};

const interleaveBatches = (batches, limit = 24) => {
  const sortedBatches = batches
    .filter((b) => Array.isArray(b) && b.length > 0)
    .map((b) =>
      [...b].sort((a, bItem) => new Date(bItem.publishDate).getTime() - new Date(a.publishDate).getTime())
    );

  const mixed = [];
  let idx = 0;
  let added = true;
  while (added && mixed.length < limit) {
    added = false;
    for (const batch of sortedBatches) {
      if (idx < batch.length) {
        mixed.push(batch[idx]);
        added = true;
        if (mixed.length >= limit) break;
      }
    }
    idx += 1;
  }
  return mixed;
};

/**
 * Deduplicates across canonical URL & normalized title, then prioritizes 24-48h articles
 * before progressively expanding the window (48h -> 7d -> 14d max).
 */
const deduplicateAndRankTrends = (batches, nowMs = Date.now()) => {
  const seenUrls = new Set();
  const seenTitles = new Set();

  const tierFreshBatches = []; // <= 48 hours
  const tier7dBatches = []; // 48h .. 7 days
  const tier14dBatches = []; // 7d .. 14 days

  for (const batch of batches) {
    const freshGroup = [];
    const weekGroup = [];
    const fortnightGroup = [];

    for (const item of batch) {
      if (!item || !item.title || !item.sourceUrl || !item.publishDate) continue;
      const pubMs = new Date(item.publishDate).getTime();
      if (Number.isNaN(pubMs)) continue;
      const ageMs = nowMs - pubMs;
      if (ageMs > MAX_ARTICLE_AGE_MS || ageMs < -FUTURE_CLOCK_SKEW_MS) continue;

      const urlKey = normalizeUrlForDedup(item.canonicalUrl || item.sourceUrl);
      const titleKey = normalizeTitleForDedup(item.title);
      if (!urlKey || !titleKey) continue;
      if (seenUrls.has(urlKey) || seenTitles.has(titleKey)) continue;

      seenUrls.add(urlKey);
      seenTitles.add(titleKey);

      const normalizedItem = {
        ...item,
        canonicalUrl: urlKey,
        badge: badgeForAge(item.publishDate, nowMs)
      };

      if (ageMs <= FRESH_WINDOW_MS) {
        freshGroup.push(normalizedItem);
      } else if (ageMs <= EXPANDED_WINDOW_MS) {
        weekGroup.push(normalizedItem);
      } else {
        fortnightGroup.push(normalizedItem);
      }
    }

    if (freshGroup.length > 0) tierFreshBatches.push(freshGroup);
    if (weekGroup.length > 0) tier7dBatches.push(weekGroup);
    if (fortnightGroup.length > 0) tier14dBatches.push(fortnightGroup);
  }

  const tier1 = interleaveBatches(tierFreshBatches, 24);
  if (tier1.length >= 16) {
    return tier1;
  }

  // Expand to 48h..7d window when insufficient articles exist in 24-48h window
  const combined = [...tier1];
  const tier2 = interleaveBatches(tier7dBatches, 24 - combined.length);
  combined.push(...tier2);

  if (combined.length >= 8) {
    return combined.slice(0, 24);
  }

  // Final bounded expansion up to 14d if still short
  const tier3 = interleaveBatches(tier14dBatches, 24 - combined.length);
  combined.push(...tier3);

  return combined.slice(0, 24);
};

const fetchFreshMarketTrends = async (nowMs = Date.now()) => {
  const networkTasks = [
    ...RSS_FEED_SOURCES.map((source) =>
      axios
        .get(source.url, {
          timeout: REQUEST_TIMEOUT_MS,
          headers: { 'User-Agent': 'UpSkillR-Trends/1.0' }
        })
        .then((res) => parseRssOrAtomItems(res.data, source, nowMs))
    ),
    fetchDevToArticles(nowMs)
  ];

  if (process.env.GNEWS_API_KEY?.trim() || process.env.NEWS_API_KEY?.trim()) {
    networkTasks.unshift(fetchOptionalEnvNewsApi(nowMs));
  }

  const settled = await Promise.allSettled(networkTasks);
  const fulfilledBatches = settled
    .filter((r) => r.status === 'fulfilled')
    .map((r) => r.value);

  if (fulfilledBatches.length === 0) {
    throw new Error('All external tech news sources failed.');
  }

  return deduplicateAndRankTrends(fulfilledBatches, nowMs);
};

const readDbSnapshot = async () => {
  if (!isDbConnected()) return null;
  try {
    return await MarketTrendSnapshot.findOne({ key: SNAPSHOT_KEY }).lean();
  } catch (err) {
    console.warn('[MARKET TRENDS] Failed to read DB snapshot:', err.message);
    return null;
  }
};

const ensureSnapshotDoc = async () => {
  try {
    await MarketTrendSnapshot.updateOne(
      { key: SNAPSHOT_KEY },
      {
        $setOnInsert: {
          key: SNAPSHOT_KEY,
          items: [],
          lastAttemptStatus: 'idle'
        }
      },
      { upsert: true }
    );
  } catch (err) {
    if (err.code !== 11000) {
      throw err;
    }
  }
};

/**
 * Executes the daily external tech news refresh safely with a MongoDB distributed lock.
 * Never overwrites a previously successful dataset if upstream sources fail or return empty.
 */
const refreshDailyMarketTrends = async ({ force = false, triggeredBy = 'scheduler' } = {}) => {
  if (memoryCache.inflightPromise) {
    return memoryCache.inflightPromise;
  }

  const run = async () => {
    const now = new Date();
    const nowMs = now.getTime();
    let acquiredDbLock = false;

    try {
      if (isDbConnected()) {
        await ensureSnapshotDoc();
        const refreshCutoff = new Date(nowMs - DAILY_REFRESH_INTERVAL_MS);

        const filter = {
          key: SNAPSHOT_KEY,
          $and: [
            { $or: [{ lockUntil: null }, { lockUntil: { $lt: now } }] },
            ...(force
              ? []
              : [
                  {
                    $or: [
                      { lastSuccessfulRefreshAt: null },
                      { lastSuccessfulRefreshAt: { $lt: refreshCutoff } }
                    ]
                  }
                ])
          ]
        };

        const lockedDoc = await MarketTrendSnapshot.findOneAndUpdate(
          filter,
          {
            $set: {
              lockUntil: new Date(nowMs + LOCK_LEASE_MS),
              lockOwner: `${INSTANCE_ID}:${triggeredBy}`,
              lastAttemptAt: now
            }
          },
          { new: true }
        ).lean();

        if (!lockedDoc) {
          // Another instance refreshed recently or holds the active lock -> sync from DB snapshot
          const existing = await readDbSnapshot();
          if (existing && Array.isArray(existing.items) && existing.items.length > 0) {
            memoryCache.items = existing.items;
            memoryCache.lastSuccessfulRefreshAt = existing.lastSuccessfulRefreshAt
              ? new Date(existing.lastSuccessfulRefreshAt).toISOString()
              : null;
            memoryCache.lastAttemptStatus = existing.lastAttemptStatus || 'success';
          }
          return {
            refreshed: false,
            skipped: true,
            items: memoryCache.items,
            lastSuccessfulRefreshAt: memoryCache.lastSuccessfulRefreshAt
          };
        }

        acquiredDbLock = true;
      } else if (
        !force &&
        memoryCache.items.length > 0 &&
        memoryCache.lastSuccessfulRefreshAt &&
        nowMs - new Date(memoryCache.lastSuccessfulRefreshAt).getTime() < DAILY_REFRESH_INTERVAL_MS
      ) {
        return {
          refreshed: false,
          skipped: true,
          items: memoryCache.items,
          lastSuccessfulRefreshAt: memoryCache.lastSuccessfulRefreshAt
        };
      }

      const freshItems = await fetchFreshMarketTrends(nowMs);

      if (freshItems.length > 0) {
        const refreshedAt = new Date();
        memoryCache.items = freshItems;
        memoryCache.lastSuccessfulRefreshAt = refreshedAt.toISOString();
        memoryCache.lastAttemptStatus = 'success';

        if (isDbConnected()) {
          await MarketTrendSnapshot.updateOne(
            { key: SNAPSHOT_KEY },
            {
              $set: {
                items: freshItems,
                lastSuccessfulRefreshAt: refreshedAt,
                lastAttemptAt: refreshedAt,
                lastAttemptStatus: 'success',
                lastError: null,
                lockUntil: null,
                lockOwner: null
              }
            }
          );
        }

        return {
          refreshed: true,
          skipped: false,
          items: freshItems,
          lastSuccessfulRefreshAt: memoryCache.lastSuccessfulRefreshAt
        };
      }

      // Upstream returned 0 articles -> preserve existing cached/DB dataset
      memoryCache.lastAttemptStatus = 'empty';
      if (isDbConnected()) {
        const existing = await readDbSnapshot();
        await MarketTrendSnapshot.updateOne(
          { key: SNAPSHOT_KEY },
          {
            $set: {
              lastAttemptAt: new Date(),
              lastAttemptStatus: 'empty',
              lastError: 'Upstream sources returned zero recent articles; retained previous dataset.',
              lockUntil: null,
              lockOwner: null
            }
          }
        );
        if (existing && Array.isArray(existing.items) && existing.items.length > 0) {
          memoryCache.items = existing.items;
          memoryCache.lastSuccessfulRefreshAt = existing.lastSuccessfulRefreshAt
            ? new Date(existing.lastSuccessfulRefreshAt).toISOString()
            : null;
        }
      }

      return {
        refreshed: false,
        skipped: false,
        items: memoryCache.items,
        lastSuccessfulRefreshAt: memoryCache.lastSuccessfulRefreshAt
      };
    } catch (err) {
      memoryCache.lastAttemptStatus = 'failed';
      if (isDbConnected() && acquiredDbLock) {
        await MarketTrendSnapshot.updateOne(
          { key: SNAPSHOT_KEY },
          {
            $set: {
              lastAttemptAt: new Date(),
              lastAttemptStatus: 'failed',
              lastError: err.message || 'Unknown refresh failure',
              lockUntil: null,
              lockOwner: null
            }
          }
        ).catch(() => {});
      }
      return {
        refreshed: false,
        skipped: false,
        items: memoryCache.items,
        lastSuccessfulRefreshAt: memoryCache.lastSuccessfulRefreshAt,
        error: err.message
      };
    } finally {
      if (isDbConnected() && acquiredDbLock) {
        await MarketTrendSnapshot.updateOne(
          { key: SNAPSHOT_KEY, lockOwner: `${INSTANCE_ID}:${triggeredBy}` },
          { $set: { lockUntil: null, lockOwner: null } }
        ).catch(() => {});
      }
    }
  };

  memoryCache.inflightPromise = run().finally(() => {
    memoryCache.inflightPromise = null;
  });

  return memoryCache.inflightPromise;
};

/**
 * Returns the cached daily external market news snapshot + lastSuccessfulRefreshAt timestamp.
 * Does NOT fetch external APIs on every dashboard visit; reads persistent DB snapshot or memory cache,
 * and triggers a locked refresh only when no valid daily snapshot exists yet.
 */
const getMarketTrendsSnapshot = async () => {
  const nowMs = Date.now();

  if (
    memoryCache.items.length > 0 &&
    memoryCache.lastSuccessfulRefreshAt &&
    nowMs - new Date(memoryCache.lastSuccessfulRefreshAt).getTime() < DAILY_REFRESH_INTERVAL_MS
  ) {
    return {
      items: memoryCache.items,
      lastSuccessfulRefreshAt: memoryCache.lastSuccessfulRefreshAt
    };
  }

  if (isDbConnected()) {
    const dbSnapshot = await readDbSnapshot();
    if (dbSnapshot && Array.isArray(dbSnapshot.items) && dbSnapshot.items.length > 0) {
      const lastRefreshMs = dbSnapshot.lastSuccessfulRefreshAt
        ? new Date(dbSnapshot.lastSuccessfulRefreshAt).getTime()
        : 0;
      memoryCache.items = dbSnapshot.items;
      memoryCache.lastSuccessfulRefreshAt = dbSnapshot.lastSuccessfulRefreshAt
        ? new Date(dbSnapshot.lastSuccessfulRefreshAt).toISOString()
        : null;
      memoryCache.lastAttemptStatus = dbSnapshot.lastAttemptStatus || 'success';

      // If fresh within 24h, return immediately with zero external requests
      if (lastRefreshMs && nowMs - lastRefreshMs < DAILY_REFRESH_INTERVAL_MS) {
        return {
          items: memoryCache.items,
          lastSuccessfulRefreshAt: memoryCache.lastSuccessfulRefreshAt
        };
      }
    }
  }

  const refreshResult = await refreshDailyMarketTrends({
    force: false,
    triggeredBy: 'snapshot_read'
  });

  return {
    items: refreshResult.items || [],
    lastSuccessfulRefreshAt: refreshResult.lastSuccessfulRefreshAt || null
  };
};

const getMarketTrends = async () => {
  const snapshot = await getMarketTrendsSnapshot();
  return snapshot.items;
};

/**
 * Starts the automated daily market tech news scheduler.
 * Runs at startup (respecting the 24h distributed lock) and checks hourly so daily refreshes
 * execute reliably even with zero dashboard traffic and never duplicate across instances.
 */
const startDailyMarketNewsScheduler = () => {
  if (schedulerIntervalHandle) return;

  startupTimeoutHandle = setTimeout(() => {
    refreshDailyMarketTrends({ force: false, triggeredBy: 'startup_scheduler' })
      .then((res) => {
        if (res.refreshed) {
          console.log(`[MARKET TRENDS] Daily startup refresh completed (${res.items.length} articles).`);
        }
      })
      .catch((err) => {
        console.warn('[MARKET TRENDS] Startup refresh error:', err.message);
      });
  }, 1500);
  if (startupTimeoutHandle.unref) startupTimeoutHandle.unref();

  schedulerIntervalHandle = setInterval(() => {
    refreshDailyMarketTrends({ force: false, triggeredBy: 'daily_scheduler' })
      .then((res) => {
        if (res.refreshed) {
          console.log(`[MARKET TRENDS] Daily scheduled refresh updated ${res.items.length} articles.`);
        }
      })
      .catch((err) => {
        console.warn('[MARKET TRENDS] Scheduled refresh error:', err.message);
      });
  }, SCHEDULER_CHECK_INTERVAL_MS);
  if (schedulerIntervalHandle.unref) schedulerIntervalHandle.unref();

  console.log('[MARKET TRENDS] Daily automated news scheduler active (24h interval, multi-instance locked).');
};

const stopDailyMarketNewsScheduler = () => {
  if (startupTimeoutHandle) {
    clearTimeout(startupTimeoutHandle);
    startupTimeoutHandle = null;
  }
  if (schedulerIntervalHandle) {
    clearInterval(schedulerIntervalHandle);
    schedulerIntervalHandle = null;
  }
};

const clearMarketTrendsCache = () => {
  memoryCache = {
    items: [],
    lastSuccessfulRefreshAt: null,
    lastAttemptStatus: 'idle',
    inflightPromise: null
  };
};

module.exports = {
  DAILY_REFRESH_INTERVAL_MS,
  FRESH_WINDOW_MS,
  EXPANDED_WINDOW_MS,
  MAX_ARTICLE_AGE_MS,
  getMarketTrends,
  getMarketTrendsSnapshot,
  refreshDailyMarketTrends,
  startDailyMarketNewsScheduler,
  stopDailyMarketNewsScheduler,
  clearMarketTrendsCache,
  parseRssOrAtomItems,
  deduplicateAndRankTrends
};
