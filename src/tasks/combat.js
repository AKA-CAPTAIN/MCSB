'use strict';

const { goals } = require('mineflayer-pathfinder');
const { assessThreat, decide } = require('../threat');

const FOOD_NAMES = [
  'cooked_beef', 'cooked_porkchop', 'cooked_mutton', 'cooked_chicken',
  'bread', 'apple', 'carrot', 'potato', 'beef', 'porkchop', 'mutton',
];

const WEAPONS = [
  'netherite_sword', 'diamond_sword', 'iron_sword', 'stone_sword', 'wooden_sword',
  'netherite_axe', 'diamond_axe', 'iron_axe', 'stone_axe', 'trident',
];

const HOSTILE = new Set([
  'zombie', 'husk', 'drowned', 'skeleton', 'stray', 'creeper', 'spider',
  'cave_spider', 'witch', 'pillager', 'vindicator', 'evoker', 'ravager',
  'enderman', 'slime', 'phantom', 'blaze', 'piglin', 'hoglin', 'zoglin',
  'warden', 'bogged', 'breeze',
]);

// Defensive combat inside normal player limits: no reach hacks, no aura,
// one locked target at a time until it dies or runs away.
function createCombatController(bot, humanizer, state, config, logger, movement, ranged) {
  const settings = config.survival || {};
  const threatCfg = config.threat || {};
  let lockedTarget = null;
  let fleeing = false;
  let timer = null;

  async function eatIfNeeded(force = false) {
    const threshold = force ? 20 : (settings.eatThreshold ?? 16);
    if (bot.food >= threshold && !force) return false;
    const item = bot.inventory.items().find((i) => FOOD_NAMES.includes(i.name));
    if (!item) return false;
    try {
      await bot.equip(item, 'hand');
      await humanizer.pause(150);
      await bot.consume();
      return true;
    } catch (err) {
      logger.debug(`eat failed: ${err.message}`);
      return false;
    }
  }

  async function equipBestWeapon() {
    const item = bot.inventory.items().find((i) => WEAPONS.some((w) => i.name === w));
    if (!item) return false;
    try {
      await bot.equip(item, 'hand');
      return true;
    } catch {
      return false;
    }
  }

  async function raiseShield(duration = 700) {
    const shield = bot.inventory.items().find((i) => i.name === 'shield');
    if (!shield) return false;
    try {
      const off = bot.inventory.slots[45];
      if (!off || off.name !== 'shield') await bot.equip(shield, 'off-hand');
      bot.activateItem(true);
      await humanizer.pause(duration, 0.3);
      bot.deactivateItem();
      return true;
    } catch {
      return false;
    }
  }

  function isThreat(entity) {
    if (!entity || entity === bot.entity || !entity.isValid) return false;
    if (entity.type === 'player') return settings.engagePlayers === true;
    return settings.engageMobs !== false && HOSTILE.has(entity.name);
  }

  function nearestThreat(maxDistance = 8) {
    return Object.values(bot.entities)
      .filter((e) => isThreat(e) && e.position.distanceTo(bot.entity.position) < maxDistance)
      .sort((a, b) => a.position.distanceTo(bot.entity.position) - b.position.distanceTo(bot.entity.position))[0] ?? null;
  }

  async function handleCreeper(creeper) {
    logger.info('creeper nearby: backing off');
    try {
      const p = bot.entity.position;
      const away = p.offset((p.x - creeper.position.x) * 3, 0, (p.z - creeper.position.z) * 3);
      await bot.pathfinder.goto(new goals.GoalNear(away.x, p.y, away.z, 3));
    } catch (err) {
      logger.debug(`creeper retreat failed: ${err.message}`);
    }
  }

  async function flee(threat) {
    if (fleeing) return;
    fleeing = true;
    logger.info('threat too high: fleeing');
    try {
      const p = bot.entity.position;
      const away = p.offset((p.x - threat.position.x) * 5, 0, (p.z - threat.position.z) * 5);
      bot.setControlState('sprint', true);
      await bot.pathfinder.goto(new goals.GoalNear(away.x, p.y, away.z, 4));
    } catch (err) {
      logger.debug(`flee failed: ${err.message}`);
    } finally {
      bot.setControlState('sprint', false);
      fleeing = false;
    }
  }

  async function engage(entity) {
    if (!isThreat(entity)) return;
    if (lockedTarget && lockedTarget !== entity) {
      const dist = lockedTarget.position.distanceTo(bot.entity.position);
      if (lockedTarget.isValid && dist < 50) return;
    }
    lockedTarget = entity;
    try {
      await equipBestWeapon();
      await humanizer.lookAtEntity(bot, entity);
      await humanizer.waitReaction();

      if (entity.name === 'creeper') {
        if (ranged?.hasRanged?.()) {
          for (let i = 0; i < 8 && entity.isValid; i += 1) {
            await handleCreeper(entity);
            const shot = await ranged.shootAt(entity);
            if (!shot) break;
            await new Promise((r) => setTimeout(r, 700));
          }
        } else {
          await handleCreeper(entity);
        }
        return;
      }

      bot.pvp.attack(entity);
      const deadline = Date.now() + 30_000;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 500));
        if (!entity.isValid) break;
        const dist = entity.position.distanceTo(bot.entity.position);
        if (dist > 16) break;

        const assessment = assessThreat(bot, entity, threatCfg.weights);
        const action = decide(assessment, threatCfg);
        if (action === 'flee') {
          await flee(entity);
          break;
        }
        if (movement && dist < 4) await movement.dodge();
        if (bot.health < (settings.fleeHealth ?? 8)) {
          await eatIfNeeded(true);
          await flee(entity);
          break;
        }
        if (bot.food < 18) await eatIfNeeded();
        if (entity.name === 'skeleton' || (entity.type === 'player' && Math.random() < 0.4)) {
          await raiseShield();
        }
      }
    } catch (err) {
      logger.debug(`combat error: ${err.message}`);
    } finally {
      try { bot.pvp.stop(); } catch { /* noop */ }
      if (lockedTarget && (!lockedTarget.isValid ||
        lockedTarget.position.distanceTo(bot.entity.position) > 50)) {
        lockedTarget = null;
      }
    }
  }

  function attach() {
    bot.on('entityHurt', (entity) => {
      if (entity !== bot.entity) return;
      const attacker = nearestThreat(12);
      if (attacker) engage(attacker);
    });

    timer = setInterval(() => {
      if (!bot.entity || lockedTarget || fleeing) return;
      const threat = nearestThreat(8);
      if (threat) engage(threat);
    }, 1000);
    if (timer.unref) timer.unref();
  }

  function detach() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  return {
    attach,
    detach,
    eatIfNeeded,
    engage,
    get lockedTarget() { return lockedTarget; },
  };
}

module.exports = { createCombatController, FOOD_NAMES, HOSTILE };
