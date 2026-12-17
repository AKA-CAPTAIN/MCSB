'use strict';

// Keeps the bot light: watches event-loop lag, stretches heavy scan
// intervals when the machine is busy, prunes the chunk map, and logs
// memory at a slow cadence.

function median(values) {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function createPerformanceController(state, config, logger) {
  const settings = config.performance || {};
  const lagThreshold = settings.lagThresholdMs ?? 80;
  const minInterval = settings.minScanIntervalMs ?? 15000;
  const maxInterval = settings.maxScanIntervalMs ?? 180000;
  const samples = [];
  let timer = null;
  let pruneTimer = null;
  let memTimer = null;
  let last = Date.now();

  function getLag() {
    return Math.round(median(samples.slice(-10)));
  }

  function scanInterval(base) {
    const lag = getLag();
    if (lag > lagThreshold * 2) return Math.min(maxInterval, base * 4);
    if (lag > lagThreshold) return Math.min(maxInterval, base * 2);
    if (lag < lagThreshold / 4) return Math.max(minInterval, Math.round(base * 0.75));
    return base;
  }

  return {
    start() {
      timer = setInterval(() => {
        const now = Date.now();
        const drift = Math.max(0, now - last - 1000);
        last = now;
        samples.push(drift);
        if (samples.length > 60) samples.shift();
        if (drift > lagThreshold * 2) logger.debug(`event loop lag ${drift}ms`);
      }, 1000);
      if (timer.unref) timer.unref();

      pruneTimer = setInterval(() => {
        const max = settings.maxMapEntries ?? 50000;
        const removed = state.pruneMap?.(max) ?? 0;
        if (removed) logger.info(`pruned ${removed} old chunk entries (cap ${max})`);
      }, 60_000);
      if (pruneTimer.unref) pruneTimer.unref();

      memTimer = setInterval(() => {
        const m = process.memoryUsage();
        logger.debug(`memory rss=${Math.round(m.rss / 1048576)}MB heap=${Math.round(m.heapUsed / 1048576)}MB lag=${getLag()}ms`);
      }, 300_000);
      if (memTimer.unref) memTimer.unref();
    },
    stop() {
      for (const t of [timer, pruneTimer, memTimer]) if (t) clearInterval(t);
      timer = pruneTimer = memTimer = null;
    },
    getLag,
    scanInterval,
  };
}

module.exports = { createPerformanceController, median };
