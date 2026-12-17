'use strict';

const { equipBestTool } = require('./craft');

const LOG_BLOCKS = new Set([
  'oak_log', 'birch_log', 'spruce_log', 'jungle_log', 'acacia_log',
  'dark_oak_log', 'mangrove_log', 'cherry_log', 'pale_oak_log',
]);

const ORE_BLOCKS = new Set([
  'coal_ore', 'iron_ore', 'copper_ore', 'gold_ore', 'redstone_ore',
  'lapis_ore', 'diamond_ore', 'emerald_ore', 'deepslate_coal_ore',
  'deepslate_iron_ore', 'deepslate_copper_ore', 'deepslate_gold_ore',
  'deepslate_redstone_ore', 'deepslate_lapis_ore', 'deepslate_diamond_ore',
  'deepslate_emerald_ore',
]);

async function collectBlockSafe(bot, block, humanizer, logger) {
  if (!block) return false;
  try {
    await humanizer.lookAtEntity(bot, { position: block.position, height: 1 });
  } catch { /* look is best effort */ }
  try {
    await humanizer.pause(120);
    await bot.collectBlock.collect(block, { ignoreNoPath: true });
    await humanizer.pause(200);
    return true;
  } catch (err) {
    logger?.debug(`collect failed (${block.name}): ${err.message}`);
    return false;
  }
}

async function gatherWood(bot, humanizer, state, logger, target = 16) {
  const before = countLogs(bot);
  if (before >= target) return true;
  const log = bot.findBlock({
    matching: (b) => LOG_BLOCKS.has(b.name),
    maxDistance: 32,
  });
  if (!log) return false;
  const ok = await collectBlockSafe(bot, log, humanizer, logger);
  if (ok) state.bumpStat('blocksMined');
  return ok;
}

function countLogs(bot) {
  return bot.inventory.items()
    .filter((i) => LOG_BLOCKS.has(i.name))
    .reduce((n, i) => n + i.count, 0);
}

async function mineNearbyOre(bot, humanizer, state, logger, maxDistance = 24) {
  const ore = bot.findBlock({
    matching: (b) => ORE_BLOCKS.has(b.name),
    maxDistance,
  });
  if (!ore) return false;
  const ok = await equipBestTool(bot, ore);
  if (!ok) logger?.debug(`no suitable tool for ${ore.name}`);
  const mined = await collectBlockSafe(bot, ore, humanizer, logger);
  if (mined) {
    state.bumpStat('blocksMined');
    state.bumpOre(ore.name);
  }
  return mined;
}

async function gatherFood(bot, humanizer, state, logger) {
  const animals = Object.values(bot.entities).filter(
    (e) => e.name && ['cow', 'pig', 'sheep', 'chicken', 'rabbit'].includes(e.name) &&
      e.position.distanceTo(bot.entity.position) < 24,
  );
  if (!animals.length) return false;
  const target = animals.sort((a, b) =>
    a.position.distanceTo(bot.entity.position) - b.position.distanceTo(bot.entity.position))[0];
  try {
    const { goals } = require('mineflayer-pathfinder');
    await bot.pathfinder.goto(new goals.GoalNear(target.position.x, target.position.y, target.position.z, 2));
    await humanizer.lookAtEntity(bot, target);
    await humanizer.waitReaction();
    bot.pvp.attack(target);
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline && target.isValid) {
      await new Promise((r) => setTimeout(r, 400));
    }
    bot.pvp.stop();
    if (!target.isValid) state.bumpStat('mobsKilled');
    return true;
  } catch (err) {
    logger?.debug(`food hunt failed: ${err.message}`);
    return false;
  }
}

module.exports = { gatherWood, mineNearbyOre, gatherFood, countLogs, LOG_BLOCKS, ORE_BLOCKS };
