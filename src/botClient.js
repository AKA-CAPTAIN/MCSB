'use strict';

const fs = require('fs');
const path = require('path');
const mineflayer = require('mineflayer');
const { pathfinder, Movements } = require('mineflayer-pathfinder');
const collectBlock = require('mineflayer-collectblock').plugin;
const toolPlugin = require('mineflayer-tool').plugin;
const { plugin: pvpPlugin } = require('mineflayer-pvp');
const armorManager = require('mineflayer-armor-manager');
const { msaPrinter } = require('./auth');
const { detectVersion, pickSupportedVersion, isPrivateHost } = require('./versionDetect');

function createBotClient(config, logger, state) {
  let server = { ...config.server };
  let bot = null;
  let stopped = false;
  let reconnectAttempt = 0;
  let reconnectTimer = null;
  let versionRetries = 0;

  async function resolveVersion() {
    if (server.version && server.version !== 'auto') return server.version;
    const info = await detectVersion(server.host, server.port);
    const reported = info?.version?.name;
    if (!reported) {
      logger.warn('could not detect the server version; falling back to 1.21.11');
      return '1.21.11';
    }
    const picked = pickSupportedVersion(reported);
    logger.info(`server reports version ${reported} (protocol ${info.version.protocol}); using ${picked || '1.21.11'}`);
    if (!picked) logger.warn(`version ${reported} is not supported by this mineflayer build; trying 1.21.11`);
    return picked || '1.21.11';
  }

  function buildOptions(version) {
    const options = {
      host: server.host,
      port: server.port,
      username: server.username,
      version: version || server.version || '1.21.11',
      auth: server.auth === 'microsoft' ? 'microsoft' : 'offline',
      hideErrors: false,
    };
    if (server.auth === 'microsoft') {
      options.onMsaCode = msaPrinter(logger);
      if (server.profilesFolder) options.profilesFolder = server.profilesFolder;
    }
    return options;
  }

  async function attach() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    try {
      const version = await resolveVersion();
      startBot(version);
    } catch (err) {
      logger.error(`could not start the bot: ${err.message}`);
      const delay = Math.min(60_000, 5000 * (reconnectAttempt + 1));
      reconnectAttempt += 1;
      reconnectTimer = setTimeout(attach, delay);
    }
  }

  function startBot(version) {
    const options = buildOptions(version);
    logger.info(`connecting to ${options.host}:${options.port} as ${options.username} (${options.auth}, ${options.version})`);
    if (options.auth === 'microsoft' && isPrivateHost(options.host)) {
      logger.info('tip: LAN worlds run in offline mode; auth "offline" avoids the browser login');
    }
    bot = mineflayer.createBot(options);

    bot.loadPlugin(pathfinder);
    bot.loadPlugin(collectBlock);
    bot.loadPlugin(toolPlugin);
    bot.loadPlugin(pvpPlugin);
    bot.loadPlugin(armorManager);

    on(bot, 'login', () => {
      reconnectAttempt = 0;
      logger.info(`logged in as ${bot.username} (uuid ${bot.entity?.uuid ?? 'n/a'})`);
    });

    on(bot, 'spawn', () => {
      const movements = new Movements(bot);
      movements.canDig = true;
      movements.allow1by1towers = false;
      movements.allowSprinting = true;
      bot.pathfinder.setMovements(movements);
      logger.info(`spawned in ${bot.game?.dimension || bot.dimension || 'world'} at ${fmtPos(bot.entity.position)}`);
    });

    on(bot, 'chat', (username, message) => {
      if (username === bot.username) return;
      logger.info(`<${username}> ${message}`);
      if (config.logging?.chatToFile) appendChat(state, { kind: 'chat', username, message });
    });

    on(bot, 'whisper', (username, message) => {
      logger.info(`[whisper] <${username}> ${message}`);
      if (config.logging?.chatToFile) appendChat(state, { kind: 'whisper', username, message });
    });

    on(bot, 'death', () => {
      state.bumpStat('deaths');
      logger.warn(`bot died at ${fmtPos(bot.entity.position)}`);
    });

    on(bot, 'playerJoined', (player) => {
      if (player.username === bot.username) return;
      state.bumpStat('playerEncounters');
      logger.info(`player joined: ${player.username}`);
    });

    on(bot, 'kicked', (reason, loggedIn) => {
      const text = formatReason(reason);
      logger.warn(`kicked (loggedIn=${loggedIn}): ${text}`);
      try {
        logger.debug(`kick reason raw: ${JSON.stringify(reason).slice(0, 500)}`);
      } catch { /* noop */ }

      if (/outdated|incompatible|unsupported|version/i.test(text)) {
        const wanted = extractVersion(text);
        if (wanted && wanted !== version && versionRetries < 2) {
          versionRetries += 1;
          server.version = wanted;
          logger.warn(`retrying with the version from the kick message: ${wanted}`);
        } else {
          logger.warn('hint: set the server Version to "auto" (or the world\'s exact version) and retry');
        }
      }
      if (/name (is )?(already )?(taken|in use)|already connected|another location/i.test(text)) {
        logger.warn('hint: that username is already in the world; change Username in the server entry');
      }
      if (/whitelist/i.test(text)) {
        logger.warn('hint: this world has a whitelist; add the bot username to it or disable it');
      }
      if (/invalid session|failed to verify username|not authenticated|unverified|premium/i.test(text)) {
        logger.warn('hint: this server verifies accounts; set Auth to microsoft and complete the browser login');
        logger.warn('hint: for a LAN world hosted by your own game, the same account cannot join twice - use a second premium account, or test against an offline-mode local server instead');
      }
      if (/fabric|forge|quilt|neoforge|loader|api installed/i.test(text)) {
        logger.warn('hint: the world requires client-side mods; a vanilla-protocol bot cannot satisfy that. Remove the requirement or use an unmodded world/server.');
      }
      if (/banned|blacklist/i.test(text)) stopped = true;
    });

    on(bot, 'error', (err) => {
      logger.error(`bot error: ${err.message}`);
    });

    on(bot, 'end', (reason) => {
      bot = null;
      if (stopped) {
        logger.info(`connection closed: ${reason}`);
        return;
      }
      reconnectAttempt += 1;
      const delay = Math.min(60_000, 5000 * reconnectAttempt);
      logger.warn(`disconnected (${reason}); reconnecting in ${Math.round(delay / 1000)}s`);
      // Intentionally NOT unref'd: the reconnect timer must keep the process
      // alive, otherwise a disconnect makes Node exit silently with code 0.
      reconnectTimer = setTimeout(attach, delay);
    });
  }

  function on(target, event, handler) {
    target.on(event, handler);
  }

  attach();

  return {
    get bot() {
      return bot;
    },
    get server() {
      return { ...server };
    },
    stop() {
      stopped = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = null;
      if (bot) bot.quit();
    },
    switchServer(name) {
      const profile = config.servers?.[name];
      if (!profile) return false;
      server = { ...config.server, ...profile };
      reconnectAttempt = 0;
      stopped = false;
      logger.info(`switching to server profile "${name}" (${server.host}:${server.port})`);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = null;
      if (bot) bot.quit();
      else attach();
      return true;
    },
  };
}

