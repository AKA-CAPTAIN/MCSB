'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  servers: {},
  account: { username: 'SurvivalBot', auth: 'offline' },
  profile: 'balanced',
  recent: [],
};

function mergeDefaults(parsed = {}) {
  return {
    ...structuredClone(DEFAULTS),
    ...parsed,
    servers: parsed.servers || {},
    account: { ...DEFAULTS.account, ...(parsed.account || {}) },
    recent: parsed.recent || [],
  };
}

function loadStore(file = 'data/tui.json') {
  try {
    return mergeDefaults(JSON.parse(fs.readFileSync(path.resolve(file), 'utf8')));
  } catch (err) {
    if (err.code !== 'ENOENT' && err.name !== 'SyntaxError') throw err;
    return structuredClone(DEFAULTS);
  }
}

function saveStore(store, file = 'data/tui.json') {
  const target = path.resolve(file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2));
  fs.renameSync(tmp, target);
}

function mergeServers(configServers = {}, savedServers = {}, recent = []) {
  const list = [];
  for (const [name, server] of Object.entries(configServers)) {
    list.push({ name, ...server, source: 'config' });
  }
  for (const [name, server] of Object.entries(savedServers)) {
    const existing = list.find((s) => s.name === name);
    if (existing) Object.assign(existing, server, { source: 'both' });
    else list.push({ name, ...server, source: 'saved' });
  }
  const rank = (s) => {
    const i = recent.indexOf(s.name);
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  return list.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

function upsertServer(store, server) {
  store.servers[server.name] = {
    host: server.host,
    port: server.port,
    auth: server.auth,
    username: server.username,
    version: server.version,
  };
  return store.servers[server.name];
}

function removeServer(store, name) {
  if (!(name in store.servers)) return false;
  delete store.servers[name];
  store.recent = store.recent.filter((n) => n !== name);
  return true;
}

function markRecent(store, name) {
  store.recent = [name, ...store.recent.filter((n) => n !== name)].slice(0, 10);
}

function validateServerInput(values = {}) {
  const errors = [];
  const port = Number(values.port);
  if (!values.name || !String(values.name).trim()) errors.push('Name required');
  if (!values.host || !String(values.host).trim()) errors.push('Host required');
  if (!Number.isInteger(port) || port < 1 || port > 65535) errors.push('Port must be 1-65535');
  if (!['offline', 'microsoft'].includes(values.auth)) errors.push('Auth must be offline or microsoft');
  return {
    ok: errors.length === 0,
    errors,
    server: {
      name: String(values.name || '').trim(),
      host: String(values.host || '').trim(),
      port,
      auth: values.auth,
      username: String(values.username || 'SurvivalBot').trim() || 'SurvivalBot',
    },
  };
}

module.exports = {
  DEFAULTS,
  loadStore,
  saveStore,
  mergeServers,
  upsertServer,
  removeServer,
  markRecent,
  validateServerInput,
  mergeDefaults,
};
