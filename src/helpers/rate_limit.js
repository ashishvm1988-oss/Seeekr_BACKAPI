// A minimal in-memory rate limiter. No new dependency, no external service —
// just a Map keyed by whatever string the caller passes (e.g. `signup:<ip>`),
// tracking a count within a fixed time window.
//
// Not distributed: counts live in this process's memory only. That's fine
// for the single Railway replica this app runs on today. If this ever scales
// to multiple replicas, swap this for a shared store (e.g. Redis) so limits
// are enforced across all of them instead of per-instance.
const buckets = new Map();

/**
 * Returns true if `key` has exceeded `limit` hits within the last `windowMs`.
 * Each call counts as one hit, whether or not it was already over the limit.
 */
function isRateLimited(key, { limit, windowMs }) {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || now - bucket.start > windowMs) {
    buckets.set(key, { start: now, count: 1 });
    return false;
  }
  bucket.count += 1;
  return bucket.count > limit;
}

// Periodic cleanup so this never grows unbounded over a long-running process.
// Anything untouched for a full day is stale enough to drop.
setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets) {
    if (now - bucket.start > 24 * 60 * 60 * 1000) buckets.delete(key);
  }
}, 60 * 60 * 1000).unref();

module.exports = { isRateLimited };
