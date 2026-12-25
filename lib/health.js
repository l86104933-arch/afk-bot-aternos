'use strict';

function finite(value, fallback = 0) {
  return Number.isFinite(Number(value)) ? Number(value) : fallback;
}

function createHealthReport(input = {}) {
  const now = finite(input.now, Date.now());
  const startedAt = finite(input.startedAt, now);
  const memory = input.memoryUsage && typeof input.memoryUsage === 'object' ? input.memoryUsage : {};
  const heapUsed = Math.max(0, finite(memory.heapUsed));
  const heapTotal = Math.max(0, finite(memory.heapTotal));
  const connected = input.connected === true;
  const bot = input.bot && typeof input.bot === 'object' ? input.bot : null;
  const entityReady = Boolean(bot && bot.entity);
  const shuttingDown = input.shuttingDown === true;
  const ready = connected && entityReady && !shuttingDown;
  const errors = Array.isArray(input.errors) ? input.errors : [];
  const lastError = errors.length ? errors[errors.length - 1] : null;

  return {
    status: shuttingDown ? 'shutting_down' : ready ? 'ready' : 'degraded',
    ready,
    connected,
    entityReady,
    shuttingDown,
    uptimeSeconds: Math.max(0, Math.floor((now - startedAt) / 1000)),
    memory: {
      rssBytes: Math.max(0, finite(memory.rss)),
      heapUsedBytes: heapUsed,
      heapTotalBytes: heapTotal,
      heapUsedPercent: heapTotal > 0 ? Math.round((heapUsed / heapTotal) * 1000) / 10 : 0
    },
    errorCount: errors.length,
    lastErrorAt: lastError && typeof lastError.time === 'string' ? lastError.time : null,
    bot: ready ? {
      health: finite(bot.health),
      food: finite(bot.food),
      dimension: typeof bot.dimension === 'string' ? bot.dimension : 'unknown'
    } : null
  };
}

module.exports = { createHealthReport };
