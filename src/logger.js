'use strict';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

function createLogger(level = 'info', activity) {
  const threshold = LEVELS[level] ?? LEVELS.info;

  function log(lvl, msg, extra) {
    if (LEVELS[lvl] < threshold) return;
    const line = `[${new Date().toISOString()}] ${lvl.toUpperCase().padEnd(5)} ${msg}`;
    const out = lvl === 'error' || lvl === 'warn' ? console.error : console.log;
    if (extra !== undefined) out(line, extra);
    else out(line);
    activity?.write?.('log', { level: lvl, message: String(msg), extra: safeExtra(extra) });
  }

  return {
    debug: (m, e) => log('debug', m, e),
    info: (m, e) => log('info', m, e),
    warn: (m, e) => log('warn', m, e),
    error: (m, e) => log('error', m, e),
  };
}

function safeExtra(extra) {
  if (extra === undefined) return undefined;
  if (extra instanceof Error) return { error: extra.message };
  if (typeof extra === 'object') {
    try {
      const text = JSON.stringify(extra);
      return text && text.length > 2000 ? { truncated: text.slice(0, 2000) } : extra;
    } catch {
      return String(extra);
    }
  }
  return extra;
}

module.exports = { createLogger };
