const express = require('express');
const crypto = require('crypto');
const { refreshDailyMarketTrends } = require('../services/marketTrendsService');

const router = express.Router();

const isAuthorizedCronSecret = (provided, expected) => {
  if (!provided || !expected) return false;
  const a = Buffer.from(String(provided));
  const b = Buffer.from(String(expected));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
};

/**
 * External cron / scheduled trigger endpoint for serverless or multi-instance environments.
 * Requires CRON_SECRET environment variable via `x-cron-secret` header or `Authorization: Bearer <secret>`.
 */
router.post('/refresh-market-trends', async (req, res) => {
  const configuredSecret = process.env.CRON_SECRET?.trim();
  if (!configuredSecret) {
    return res.status(503).json({
      success: false,
      message: 'External cron trigger is not configured (CRON_SECRET missing).'
    });
  }

  const bearerToken = req.headers.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.slice(7).trim()
    : '';
  const providedSecret = req.headers['x-cron-secret'] || bearerToken;

  if (!isAuthorizedCronSecret(providedSecret, configuredSecret)) {
    return res.status(403).json({
      success: false,
      message: 'Unauthorized cron trigger.'
    });
  }

  try {
    const force = Boolean(req.body?.force);
    const result = await refreshDailyMarketTrends({ force, triggeredBy: 'external_cron' });
    return res.status(200).json({
      success: true,
      refreshed: Boolean(result.refreshed),
      skipped: Boolean(result.skipped),
      itemCount: Array.isArray(result.items) ? result.items.length : 0,
      lastSuccessfulRefreshAt: result.lastSuccessfulRefreshAt || null
    });
  } catch (err) {
    console.error('External cron market trends refresh error:', err);
    return res.status(500).json({
      success: false,
      message: 'Failed to execute daily market trends refresh.'
    });
  }
});

module.exports = router;
