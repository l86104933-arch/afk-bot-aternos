'use strict';

function createRateLimiter(options = {}) {
  const windowMs = Number.isFinite(options.windowMs) && options.windowMs > 0 ? Math.floor(options.windowMs) : 60000;
  const maxRequests = Number.isInteger(options.maxRequests) && options.maxRequests > 0 ? options.maxRequests : 60;
  const maxEntries = Number.isInteger(options.maxEntries) && options.maxEntries > 0 ? options.maxEntries : 1000;
  const now = typeof options.now === 'function' ? options.now : Date.now;
  const entries = new Map();

  return function check(key) {
    const currentTime = now();
    const id = String(key || 'unknown').slice(0, 200);
    let entry = entries.get(id);

    if (!entry || currentTime - entry.startedAt >= windowMs || currentTime < entry.startedAt) {
      entry = { startedAt: currentTime, count: 0 };
      entries.set(id, entry);
    }

    entry.count += 1;
    entry.lastSeenAt = currentTime;

    if (entries.size > maxEntries) {
      for (const [entryKey, value] of entries) {
        if (currentTime - value.startedAt >= windowMs || currentTime < value.startedAt) entries.delete(entryKey);
      }
      while (entries.size > maxEntries) {
        let oldestKey = null;
        let oldestTime = Infinity;
        for (const [entryKey, value] of entries) {
          if (value.lastSeenAt < oldestTime) {
            oldestTime = value.lastSeenAt;
            oldestKey = entryKey;
          }
        }
        if (oldestKey === null) break;
        entries.delete(oldestKey);
      }
    }

    const allowed = entry.count <= maxRequests;
    const resetSeconds = Math.max(1, Math.ceil((entry.startedAt + windowMs - currentTime) / 1000));
    return {
      allowed,
      limit: maxRequests,
      remaining: Math.max(0, maxRequests - entry.count),
      retryAfterSeconds: allowed ? 0 : resetSeconds
    };
  };
}

module.exports = { createRateLimiter };
