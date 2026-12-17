'use strict';

const { goals } = require('mineflayer-pathfinder');

function createExplorer(bot, humanizer, state, config, logger) {
  const settings = config.explore || {};
  const maxRadius = settings.maxExploreRadius ?? 1200;
  let exploring = false;

  function origin() {
    return config.owner?.home || { x: 0, z: 0 };
  }

  function pickTarget() {
    const home = origin();
    const distance = settings.waypointDistance ?? 96;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const angle = Math.random() * Math.PI * 2;
      const x = Math.round(home.x + Math.cos(angle) * distance);
      const z = Math.round(home.z + Math.sin(angle) * distance);
      if (Math.hypot(x - home.x, z - home.z) <= maxRadius) return { x, z };
    }
    return { x: home.x + distance, z: home.z };
  }

  async function exploreOnce() {
    if (exploring || !bot.entity) return false;
    exploring = true;
    try {
      const target = pickTarget();
      logger.info(`exploring toward ${target.x}, ${target.z}`);
      await bot.pathfinder.goto(new goals.GoalXZ(target.x, target.z));
      state.addWaypoint({
        type: 'explore',
        x: target.x,
        y: Math.floor(bot.entity.position.y),
        z: target.z,
        dimension: bot.game?.dimension || 'overworld',
      });
      await humanizer.pause(1500);
      return true;
    } catch (err) {
      logger.debug(`explore failed: ${err.message}`);
      return false;
    } finally {
      exploring = false;
    }
  }

  async function returnHome() {
    const home = config.owner?.home;
    if (!home) return false;
    try {
      logger.info(`returning home to ${home.x}, ${home.z}`);
      await bot.pathfinder.goto(new goals.GoalNear(home.x, home.y ?? bot.entity.position.y, home.z, 8));
      return true;
    } catch (err) {
      logger.debug(`return home failed: ${err.message}`);
      return false;
    }
  }

  return { exploreOnce, returnHome, get exploring() { return exploring; } };
}

module.exports = { createExplorer };
