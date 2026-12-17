'use strict';

const fs = require('fs');
const path = require('path');

// Append-only JSONL activity log with single-file rotation.
// Every console log line and periodic movement/state traces land here,
// so a full session can be reviewed later.

class ActivityLog {
  constructor(file = 'data/activity.log', maxBytes = 5_000_000) {
    this.file = path.resolve(file);
    this.maxBytes = maxBytes;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
  }

  write(kind, data = {}) {
    let entry;
    try {
      entry = JSON.stringify({ ts: new Date().toISOString(), kind, ...data });
    } catch {
      entry = JSON.stringify({ ts: new Date().toISOString(), kind, note: 'unserializable data' });
    }
    try {
      if (fs.existsSync(this.file) && fs.statSync(this.file).size > this.maxBytes) {
        fs.renameSync(this.file, `${this.file}.1`);
      }
    } catch { /* rotation is best effort */ }
    try {
      fs.appendFileSync(this.file, `${entry}\n`);
    } catch { /* never crash the bot because of logging */ }
  }

  tail(maxLines = 300) {
    try {
      const lines = fs.readFileSync(this.file, 'utf8').split('\n').filter(Boolean);
      return lines.slice(-maxLines);
    } catch {
      return [];
    }
  }
}

function round(n, digits = 2) {
  return typeof n === 'number' ? Number(n.toFixed(digits)) : n;
}

function createMovementTrace(bot, extras = {}) {
  if (!bot?.entity) return null;
  const p = bot.entity.position;
  const v = bot.entity.velocity;
  return {
    pos: { x: round(p.x), y: round(p.y), z: round(p.z) },
    velocity: v ? { x: round(v.x), y: round(v.y), z: round(v.z) } : undefined,
    yaw: round(bot.entity.yaw),
    pitch: round(bot.entity.pitch),
    onGround: bot.entity.onGround,
    health: bot.health,
    food: bot.food,
    ...extras,
  };
}

module.exports = { ActivityLog, createMovementTrace, round };
