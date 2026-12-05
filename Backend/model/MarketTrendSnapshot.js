const mongoose = require('mongoose');

/**
 * Persistent daily cache and distributed lock state for external market tech trends.
 * Ensures daily scheduled refreshes run once across multiple instances and survive restarts.
 */
const marketTrendSnapshotSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      default: 'daily_tech_news',
      unique: true,
      required: true
    },
    items: {
      type: [mongoose.Schema.Types.Mixed],
      default: []
    },
    lastSuccessfulRefreshAt: {
      type: Date,
      default: null
    },
    lastAttemptAt: {
      type: Date,
      default: null
    },
    lastAttemptStatus: {
      type: String,
      enum: ['idle', 'success', 'failed', 'empty'],
      default: 'idle'
    },
    lastError: {
      type: String,
      default: null
    },
    lockUntil: {
      type: Date,
      default: null
    },
    lockOwner: {
      type: String,
      default: null
    }
  },
  { timestamps: true }
);

module.exports = mongoose.model(
  'MarketTrendSnapshot',
  marketTrendSnapshotSchema,
  'market_trend_snapshots'
);
