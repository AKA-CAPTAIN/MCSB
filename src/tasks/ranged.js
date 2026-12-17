'use strict';

const { angleTo } = require('../humanizer');

// Bow usage with human charge times and simple target leading.
function createRangedController(bot, humanizer, logger) {
  function bow() {
    return bot.inventory.items().find((i) => i.name === 'bow');
  }

  function arrows() {
    return bot.inventory.items().filter((i) => i.name === 'arrow').reduce((n, i) => n + i.count, 0);
  }

  function hasRanged() {
    return !!bow() && arrows() > 0;
  }

  async function aimAt(target) {
    const eye = bot.entity.position.offset(0, bot.entity.height ?? 1.62, 0);
    const dist = target.position.distanceTo(eye);
    const flight = dist / 30;
    const predicted = target.position.offset(
      (target.velocity?.x ?? 0) * flight,
      (target.velocity?.y ?? 0) * flight * 0.5,
      (target.velocity?.z ?? 0) * flight,
    );
    const { yaw, pitch } = angleTo(eye, predicted.offset(0, 0.6, 0));
    const dropCompensation = Math.min(0.45, dist * 0.008);
    await humanizer.turn(bot, yaw, pitch + dropCompensation);
  }

  async function shootAt(target) {
    const b = bow();
    if (!b || arrows() === 0) return false;
    try {
      await bot.equip(b, 'hand');
      await aimAt(target);
      await humanizer.waitReaction();
      bot.activateItem();
      await humanizer.pause(1000, 0.15);
      bot.deactivateItem();
      logger.debug('bow shot released');
      return true;
    } catch (err) {
      logger.debug(`bow shot failed: ${err.message}`);
      bot.deactivateItem();
      return false;
    }
  }

  return { hasRanged, shootAt, aimAt };
}

module.exports = { createRangedController };
