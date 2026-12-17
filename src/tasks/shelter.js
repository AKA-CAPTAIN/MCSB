'use strict';

const { Vec3 } = require('vec3');

// Simple, cautious "dig-in" shelter: at night the bot digs 2 blocks down
// (only through safe solid blocks) and seals itself, then digs out at dawn.
function createShelterController(bot, humanizer, logger) {
  let shelterPos = null;
  let sleeping = false;

  function isNight() {
    const time = bot.time?.timeOfDay ?? 0;
    return time >= 13000 && time <= 23000;
  }

  function safeToDig(block) {
    if (!block) return false;
    const solid = new Set(['stone', 'dirt', 'grass_block', 'deepslate', 'andesite', 'diorite', 'granite', 'tuff', 'sand', 'gravel', 'netherrack']);
    return solid.has(block.name);
  }

  async function enter() {
    if (shelterPos || sleeping) return false;
    const p = bot.entity.position.floored();
    const below1 = bot.blockAt(p.offset(0, -1, 0));
    const below2 = bot.blockAt(p.offset(0, -2, 0));
    const below3 = bot.blockAt(p.offset(0, -3, 0));
    if (![below1, below2, below3].every(safeToDig)) return false;

    try {
      logger.info('night: digging a small shelter');
      shelterPos = p;
      await bot.dig(below1);
      await humanizer.pause(300);
      await bot.dig(below2);
      await humanizer.pause(300);
      const filler = bot.inventory.items().find((i) => /dirt|cobblestone|planks/.test(i.name));
      if (filler) {
        await bot.equip(filler, 'hand');
        const above = bot.blockAt(bot.entity.position.offset(0, 2, 0));
        if (above) await bot.placeBlock(above, new Vec3(0, -1, 0));
      }
      sleeping = true;
      return true;
    } catch (err) {
      logger.debug(`shelter failed: ${err.message}`);
      shelterPos = null;
      return false;
    }
  }

  async function leave() {
    if (!sleeping || !shelterPos) return;
    try {
      for (let i = 0; i < 3; i += 1) {
        const up = bot.blockAt(bot.entity.position.floored().offset(0, 2, 0));
        if (!up || up.name === 'air') break;
        await bot.dig(up);
        await humanizer.pause(250);
      }
      logger.info('dawn: leaving shelter');
    } catch (err) {
      logger.debug(`could not leave shelter cleanly: ${err.message}`);
    } finally {
      sleeping = false;
      shelterPos = null;
    }
  }

  async function tick() {
    if (!sleeping && isNight()) await enter();
    else if (sleeping && !isNight()) await leave();
    return sleeping;
  }

  return { tick, enter, leave, isNight, get sleeping() { return sleeping; } };
}

module.exports = { createShelterController };
