'use strict';

const { Vec3 } = require('vec3');

const TOOL_TIERS = [
  { material: 'wooden', ore: 'oak_log' },
  { material: 'stone', ore: 'cobblestone' },
  { material: 'iron', ore: 'iron_ingot' },
  { material: 'diamond', ore: 'diamond' },
];

const PLANK_RE = /_planks$/;
const LOG_RE = /_log$/;

function countItem(bot, name) {
  return bot.inventory.items().filter((i) => i.name === name).reduce((n, i) => n + i.count, 0);
}

function hasItem(bot, name, count = 1) {
  return countItem(bot, name) >= count;
}

function countPlanks(bot) {
  return bot.inventory.items().filter((i) => PLANK_RE.test(i.name)).reduce((n, i) => n + i.count, 0);
}

function firstPlank(bot) {
  const item = bot.inventory.items().find((i) => PLANK_RE.test(i.name));
  return item ? item.name : null;
}

async function equipBestTool(bot, block) {
  try {
    await bot.tool.equipForBlock(block, { requireHarvest: true });
    return true;
  } catch {
    return false;
  }
}

async function craftItem(bot, name, count = 1, logger) {
  const mcData = require('minecraft-data')(bot.version);
  const item = mcData.itemsByName[name];
  if (!item) {
    logger?.warn(`unknown item ${name}`);
    return false;
  }
  if (hasItem(bot, name, count)) return true;

  const tableBlock = bot.findBlock({ matching: (b) => b.name === 'crafting_table', maxDistance: 8 });
  const recipes = bot.recipesFor(item.id, null, 1, tableBlock || null);
  if (!recipes.length) {
    logger?.debug(`no recipe available for ${name} right now`);
    return false;
  }

  if (recipes[0].requiresTable && !tableBlock) {
    if (!(await placeBlockNearby(bot, 'crafting_table', logger))) return false;
  }
  const table = bot.findBlock({ matching: (b) => b.name === 'crafting_table', maxDistance: 8 });
  const finalRecipes = bot.recipesFor(item.id, null, count, table || null);
  if (!finalRecipes.length) return false;

  for (let made = 0; made < count; made += finalRecipes[0].result.count) {
    await bot.craft(finalRecipes[0], 1, table || null);
    await sleepJitter(250, 600);
    if (hasItem(bot, name, count)) break;
  }
  logger?.info(`crafted ${name}`);
  return hasItem(bot, name, count);
}

async function placeBlockNearby(bot, itemName, logger) {
  if (!hasItem(bot, itemName)) {
    const ok = await craftItem(bot, itemName, 1, logger);
    if (!ok) return false;
  }
  const item = bot.inventory.items().find((i) => i.name === itemName);
  if (!item) return false;
  const pos = bot.entity.position.floored();
  const offsets = [new Vec3(1, 0, 0), new Vec3(-1, 0, 0), new Vec3(0, 0, 1), new Vec3(0, 0, -1)];
  for (const offset of offsets) {
    const target = pos.plus(offset);
    const floor = bot.blockAt(target.offset(0, -1, 0));
    const space = bot.blockAt(target);
    if (floor && floor.boundingBox === 'block' && space && (space.name === 'air' || space.name === 'short_grass')) {
      try {
        await bot.equip(item, 'hand');
        await bot.placeBlock(floor, new Vec3(0, 1, 0));
        await sleepJitter(300, 700);
        return true;
      } catch (err) {
        logger?.debug(`could not place ${itemName}: ${err.message}`);
      }
    }
  }
  return false;
}

async function ensurePlanks(bot, logger, min = 4) {
  if (countPlanks(bot) >= min) return true;
  const log = bot.inventory.items().find((i) => LOG_RE.test(i.name));
  if (!log) return false;
  const plank = log.name.replace(LOG_RE, '_planks');
  await craftItem(bot, plank, Math.ceil(min / 4), logger);
  return countPlanks(bot) >= min;
}

async function ensureBasicTools(bot, logger) {
  await ensurePlanks(bot, logger, 4);
  const plan = ['crafting_table', 'stick', 'wooden_pickaxe', 'wooden_axe', 'wooden_sword'];
  for (const name of plan) {
    if (name === 'stick') {
      if (!hasItem(bot, 'stick', 4)) await craftItem(bot, 'stick', 4, logger);
      continue;
    }
    if (!hasItem(bot, name)) await craftItem(bot, name, 1, logger);
  }
}

async function ensureFurnace(bot, logger) {
  if (hasItem(bot, 'furnace')) return true;
  if (countItem(bot, 'cobblestone') < 8) return false;
  if (!(await ensurePlanks(bot, logger, 4))) return false;
  if (!hasItem(bot, 'crafting_table')) await craftItem(bot, 'crafting_table', 1, logger);
  return craftItem(bot, 'furnace', 1, logger);
}

async function upgradeTools(bot, logger) {
  for (const tier of [...TOOL_TIERS].reverse()) {
    const hasMaterial = hasItem(bot, tier.ore, tier.material === 'wooden' ? 1 : 3);
    if (!hasMaterial) continue;
    await ensurePlanks(bot, logger, 4);
    for (const kind of ['pickaxe', 'axe', 'sword']) {
      const name = `${tier.material}_${kind}`;
      if (!hasItem(bot, name)) await craftItem(bot, name, 1, logger);
    }
    return;
  }
}

async function ensureFood(bot, config, logger) {
  const foods = ['cooked_beef', 'cooked_porkchop', 'bread', 'apple', 'carrot', 'potato', 'beef', 'porkchop', 'mutton'];
  for (const food of foods) {
    if (hasItem(bot, food)) return true;
  }
  const wheat = countItem(bot, 'wheat');
  if (wheat >= 3) {
    await craftItem(bot, 'bread', 1, logger);
    return hasItem(bot, 'bread');
  }
  void config;
  return false;
}

function sleepJitter(min, max) {
  return new Promise((r) => setTimeout(r, min + Math.random() * (max - min)));
}

module.exports = {
  countItem,
  hasItem,
  countPlanks,
  firstPlank,
  equipBestTool,
  craftItem,
  placeBlockNearby,
  ensurePlanks,
  ensureBasicTools,
  ensureFurnace,
  upgradeTools,
  ensureFood,
};
