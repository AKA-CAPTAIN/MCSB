#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { createLogger } = require('./logger');
const { ActivityLog, createMovementTrace } = require('./activityLog');
const { Humanizer } = require('./humanizer');
const { StateStore } = require('./state');
const { createBotClient } = require('./botClient');
const { createPerformanceController } = require('./performance');
const { createMovementController } = require('./movement');
const { createEmergencyController } = require('./emergency');
const { createAutomationController } = require('./automation');
const { createCommandController } = require('./commands');
const { createTerminalInput } = require('./terminal');
const { createTerrainScanner } = require('./scan/terrain');
const { createStructureScanner } = require('./scan/structures');
const { createCombatController } = require('./tasks/combat');
const { createRangedController } = require('./tasks/ranged');
const { createSurvivalLoop } = require('./tasks/survival');
const { validateConfig, applyProfile } = require('./configCheck');

function loadConfig() {
  const args = process.argv.slice(2);
  const flag = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const configPath = flag('--config') || path.join(__dirname, '..', 'config', 'default.json');
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));

  if (args.includes('--offline')) config.server.auth = 'offline';
  if (args.includes('--microsoft')) config.server.auth = 'microsoft';
  if (flag('--host')) config.server.host = flag('--host');
  if (flag('--port')) config.server.port = Number(flag('--port'));
  if (flag('--version')) config.server.version = flag('--version');
  if (flag('--username')) config.server.username = flag('--username');
  if (flag('--radius')) config.scan.radius = Number(flag('--radius'));
  if (flag('--profile')) config.performance.profile = flag('--profile');
  const serverName = flag('--server');
  if (serverName && config.servers?.[serverName]) {
    config.server = { ...config.server, ...config.servers[serverName] };
  }
  applyProfile(config, config.performance?.profile);
  return { config, args };
}

async function main() {
  const { config, args } = loadConfig();
  const activity = new ActivityLog(
    config.logging?.activityFile ?? 'data/activity.log',
    config.logging?.activityMaxBytes ?? 5_000_000,
  );
  const logger = createLogger(config.logging?.level ?? 'info', activity);
  activity.write('session', { event: 'start', version: config.server.version, host: config.server.host, port: config.server.port });

  for (const warning of validateConfig(config)) logger.warn(`config: ${warning}`);

  if (args[0] === 'auth') {
    logger.info('Starting Microsoft login helper. Tokens are cached for later runs.');
    config.server.auth = 'microsoft';
  }

  const state = new StateStore(config.stateFile ?? 'data/state.json', logger);
  const humanizer = new Humanizer(config.humanizer, logger);
  const perf = createPerformanceController(state, config, logger);
  perf.start();

  const client = createBotClient(config, logger, state);

  let wired = null;
  let ctrls = {};

  function teardown() {
    ctrls.survival?.stop();
    ctrls.terrain?.stop();
    ctrls.structures?.stop();
    ctrls.movement?.stop();
    ctrls.automation?.stop();
    ctrls.emergency?.stop();
    ctrls.combat?.detach();
    ctrls.commands?.detach();
    ctrls = {};
  }

  function wire(bot) {
    const movement = createMovementController(bot, humanizer, state, config, logger);
    movement.start();

    const ranged = createRangedController(bot, humanizer, logger);
    const combat = createCombatController(bot, humanizer, state, config, logger, movement, ranged);
    combat.attach();

    const automation = createAutomationController(bot, humanizer, state, config, logger);
    automation.start();

    const emergency = createEmergencyController(bot, humanizer, state, config, logger);
    emergency.start();

    const survival = createSurvivalLoop(bot, humanizer, state, config, logger, combat, { automation });
    survival.start();

    const terrain = createTerrainScanner(bot, state, config, logger, perf);
    terrain.start();
    const structures = createStructureScanner(bot, state, config, logger, perf);
    structures.start();

    const commands = createCommandController(bot, humanizer, config, logger, {
      survival,
      state,
      combat,
      automation,
      explorer: survival.explorer,
      structures,
      terrain,
      client,
      addNote: (text) => {
        const file = path.resolve('data/notes.log');
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.appendFileSync(file, `${new Date().toISOString()} ${text}\n`);
      },
    });
    commands.attach();

    ctrls = { movement, combat, automation, emergency, survival, terrain, structures, commands };
    logger.info('all controllers attached to the bot');
  }

  const reconcile = setInterval(() => {
    const bot = client.bot;
    if (bot && bot !== wired) {
      teardown();
      wired = bot;
      try {
        wire(bot);
      } catch (err) {
        logger.error(`wiring failed: ${err.message}`);
      }
    }
  }, 2000);
  if (reconcile.unref) reconcile.unref();

  const status = setInterval(() => {
    logger.info(`status: ${JSON.stringify({ task: ctrls.survival?.lastTask ?? 'starting', ...state.summary() })}`);
  }, 120_000);
  if (status.unref) status.unref();

  const trace = setInterval(() => {
    const bot = client.bot;
    if (!bot?.entity) return;
    const data = createMovementTrace(bot, {
      task: ctrls.survival?.lastTask,
      mode: ctrls.survival?.mode,
      target: ctrls.combat?.lockedTarget?.name,
      goal: bot.pathfinder?.goal?.constructor?.name,
      sleeping: bot.isSleeping,
    });
    if (data) activity.write('trace', data);
  }, config.logging?.traceIntervalMs ?? 10_000);
  if (trace.unref) trace.unref();

  const shutdown = () => {
    logger.info('shutting down...');
    activity.write('session', { event: 'end' });
    clearInterval(trace);
    teardown();
    perf.stop();
    state.save();
    client.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  const terminal = createTerminalInput({
    getBot: () => client.bot,
    logger,
    onLocal: (cmd) => {
      if (['q', 'quit', 'exit', 'stop'].includes(cmd)) shutdown();
      else if (cmd === 'status') logger.info(JSON.stringify(state.summary()));
      else if (cmd === 'help') logger.info('chat text is sent as-is; :q quits; :status shows stats');
      else logger.warn(`unknown local command :${cmd}`);
    },
  });
  terminal.start();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
