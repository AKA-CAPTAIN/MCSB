'use strict';

const { Movements } = require('mineflayer-pathfinder');
const { Vec3 } = require('vec3');
const { randomBetween } = require('./humanizer');

// Fast but human movement: sprint pulses, gap jumping, combat strafing,
// distance tracking. All decisions are cheap so the tick budget stays low.

function gapDecision({ aheadGround, aheadHeadBlocked, beyondGround }) {
  if (aheadHeadBlocked) return 'stop';
  if (!aheadGround && beyondGround) return 'jump';
  return 'none';
}

function createMovementController(bot, humanizer, state, config, logger) {
  const settings = config.movement || {};
  let timer = null;
  let sprintReleaseUntil = 0;
  let lastPos = null;

  function setupPathfinder() {
    const movements = new Movements(bot);
    movements.canDig = true;
    movements.allow1by1towers = false;
    movements.allowParkour = true;
    movements.allowSprinting = settings.sprint !== false;
    movements.maxDropDown = settings.maxDropDown ?? 3;
    movements.dontMineUnderFallingBlock = true;
    movements.canOpenDoors = true;
    bot.pathfinder.setMovements(movements);
  }

  function forwardVector() {
    const yaw = bot.entity.yaw;
    return { dx: -Math.sin(yaw), dz: -Math.cos(yaw) };
  }

  function evaluateGap() {
    const p = bot.entity.position.floored();
    const { dx, dz } = forwardVector();
    const ax = Math.round(p.x + dx);
    const az = Math.round(p.z + dz);
    const bx = Math.round(p.x + dx * 2);
    const bz = Math.round(p.z + dz * 2);
    const aheadGround = bot.blockAt(new Vec3(ax, p.y - 1, az));
    const aheadFeet = bot.blockAt(new Vec3(ax, p.y, az));
    const aheadHead = bot.blockAt(new Vec3(ax, p.y + 1, az));
    const beyondGround = bot.blockAt(new Vec3(bx, p.y - 1, bz));
    return gapDecision({
      aheadGround: !!aheadGround && aheadGround.boundingBox === 'block',
      aheadHeadBlocked: (aheadFeet && aheadFeet.boundingBox === 'block') ||
        (aheadHead && aheadHead.boundingBox === 'block'),
      beyondGround: !!beyondGround && beyondGround.boundingBox === 'block',
    });
  }

  function moving() {
    const c = bot.controlState || {};
    return c.forward || bot.pathfinder?.isMoving?.();
  }

  function manageSprint() {
    if (settings.sprint === false) return;
    if (!moving()) {
      if (bot.controlState?.sprint) bot.setControlState('sprint', false);
      return;
    }
    const now = Date.now();
    if (now < sprintReleaseUntil) return;
    if (Math.random() < 0.02) {
      bot.setControlState('sprint', false);
      sprintReleaseUntil = now + randomBetween(120, 260);
    } else {
      bot.setControlState('sprint', true);
      if (Math.random() < 0.01) sprintReleaseUntil = now + randomBetween(4000, 12000);
    }
  }

  function manageGapJump() {
    if (settings.jumpGap === false) return;
    if (!moving()) return;
    const decision = evaluateGap();
    if (decision === 'jump') {
      bot.setControlState('jump', true);
      setTimeout(() => bot.setControlState('jump', false), randomBetween(180, 320));
    }
  }

  let pendingDistance = 0;
  function trackDistance() {
    if (!lastPos) {
      lastPos = bot.entity.position.clone();
      return;
    }
    const d = bot.entity.position.distanceTo(lastPos);
    if (d > 0.05 && d < 10) pendingDistance += d;
    lastPos = bot.entity.position.clone();
    if (pendingDistance >= 5) {
      state.bumpStat('distanceWalked', Math.round(pendingDistance));
      pendingDistance = 0;
    }
  }

  let tick = 0;
  function onTick() {
    tick += 1;
    if (tick % 2 !== 0) return;
    if (!bot.entity) return;
    manageSprint();
    manageGapJump();
    trackDistance();
  }

  return {
    setupPathfinder,
    onTick,
    start() {
      timer = setInterval(onTick, 100);
      if (timer.unref) timer.unref();
      if (bot.pathfinder) setupPathfinder();
      logger.info('movement controller started');
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
      for (const c of ['forward', 'back', 'left', 'right', 'jump', 'sprint']) {
        try { bot.setControlState(c, false); } catch { /* noop */ }
      }
    },
    async dodge() {
      if (settings.dodgeInCombat === false || !humanizer.enabled) return;
      if (Math.random() > (settings.dodgeChance ?? 0.5)) return;
      const dir = Math.random() < 0.5 ? 'left' : 'right';
      bot.setControlState(dir, true);
      await humanizer.pause(200, 0.5);
      bot.setControlState(dir, false);
      if (Math.random() < 0.25) {
        bot.setControlState('jump', true);
        setTimeout(() => bot.setControlState('jump', false), 200);
      }
    },
    evaluateGap,
  };
}

module.exports = { createMovementController, gapDecision };
