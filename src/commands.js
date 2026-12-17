'use strict';

const { goals } = require('mineflayer-pathfinder');

// Owner command interface.
// Preferred channel: private message (/msg or /whisper). Chat is optional.
// Only the configured master username is accepted.

function parseCommand(message, prefix = '!', allowNoPrefix = false) {
  if (!message) return null;
  const trimmed = message.trim();
  let body;
  if (trimmed.startsWith(prefix)) body = trimmed.slice(prefix.length).trim();
  else if (allowNoPrefix) body = trimmed;
  else return null;
  if (!body) return null;
  const [name, ...args] = body.split(/\s+/);
  return { name: name.toLowerCase(), args, raw: body };
}

function inventorySummary(bot, limit = 8) {
  return bot.inventory.items()
    .sort((a, b) => b.count - a.count)
    .slice(0, limit)
    .map((i) => `${i.name}×${i.count}`)
    .join(', ');
}

const ALIASES = {
  s: 'status',
  t: 'task',
  m: 'mode',
  g: 'guard',
  st: 'stay',
  a: 'auto',
  c: 'come',
  f: 'follow',
  i: 'inv',
  p: 'players',
  w: 'where',
  hp: 'health',
  xy: 'coords',
  '?': 'help',
};

function resolveAlias(name) {
  return ALIASES[name] || name;
}

