'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULT_STATE = {
  version: 1,
  createdAt: null,
  updatedAt: null,
  map: {},
  bases: [],
  waypoints: [],
  homes: [],
  stats: {
    chunksScanned: 0,
    blocksMined: 0,
    oresFound: {},
    mobsKilled: 0,
    playerEncounters: 0,
    deaths: 0,
    distanceWalked: 0,
  },
};

class StateStore {
  constructor(filePath = 'data/state.json', logger) {
    this.filePath = path.resolve(filePath);
    this.logger = logger;
    this.data = loadOrCreate(this.filePath);
    this.saveTimer = null;
  }

  recordChunk(cx, cz, info) {
    const key = `${cx},${cz}`;
    const isNew = !this.data.map[key];
    this.data.map[key] = { ...info, seenAt: new Date().toISOString() };
    if (isNew) this.data.stats.chunksScanned += 1;
    this.scheduleSave();
  }

  pruneMap(maxEntries) {
    const keys = Object.keys(this.data.map);
    if (keys.length <= maxEntries) return 0;
    const target = Math.floor(maxEntries * 0.9);
    const sorted = keys
      .map((k) => [k, this.data.map[k].seenAt || ''])
      .sort((a, b) => (a[1] < b[1] ? -1 : 1));
    const remove = keys.length - target;
    for (let i = 0; i < remove; i += 1) delete this.data.map[sorted[i][0]];
    this.scheduleSave();
    return remove;
  }

  recordBase(base) {
    const near = this.data.bases.find(
      (b) => Math.hypot(b.x - base.x, b.z - base.z) < (base.dedupeRadius ?? 48) && b.dimension === base.dimension,
    );
    if (near) {
      near.visits = (near.visits ?? 1) + 1;
      near.lastSeen = new Date().toISOString();
      near.confidence = Math.max(near.confidence ?? 0, base.confidence ?? 0);
      this.scheduleSave();
      return near;
    }
    const entry = {
      id: this.data.bases.length + 1,
      ...base,
      foundAt: new Date().toISOString(),
      visits: 1,
    };
    this.data.bases.push(entry);
    this.logger?.info(`recorded player-base-like site #${entry.id} at ${entry.x}, ${entry.y}, ${entry.z}`);
    this.scheduleSave();
    return entry;
  }

  addWaypoint(point) {
    const exists = this.data.waypoints.some(
      (w) => Math.hypot(w.x - point.x, w.z - point.z) < 16 && w.dimension === point.dimension,
    );
    if (exists) return null;
    this.data.waypoints.push({ ...point, at: new Date().toISOString() });
    this.scheduleSave();
    return point;
  }

  addHome(point) {
    this.data.homes.push({ ...point, at: new Date().toISOString() });
    this.scheduleSave();
  }

  bumpStat(key, amount = 1) {
    this.data.stats[key] = (this.data.stats[key] ?? 0) + amount;
    this.scheduleSave();
  }

  bumpOre(name) {
    const ores = this.data.stats.oresFound;
    ores[name] = (ores[name] ?? 0) + 1;
    this.scheduleSave();
  }

  scheduleSave() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.save();
    }, 5000);
    if (this.saveTimer.unref) this.saveTimer.unref();
  }

  save() {
    this.data.updatedAt = new Date().toISOString();
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.filePath);
  }

  summary() {
    const s = this.data.stats;
    return {
      chunks: s.chunksScanned,
      bases: this.data.bases.length,
      waypoints: this.data.waypoints.length,
      deaths: s.deaths,
      mobsKilled: s.mobsKilled,
      playerEncounters: s.playerEncounters,
      ores: s.oresFound,
    };
  }
}

function mergeWithDefaults(parsed = {}) {
  return {
    ...structuredClone(DEFAULT_STATE),
    ...parsed,
    map: parsed.map || {},
    bases: parsed.bases || [],
    waypoints: parsed.waypoints || [],
    homes: parsed.homes || [],
    stats: {
      ...DEFAULT_STATE.stats,
      ...(parsed.stats || {}),
      oresFound: { ...(parsed.stats?.oresFound || {}) },
    },
  };
}

function loadOrCreate(filePath) {
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    return mergeWithDefaults(JSON.parse(raw));
  } catch (err) {
    if (err.code !== 'ENOENT' && err.name !== 'SyntaxError') throw err;
    return { ...structuredClone(DEFAULT_STATE), createdAt: new Date().toISOString() };
  }
}

module.exports = { StateStore, DEFAULT_STATE, mergeWithDefaults };
