'use strict';

const { Vec3 } = require('vec3');
const { countItem, hasItem, placeBlockNearby } = require('./tasks/craft');

// Quality-of-life automation: smelting, storage, torches, fishing, beds,
// armor/totem upkeep and light inventory sorting.

const KEEP = {
  default: 0,
  sword: 2, pickaxe: 2, axe: 2, shovel: 2, shield: 1, torch: 32,
  bread: 16, cooked_beef: 16, cooked_porkchop: 16, cooked_mutton: 16,
  cooked_chicken: 16, apple: 16, bucket: 1, water_bucket: 1,
  fishing_rod: 1, totem_of_undying: 1, crafting_table: 1,
};

function keepFor(name) {
  for (const [key, n] of Object.entries(KEEP)) {
    if (key !== 'default' && name.includes(key)) return n;
  }
  if (/helmet|chestplate|leggings|boots/.test(name)) return 1;
  return KEEP.default;
}

function createAutomationController(bot, humanizer, state, config, logger) {
  const settings = config.automation || {};
  let timer = null;
  let busy = false;
  let idleSince = Date.now();
  let lastTask = 'idle';

  async function equipUpkeep() {
    if (settings.autoArmor !== false) {
      try { await bot.armorManager?.equipAll?.(); } catch { /* noop */ }
    }
    if (settings.autoTotem !== false && hasItem(bot, 'totem_of_undying')) {
      const off = bot.inventory.slots[45];
      if (!off || off.name !== 'totem_of_undying') {
        const totem = bot.inventory.items().find((i) => i.name === 'totem_of_undying');
        if (totem) {
          try { await bot.equip(totem, 'off-hand'); } catch { /* noop */ }
        }
      }
    }
  }

  async function sortInventory() {
    if (settings.sortInventory === false) return false;
    const junk = bot.inventory.items().filter((i) => {
      const keep = keepFor(i.name);
      if (keep > 0) return false;
      if (/dirt|cobblestone|gravel|andesite|diorite|granite|tuff|netherrack|sand/.test(i.name)) {
        return countItem(bot, i.name) > 128;
      }
      if (/seeds$|rotten_flesh|poisonous_potato|bone$|string$/.test(i.name)) {
        return countItem(bot, i.name) > 16;
      }
      return false;
    });
    for (const item of junk.slice(0, 5)) {
      await bot.toss(item.type, null, 1);
      await humanizer.pause(150);
    }
    return junk.length > 0;
  }

  async function placeTorch() {
    if (!settings.autoTorch || !hasItem(bot, 'torch')) return false;
    const isNightNow = (bot.time?.timeOfDay ?? 0) >= 13000;
    if (!isNightNow) return false;
    const p = bot.entity.position.floored();
    for (let dx = -6; dx <= 6; dx += 3) {
      for (let dz = -6; dz <= 6; dz += 3) {
        const base = bot.blockAt(p.offset(dx, 0, dz));
        if (!base || base.name !== 'air') continue;
        const below = bot.blockAt(p.offset(dx, -1, dz));
        if (!below || below.boundingBox !== 'block' || below.name === 'air') continue;
        const isNight = (bot.time?.timeOfDay ?? 0) >= 13000;
        const light = below.light ?? (isNight ? 3 : 15);
        if (light > 4) continue;
        const torch = bot.inventory.items().find((i) => i.name === 'torch');
        if (!torch) return false;
        await bot.equip(torch, 'hand');
        await bot.placeBlock(below, new Vec3(0, 1, 0));
        await humanizer.pause(200);
        return true;
      }
    }
    return false;
  }

  async function sleepInBed() {
    if (!settings.autoSleep) return false;
    const time = bot.time?.timeOfDay ?? 0;
    if (time < 12500 || time > 23000) return false;
    const bed = bot.findBlock({ matching: (b) => b.name.endsWith('_bed'), maxDistance: 16 });
    if (!bed) return false;
    try {
      await bot.sleep(bed);
      lastTask = 'sleeping';
      return true;
    } catch {
      return false;
    }
  }

  async function smeltOnce() {
    if (!settings.autoSmelt) return false;
    const raw = bot.inventory.items().find((i) => /^raw_/.test(i.name) || i.name === 'sand' || i.name === 'cobblestone');
    if (!raw) return false;
    const fuel = bot.inventory.items().find((i) => ['coal', 'charcoal', 'oak_planks', 'oak_log', 'coal_block'].includes(i.name));
    if (!fuel) return false;
    let furnaceBlock = bot.findBlock({ matching: (b) => b.name === 'furnace', maxDistance: 16 });
    if (!furnaceBlock && hasItem(bot, 'furnace')) {
      await placeBlockNearby(bot, 'furnace', logger);
      furnaceBlock = bot.findBlock({ matching: (b) => b.name === 'furnace', maxDistance: 16 });
    }
    if (!furnaceBlock) return false;
    let furnace;
    try {
      furnace = await bot.openFurnace(furnaceBlock);
      if (!furnace.inputItem()) {
        await furnace.putFuel(fuel.type, null, Math.min(fuel.count, 8));
        await furnace.putInput(raw.type, null, Math.min(raw.count, 8));
        await humanizer.pause(600);
        await new Promise((r) => setTimeout(r, 5000));
        await furnace.takeOutput();
      }
      return true;
    } catch (err) {
      logger.debug(`smelt failed: ${err.message}`);
      return false;
    } finally {
      try { furnace?.close(); } catch { /* noop */ }
    }
  }

  async function depositLoot() {
    if (!settings.autoDeposit) return false;
    if (bot.inventory.emptySlotCount() > 4) return false;
    const chestBlock = bot.findBlock({ matching: (b) => b.name === 'chest' || b.name === 'barrel', maxDistance: settings.depositChestRadius ?? 16 });
    if (!chestBlock) return false;
    let chest;
    try {
      chest = await bot.openContainer(chestBlock);
      const junk = bot.inventory.items().filter((i) => keepFor(i.name) === 0 &&
        /cobblestone|dirt|gravel|andesite|diorite|granite|tuff|seeds|rotten_flesh|bone|string/.test(i.name));
      for (const item of junk) {
        await chest.deposit(item.type, null, item.count);
        await humanizer.pause(120);
      }
      return junk.length > 0;
    } catch (err) {
      logger.debug(`deposit failed: ${err.message}`);
      return false;
    } finally {
      try { chest?.close(); } catch { /* noop */ }
    }
  }

  async function farmOnce() {
    const hasFarmStuff = hasItem(bot, 'wheat_seeds') ||
      bot.inventory.items().some((i) => /_hoe$/.test(i.name)) ||
      hasItem(bot, 'wheat');
    if (!hasFarmStuff) return false;
    const crop = bot.findBlock({
      matching: (b) => /^(wheat|carrots|potatoes|beetroots)$/.test(b.name) && b.metadata >= 7,
      maxDistance: 24,
    });
    if (crop) {
      try {
        await bot.collectBlock.collect(crop);
        state.bumpStat('cropsHarvested', 1);
        return true;
      } catch { return false; }
    }
    const soil = bot.findBlock({
      matching: (b) => b.name === 'farmland' &&
        bot.blockAt(b.position.offset(0, 1, 0))?.name === 'air',
      maxDistance: 24,
    });
    const seeds = bot.inventory.items().find((i) => i.name === 'wheat_seeds');
    if (soil && seeds) {
      try {
        await bot.equip(seeds, 'hand');
        await bot.placeBlock(soil, new Vec3(0, 1, 0));
        await humanizer.pause(250);
        return true;
      } catch { return false; }
    }
    return false;
  }

  async function fishOnce() {
    if (!settings.autoFish) return false;
    if (Date.now() - idleSince < (settings.fishWhenIdleMs ?? 45000)) return false;
    if (!hasItem(bot, 'fishing_rod')) return false;
    const water = bot.findBlock({ matching: (b) => b.name === 'water', maxDistance: 16 });
    if (!water) return false;
    const rod = bot.inventory.items().find((i) => i.name === 'fishing_rod');
    try {
      await bot.equip(rod, 'hand');
      await humanizer.pause(400);
      lastTask = 'fishing';
      await bot.fish();
      idleSince = Date.now();
      state.bumpStat('fishCaught', 1);
      return true;
    } catch (err) {
      logger.debug(`fishing failed: ${err.message}`);
      return false;
    }
  }

  async function step() {
    if (busy || !bot.entity) return;
    busy = true;
    try {
      await equipUpkeep();
      if (await sleepInBed()) return;
      if (await farmOnce()) return;
      if (await placeTorch()) return;
      if (await sortInventory()) return;
      if (await depositLoot()) return;
      if (await smeltOnce()) return;
      if (await fishOnce()) return;
      lastTask = 'idle';
    } catch (err) {
      logger.debug(`automation error: ${err.message}`);
    } finally {
      busy = false;
    }
  }

  return {
    start() {
      timer = setInterval(step, settings.intervalMs ?? 5000);
      if (timer.unref) timer.unref();
      logger.info('automation controller started');
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
    noteActivity() { idleSince = Date.now(); },
    isBusy: () => busy,
    dropJunk: sortInventory,
    forceSleep: sleepInBed,
    forceTorch: placeTorch,
    forceFish: async () => { idleSince = 0; return fishOnce(); },
    get lastTask() { return lastTask; },
  };
}

module.exports = { createAutomationController, keepFor };
