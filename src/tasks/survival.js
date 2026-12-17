'use strict';

const { goals } = require('mineflayer-pathfinder');
const { countItem, ensureBasicTools, upgradeTools, ensureFood, ensureFurnace, ensurePlanks, countPlanks } = require('./craft');
const { gatherWood, mineNearbyOre, gatherFood, countLogs } = require('./gather');
const { createShelterController } = require('./shelter');
const { createExplorer } = require('./explore');

const DEATH_POINT_TTL = 15 * 60 * 1000;
const MAX_RECOVERY_ATTEMPTS = 2;

function createSurvivalLoop(bot, humanizer, state, config, logger, combat, extras = {}) {
  const settings = config.survival || {};
  const automation = extras.automation;
  const shelter = createShelterController(bot, humanizer, logger);
  const explorer = createExplorer(bot, humanizer, state, config, logger);
  const failures = new Map();
  let running = false;
  let lastTask = 'idle';
  let mode = 'auto';
  let post = null;

  function setMode(next) {
    mode = ['auto', 'stay', 'guard'].includes(next) ? next : 'auto';
    if (mode === 'auto') {
      post = null;
      try { bot.pathfinder.setGoal(null); } catch { /* noop */ }
      failures.clear();
    } else {
      const p = bot.entity.position.floored();
      post = { x: p.x, y: p.y, z: p.z };
      logger.info(`mode ${mode} at ${p.x}, ${p.y}, ${p.z}`);
    }
    return mode;
  }

  bot.on('death', () => {
    const p = bot.entity?.position;
    if (!p) return;
    const previous = state.data.deathPoint;
    const attempts = previous ? (previous.attempts ?? 0) + 1 : 0;
    state.data.deathPoint = {
      x: Math.floor(p.x),
      y: Math.floor(p.y),
      z: Math.floor(p.z),
      dimension: bot.game?.dimension || 'overworld',
      at: Date.now(),
      attempts,
    };
    state.scheduleSave();
  });

  function bedNearby() {
    if (!settings.useBed) return false;
    return !!bot.findBlock({ matching: (b) => b.name.endsWith('_bed'), maxDistance: 16 });
  }

  function fail(task) {
    const n = (failures.get(task) ?? 0) + 1;
    failures.set(task, n);
    if (n >= (settings.maxTaskFailures ?? 3)) {
      logger.debug(`task ${task} failed ${n} times, cooling down`);
      setTimeout(() => failures.delete(task), 60_000).unref?.();
    }
    return n >= (settings.maxTaskFailures ?? 3);
  }

  function cool(task) {
    return (failures.get(task) ?? 0) >= (settings.maxTaskFailures ?? 3);
  }

  async function recoverItems() {
    const dp = state.data.deathPoint;
    if (!dp) return false;
    if (Date.now() - dp.at > DEATH_POINT_TTL || (dp.attempts ?? 0) >= MAX_RECOVERY_ATTEMPTS) {
      logger.info('giving up on death-drop recovery');
      state.data.deathPoint = null;
      state.scheduleSave();
      return false;
    }
    const dimension = bot.game?.dimension || 'overworld';
    if (dp.dimension !== dimension) {
      logger.info('death point is in another dimension; clearing');
      state.data.deathPoint = null;
      state.scheduleSave();
      return false;
    }
    if (bot.health < 8 || combat.lockedTarget) return false;

    lastTask = 'recover';
    try {
      const dist = bot.entity.position.distanceTo({ x: dp.x, y: dp.y, z: dp.z });
      if (dist > 8) {
        await bot.pathfinder.goto(new goals.GoalNear(dp.x, dp.y, dp.z, 3));
      }
      await humanizer.pause(1500, 0.4);
      state.data.deathPoint = null;
      state.bumpStat('deathsRecovered');
      logger.info('recovered death drop area');
      return true;
    } catch (err) {
      logger.debug(`recovery failed: ${err.message}`);
      dp.attempts = (dp.attempts ?? 0) + 1;
      state.scheduleSave();
      return false;
    }
  }

  async function step() {
    if (running || !bot.entity) return;
    if (bot.isSleeping) {
      lastTask = 'sleeping';
      return;
    }
    if (automation?.isBusy?.()) {
      lastTask = 'automation';
      return;
    }
    running = true;
    try {
      await humanizer.maybeTakeBreak();

      if (await recoverItems()) return;

      if (!bedNearby() && await shelter.tick()) {
        lastTask = 'shelter';
        return;
      }

      if (bot.food <= (settings.eatThreshold ?? 16)) {
        lastTask = 'eat';
        const ate = await combat.eatIfNeeded();
        if (!ate) await ensureFood(bot, config, logger);
        return;
      }

      if (bot.health < (settings.fleeHealth ?? 8)) {
        lastTask = 'heal';
        await combat.eatIfNeeded(true);
        return;
      }

      if (mode !== 'auto') {
        lastTask = mode;
        if (post && bot.entity.position.distanceTo(post) > 12) {
          try {
            await bot.pathfinder.goto(new goals.GoalNear(post.x, post.y, post.z, 2));
          } catch (err) {
            logger.debug(`return to post failed: ${err.message}`);
          }
        }
        return;
      }

      if (!cool('tools')) {
        lastTask = 'tools';
        await ensureBasicTools(bot, logger);
        await upgradeTools(bot, logger);
      }

      const rawOres = countItem(bot, 'raw_iron') + countItem(bot, 'raw_gold') + countItem(bot, 'raw_copper');
      if (rawOres >= 4 && !cool('furnace')) {
        lastTask = 'furnace';
        const ok = await ensureFurnace(bot, logger);
        if (!ok) fail('furnace');
      }

      if (countLogs(bot) < (settings.woodStock ?? 16) && !cool('wood')) {
        lastTask = 'wood';
        const ok = await gatherWood(bot, humanizer, state, logger, settings.woodStock ?? 16);
        if (!ok) fail('wood');
        return;
      }

      if (countPlanks(bot) < 4 && !cool('planks')) {
        lastTask = 'planks';
        const ok = await ensurePlanks(bot, logger, 4);
        if (!ok) fail('planks');
        return;
      }

      if (!cool('ore')) {
        lastTask = 'ore';
        const ok = await mineNearbyOre(bot, humanizer, state, logger);
        if (!ok) fail('ore');
        if (ok) return;
      }

      if (countItem(bot, 'cooked_beef') + countItem(bot, 'bread') < (settings.minFoodStock ?? 6) && !cool('food')) {
        lastTask = 'food';
        const ok = await gatherFood(bot, humanizer, state, logger);
        if (!ok) fail('food');
        return;
      }

      if (config.explore?.enabled && !cool('explore')) {
        lastTask = 'explore';
        const ok = await explorer.exploreOnce();
        if (!ok) fail('explore');
        else if (config.explore?.returnWhenFull && inventoryNearlyFull(bot)) {
          await explorer.returnHome();
        }
        return;
      }

      lastTask = 'idle';
      await humanizer.pause(3000, 0.5);
    } catch (err) {
      logger.warn(`survival step error: ${err.message}`);
    } finally {
      running = false;
    }
  }

  let timer = null;
  return {
    start() {
      timer = setInterval(() => { step(); }, 4000);
      if (timer.unref) timer.unref();
      logger.info('survival loop started');
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
    step,
    explorer,
    shelter,
    setMode,
    get mode() { return mode; },
    get post() { return post; },
    get lastTask() { return lastTask; },
  };
}

function inventoryNearlyFull(bot) {
  const empty = bot.inventory.emptySlotCount();
  return empty <= 4;
}

module.exports = { createSurvivalLoop };