function appendChat(state, entry) {
  const file = path.resolve('data/chat.log');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    if (fs.statSync(file).size > 1_000_000) fs.renameSync(file, `${file}.1`);
  } catch { /* file does not exist yet */ }
  fs.appendFileSync(file, `${new Date().toISOString()} ${JSON.stringify(entry)}\n`);
}

function fmtPos(p) {
  if (!p) return 'unknown';
  return `${Math.floor(p.x)}, ${Math.floor(p.y)}, ${Math.floor(p.z)}`;
}

const REASON_TEXT = {
  'multiplayer.disconnect.unverified_username':
    'username could not be verified: this server requires a premium (Microsoft) account',
  'multiplayer.disconnect.incompatible': 'incompatible client version',
  'multiplayer.disconnect.outdated_client': 'outdated client version',
  'multiplayer.disconnect.outdated_server': 'outdated server version',
  'multiplayer.disconnect.name_taken': 'username already taken (someone is online with it)',
  'multiplayer.disconnect.not_whitelisted': 'not whitelisted on this server',
  'multiplayer.disconnect.banned': 'banned from this server',
  'multiplayer.disconnect.server_full': 'server is full',
};

function flattenChat(node) {
  if (node == null) return '';
  if (typeof node === 'string') {
    const trimmed = node.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('"')) {
      try { return flattenChat(JSON.parse(trimmed)); } catch { return node; }
    }
    return node;
  }
  if (Array.isArray(node)) return node.map(flattenChat).join('');
  if (typeof node !== 'object') return String(node);

  // NBT tag wrapper: { type: 'compound'|'list'|'string', value: ... }
  if (node.type && 'value' in node) {
    if (node.type === 'string') return String(node.value ?? '');
    if (node.type === 'compound' || node.type === 'list') return flattenChat(node.value);
    return '';
  }

  const asText = (v) => (typeof v === 'string' ? v : flattenChat(v));

  let out = '';
  if (node.text !== undefined) out += asText(node.text);
  if (node.translate !== undefined) {
    const key = asText(node.translate);
    const mapped = REASON_TEXT[key];
    const args = node.with !== undefined ? asText(node.with) : '';
    out += (mapped ? `${mapped} [${key}]` : key) + (args ? ` ${args}` : '');
  }
  if (node.extra !== undefined) out += flattenChat(node.extra);
  if (node[''] !== undefined) out += flattenChat(node['']);
  return out;
}

function extractVersion(text) {
  const m = String(text).match(/\b(\d+\.\d+(?:\.\d+)?)\b/);
  return m ? m[1] : null;
}

function formatReason(reason) {
  if (reason == null) return 'unknown';
  if (typeof reason === 'string') return flattenChat(reason) || reason;
  try {
    const text = flattenChat(reason.json ?? reason);
    if (text) return text;
  } catch { /* noop */ }
  try {
    const s = String(reason);
    if (s !== '[object Object]') return s;
  } catch { /* noop */ }
  try {
    return JSON.stringify(reason).slice(0, 300);
  } catch {
    return 'unknown';
  }
}

module.exports = { createBotClient, formatReason, flattenChat, extractVersion };