function createCommandController(bot, humanizer, config, logger, ctx = {}) {
  const settings = config.commands || {};
  const prefix = settings.prefix ?? '!';
  const via = settings.via ?? 'whisper';
  let warnedMaster = false;

  const channelAllowed = (channel) =>
    via === 'both' || (via === 'whisper' && channel === 'whisper') || (via === 'chat' && channel === 'chat');

  const replies = {
    help: () => ([
      'commands: status(s) task(t) mode(m) start stop pause resume',
      'modes: stay(st) guard(g) auto(a)',
      'move: home come(c) follow(f) goto',
      'assist: mine find where(w) scan bases map inv(i) players(p) time health(hp) dim coords(xy)',
      'other: note say tell eat drop sleep fish torch connect say',
      'shortcuts: ? = help, s = status, g = guard, c = come, i = inv, p = players',
    ].join(' | ')),
    scan: async () => {
      if (!ctx.structures && !ctx.terrain) return 'scanners not ready';
      await ctx.structures?.scanOnce?.();
      await ctx.terrain?.scanOnce?.();
      return `scan done: bases=${ctx.state?.data?.bases?.length ?? 0} chunks=${Object.keys(ctx.state?.data?.map ?? {}).length}`;
    },

    status: () => {
      const s = ctx.state?.summary?.() ?? {};
      return `task=${ctx.survival?.lastTask ?? '?'} mode=${ctx.survival?.mode ?? 'auto'} hp=${bot.health} food=${bot.food} chunks=${s.chunks ?? 0} bases=${s.bases ?? 0}`;
    },
    task: () => ctx.survival?.lastTask ?? '?',
    mode: () => ctx.survival?.mode ?? 'auto',
    start: () => {
      ctx.survival?.start?.();
      return 'survival loop started';
    },
    stop: () => {
      ctx.survival?.stop?.();
      return 'survival loop stopped';
    },
    pause: () => {
      ctx.survival?.stop?.();
      return 'paused';
    },
    resume: () => {
      ctx.survival?.start?.();
      return 'resumed';
    },
    stay: () => {
      ctx.survival?.setMode?.('stay');
      return 'staying here';
    },
    guard: () => {
      ctx.survival?.setMode?.('guard');
      return 'guarding this area';
    },
    auto: () => {
      ctx.survival?.setMode?.('auto');
      return 'auto survival mode';
    },
    home: () => {
      ctx.explorer?.returnHome?.();
      return 'heading home';
    },
    come: async () => {
      const name = config.owner?.master;
      const player = bot.players?.[name]?.entity;
      if (!player) return `${name} is not visible`;
      await bot.pathfinder.goto(new goals.GoalNear(player.position.x, player.position.y, player.position.z, 2));
      return `arrived near ${name}`;
    },
    follow: async (args) => {
      const name = args[0] || config.owner?.master;
      const player = bot.players?.[name]?.entity;
      if (!player) return `${name} is not visible`;
      bot.pathfinder.setGoal(new goals.GoalFollow(player, 3), true);
      return `following ${name}`;
    },
    goto: async (args) => {
      const [x, y, z] = args.map(Number);
      if ([x, y, z].some((n) => Number.isNaN(n))) return 'usage: goto <x> <y> <z>';
      await bot.pathfinder.goto(new goals.GoalBlock(x, y, z));
      return `arrived at ${x}, ${y}, ${z}`;
    },
    mine: async (args) => {
      const name = (args[0] || '').replace(/^minecraft:/, '');
      const count = Math.min(Number(args[1]) || 1, 32);
      if (!name) return 'usage: mine <block_name> [count]';
      let mined = 0;
      for (let i = 0; i < count; i += 1) {
        const block = bot.findBlock({ matching: (b) => b.name === name, maxDistance: 32 });
        if (!block) break;
        try {
          await bot.tool.equipForBlock(block, { requireHarvest: true });
          await bot.collectBlock.collect(block, { ignoreNoPath: true });
          mined += 1;
        } catch (err) {
          logger.debug(`mine command failed: ${err.message}`);
          break;
        }
      }
      return `mined ${mined}/${count} ${name}`;
    },
    find: (args) => {
      const name = (args[0] || '').replace(/^minecraft:/, '');
      const radius = Math.min(Number(args[1]) || 32, 64);
      if (!name) return 'usage: find <block_name> [radius]';
      const block = bot.findBlock({ matching: (b) => b.name === name, maxDistance: radius });
      if (!block) return `no ${name} within ${radius}`;
      return `${name} at ${block.position.x}, ${block.position.y}, ${block.position.z}`;
    },
    where: (args) => {
      const name = args[0] || config.owner?.master;
      const player = bot.players?.[name]?.entity;
      if (!player) return `${name} is not visible`;
      const p = player.position;
      return `${name} at ${Math.floor(p.x)}, ${Math.floor(p.y)}, ${Math.floor(p.z)}`;
    },
    inv: () => inventorySummary(bot) || 'inventory empty',
    players: () => {
      const names = Object.keys(bot.players || {}).filter((n) => n !== bot.username);
      return names.length ? names.join(', ') : 'nobody else online';
    },
    time: () => {
      const t = bot.time?.timeOfDay ?? 0;
      return `time ${t} (${t < 13000 ? 'day' : 'night'})`;
    },
    health: () => `hp=${bot.health} food=${bot.food} saturation=${bot.foodSaturation ?? '?'} oxygen=${bot.oxygenLevel ?? '?'} xp=${bot.experience?.level ?? 0}`,
    dim: () => bot.game?.dimension || 'overworld',
    coords: () => {
      const p = bot.entity.position;
      return `at ${Math.floor(p.x)}, ${Math.floor(p.y)}, ${Math.floor(p.z)} (${bot.game?.dimension || 'overworld'})`;
    },
    bases: () => {
      const bases = ctx.state?.data?.bases ?? [];
      const last = bases.slice(-3).map((b) => `#${b.id} ${b.x},${b.y},${b.z} conf=${b.confidence}`).join(' | ');
      return `${bases.length} base-like sites. ${last}`;
    },
    map: () => {
      const n = Object.keys(ctx.state?.data?.map ?? {}).length;
      return `mapped chunks: ${n}, waypoints: ${ctx.state?.data?.waypoints?.length ?? 0}`;
    },
    note: (args) => {
      const text = args.join(' ');
      if (!text) return 'usage: note <text>';
      ctx.addNote?.(text);
      return 'note saved';
    },
    say: (args) => {
      const text = args.join(' ');
      if (!text) return null;
      bot.chat(humanizer.maybeTypo(text));
      return null;
    },
    tell: (args) => {
      const [target, ...rest] = args;
      const text = rest.join(' ');
      if (!target || !text) return 'usage: tell <player> <message>';
      if (!bot.players?.[target]) return `${target} is not online`;
      bot.whisper(target, text);
      return null;
    },
    eat: () => {
      ctx.combat?.eatIfNeeded?.(true);
      return 'eating if possible';
    },
    drop: () => {
      ctx.automation?.dropJunk?.();
      return 'dropping junk';
    },
    sleep: () => {
      ctx.automation?.forceSleep?.();
      return 'trying to sleep';
    },
    fish: () => {
      ctx.automation?.forceFish?.();
      return 'trying to fish';
    },
    torch: () => {
      ctx.automation?.forceTorch?.();
      return 'placing torch if dark';
    },
    connect: (args) => {
      const name = args[0];
      if (!name) return `servers: ${Object.keys(config.servers || {}).join(', ') || 'none configured'}`;
      const ok = ctx.client?.switchServer?.(name);
      return ok ? `switching to ${name}` : `unknown server profile ${name}`;
    },
  };

  function handle(username, message, channel) {
    if (!settings.enabled) return;
    if (username === bot.username) return;
    if (!channelAllowed(channel)) return;
    const master = config.owner?.master;
    if (!master) {
      if (!warnedMaster) {
        logger.warn('owner.master is not set; commands are disabled');
        warnedMaster = true;
      }
      return;
    }
    if (username !== master) return;

    const cmd = parseCommand(message, prefix, channel === 'whisper');
    if (!cmd) return;
    const name = resolveAlias(cmd.name);
    const handler = replies[name];
    if (!handler) {
      respond(channel, username, `unknown command: ${cmd.name} (try help)`);
      return;
    }
    Promise.resolve()
      .then(() => handler(cmd.args))
      .then((reply) => {
        if (reply) respond(channel, username, reply);
      })
      .catch((err) => {
        logger.warn(`command ${name} failed: ${err.message}`);
        respond(channel, username, `${name} failed: ${err.message}`);
      });
  }

  function respond(channel, username, text) {
    for (const part of splitMessage(String(text), 240)) {
      if (channel === 'whisper') bot.whisper(username, part);
      else bot.chat(part);
    }
  }

  const onChat = (username, message) => handle(username, message, 'chat');
  const onWhisper = (username, message) => handle(username, message, 'whisper');

  return {
    attach() {
      bot.on('chat', onChat);
      bot.on('whisper', onWhisper);
      logger.info(`owner commands enabled via ${via} (prefix ${prefix})`);
    },
    detach() {
      bot.removeListener('chat', onChat);
      bot.removeListener('whisper', onWhisper);
    },
    parse: (m, channel = 'whisper') => parseCommand(m, prefix, channel === 'whisper'),
  };
}

function splitMessage(text, max = 240) {
  if (text.length <= max) return [text];
  const parts = [];
  let rest = text;
  while (rest.length > max) {
    let cut = rest.lastIndexOf(' | ', max);
    if (cut < max / 2) cut = rest.lastIndexOf(' ', max);
    if (cut < max / 2) cut = max;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).replace(/^\s*\|\s*/, '').trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

module.exports = { createCommandController, parseCommand, inventorySummary, splitMessage, resolveAlias, ALIASES };
