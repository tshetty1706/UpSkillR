const SLOW_QUERY_THRESHOLD_MS = Number(process.env.SLOW_QUERY_MS) || 100;
const recentSlowQueries = [];
const MAX_SLOW_QUERIES = 300;

const QUERY_OPS = [
  'find',
  'findOne',
  'findOneAndUpdate',
  'findOneAndDelete',
  'countDocuments',
  'estimatedDocumentCount',
  'updateOne',
  'updateMany',
  'deleteOne',
  'deleteMany',
  'distinct'
];

function recordQueryTiming(collection, operation, durationMs) {
  if (durationMs <= SLOW_QUERY_THRESHOLD_MS) return;

  const entry = {
    collection: collection || 'unknown',
    operation,
    durationMs: Math.round(durationMs * 100) / 100,
    timestamp: new Date().toISOString()
  };

  recentSlowQueries.push(entry);
  if (recentSlowQueries.length > MAX_SLOW_QUERIES) {
    recentSlowQueries.shift();
  }

  console.warn(
    `[SLOW QUERY] ${entry.collection}.${entry.operation} took ${entry.durationMs.toFixed(1)} ms`
  );
}

/**
 * Global Mongoose plugin logging slow queries (> 100 ms) with collection & operation.
 * Note: Mongoose built-in debug mode can be toggled in development via MONGOOSE_DEBUG=true.
 */
function mongooseQueryTimingPlugin(schema) {
  for (const op of QUERY_OPS) {
    schema.pre(op, function preQueryTiming() {
      this._perfStartNs = process.hrtime.bigint();
    });

    schema.post(op, function postQueryTiming() {
      if (!this._perfStartNs) return;
      const durationMs = Number(process.hrtime.bigint() - this._perfStartNs) / 1e6;
      const coll = this.mongooseCollection?.collectionName || this.model?.collection?.name || 'unknown';
      recordQueryTiming(coll, op, durationMs);
    });
  }

  schema.pre('aggregate', function preAggTiming() {
    this._perfStartNs = process.hrtime.bigint();
  });

  schema.post('aggregate', function postAggTiming() {
    if (!this._perfStartNs) return;
    const durationMs = Number(process.hrtime.bigint() - this._perfStartNs) / 1e6;
    const coll = this._model?.collection?.name || 'unknown';
    recordQueryTiming(coll, 'aggregate', durationMs);
  });
}

function getRecentSlowQueries() {
  return [...recentSlowQueries];
}

function clearRecentSlowQueries() {
  recentSlowQueries.length = 0;
}

module.exports = {
  mongooseQueryTimingPlugin,
  getRecentSlowQueries,
  clearRecentSlowQueries,
  SLOW_QUERY_THRESHOLD_MS
};
