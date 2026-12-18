/**
 * Executes non-critical side effects (emails, notification fanouts, activity logs,
 * background stat recalculations) after the HTTP response without blocking callers.
 */
function runInBackground(label, fn) {
  setImmediate(() => {
    Promise.resolve()
      .then(fn)
      .catch((err) => {
        console.error(`[BG TASK ERROR] ${label}:`, err?.message || err);
      });
  });
}

module.exports = {
  runInBackground
};
