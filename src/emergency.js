'use strict';

const { Vec3 } = require('vec3');
const { goals } = require('mineflayer-pathfinder');

// Self-rescue skills for critical situations:
// MLG water/hay on long falls, lava/drowning/fire escapes, unstuck.
// Everything is best effort and throttled to keep ticks cheap.

function createEmergencyController(bot, humanizer, state, config, logger) {
  const settings = config.emergency || {};
  let timer = null;
  let handling = false;
  let lastActionAt = 0;
  let lastPos = null;
  let lastPosAt = 0;

  const canAct = () => !handling && Date.now() - lastActionAt > (settings.cooldownMs ?? 1500);

  async function guard(fn, label) {
    if (handling) return false;
    handling = true;
    lastActionAt = Date.now();
    try {
      const ok = await fn();
      if (ok) logger.warn(`emergency: ${label}`);
      return ok;
    } catch (err) {
      logger.debug(`emergency ${label} failed: ${err.message}`);
      return false;
    } finally {
      handling = false;
    }
  }

  function groundBelow(maxDepth = 6) {
    const p = bot.entity.position.floored();
    for (let i = 1; i <= maxDepth; i += 1) {
      const b = bot.blockAt(p.offset(0, -i, 0));
      if (b && b.boundingBox === 'block') return { block: b, depth: i };
    }
    return null;
  }

  async function attemptMlg() {
    const ground = groundBelow(5);
    if (!ground) return false;
    const item = bot.inventory.items().find((i) => i.name === 'water_bucket') ||
      bot.inventory.items().find((i) => i.name === 'hay_bale');
    if (!item) return false;
    await bot.equip(item, 'hand');
    await bot.look(bot.entity.yaw, -Math.PI / 2, true);
    await bot.placeBlock(ground.block, new Vec3(0, 1, 0));
    await humanizer.pause(300, 0.6);
    if (item.name === 'water_bucket') {
      setTimeout(async () => {
        try {
          const bucket = bot.inventory.items().find((i) => i.name === 'bucket');
          if (!bucket) return;
          await bot.equip(bucket, 'hand');
          const water = bot.findBlock({ matching: (b) => b.name === 'water', maxDistance: 3 });
          if (water) {
            await bot.lookAt(water.position.offset(0.5, 0.5, 0.5));
            bot.activateItem();
          }
        } catch { /* noop */ }
      }, 1500).unref?.();
    }
    return true;
  }

  async function lavaEscape() {
    const p = bot.entity.position.floored();
    let best = null;
    for (let dx = -8; dx <= 8; dx += 1) {
      for (let dz = -8; dz <= 8; dz += 1) {
        for (let dy = -2; dy <= 3; dy += 1) {
          const b = bot.blockAt(p.offset(dx, dy, dz));
          if (b && b.boundingBox === 'block' && !/lava|magma/.test(b.name)) {
            const d = Math.hypot(dx, dz) + Math.abs(dy);
            if (!best || d < best.d) best = { x: p.x + dx, y: p.y + dy + 1, z: p.z + dz, d };
            break;
          }
        }
      }
    }
    if (!best) return false;
    bot.setControlState('jump', true);
    await bot.pathfinder.goto(new goals.GoalBlock(best.x, best.y, best.z));
    bot.setControlState('jump', false);
    return true;
  }

  async function drowningEscape() {
    const head = bot.blockAt(bot.entity.position.offset(0, 1.6, 0));
    if (!head || head.name !== 'water') return false;
    bot.setControlState('jump', true);
    setTimeout(() => bot.setControlState('jump', false), 2500).unref?.();
    return true;
  }

  async function fireEscape() {
    const feet = bot.blockAt(bot.entity.position);
    if (!feet || !/fire/.test(feet.name)) return false;
    const water = bot.findBlock({ matching: (b) => b.name === 'water', maxDistance: 8 });
    if (water) {
      await bot.pathfinder.goto(new goals.GoalBlock(water.position.x, water.position.y + 1, water.position.z));
      return true;
    }
    bot.setControlState('sprint', true);
    bot.setControlState('forward', true);
    await humanizer.pause(800, 0.4);
    bot.setControlState('forward', false);
    return true;
  }

  async function unstuck() {
    if (!bot.pathfinder?.isMoving?.()) {
      lastPos = null;
      return false;
    }
    const now = Date.now();
    if (!lastPos || now - lastPosAt > 6000) {
      if (lastPos && bot.entity.position.distanceTo(lastPos) < 0.5) {
        bot.setControlState('jump', true);
        bot.setControlState('forward', true);
        setTimeout(() => {
          bot.setControlState('jump', false);
          bot.setControlState('forward', false);
        }, 600).unref?.();
        lastPos = null;
        return true;
      }
      lastPos = bot.entity.position.clone();
      lastPosAt = now;
    }
    return false;
  }

  async function onTick() {
    if (!bot.entity) return;
    const fallHeight = groundBelow(12)?.depth ?? 99;
    const falling = bot.entity.velocity?.y < -0.4;

    if (falling && fallHeight >= (settings.minFallHeight ?? 10) && canAct()) {
      await guard(attemptMlg, 'MLG water/hay');
      return;
    }
    const feet = bot.blockAt(bot.entity.position);
    if (settings.lavaEscape && feet && feet.name === 'lava' && canAct()) {
      await guard(lavaEscape, 'lava escape');
      return;
    }
    if (settings.drowning && bot.oxygenLevel !== undefined && bot.oxygenLevel < 10 && canAct()) {
      await guard(drowningEscape, 'drowning escape');
      return;
    }
    if (settings.fire && feet && /fire/.test(feet.name) && canAct()) {
      await guard(fireEscape, 'fire escape');
      return;
    }
    await unstuck();
  }

  return {
    start() {
      timer = setInterval(() => { onTick(); }, 250);
      if (timer.unref) timer.unref();
      logger.info('emergency controller started');
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
    attemptMlg,
    lavaEscape,
  };
}

module.exports = { createEmergencyController };
