'use strict';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function randomBetween(min, max, rand = Math.random) {
  return min + rand() * (max - min);
}

function gaussian(mean, stdDev, rand = Math.random) {
  let u = 0;
  let v = 0;
  while (u === 0) u = rand();
  while (v === 0) v = rand();
  const n = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  return mean + n * stdDev;
}

class Humanizer {
  constructor(options = {}, logger) {
    this.options = {
      enabled: true,
      reactionMin: 180,
      reactionMax: 340,
      aimSpeed: 6,
      aimJitter: 0.4,
      typoChance: 0.06,
      breakEveryMin: 15,
      breakEveryMax: 45,
      breaksEnabled: true,
      ...options,
    };
    this.logger = logger;
    this.nextBreakAt = Date.now() + this.breakIntervalMs();
  }

  get enabled() {
    return this.options.enabled;
  }

  breakIntervalMs() {
    const minutes = randomBetween(this.options.breakEveryMin, this.options.breakEveryMax);
    return minutes * 60 * 1000;
  }

  reactionTime() {
    if (!this.enabled) return 0;
    return Math.max(80, gaussian((this.options.reactionMin + this.options.reactionMax) / 2, 40));
  }

  async pause(baseMs, jitterRatio = 0.35) {
    if (!this.enabled) return;
    const jitter = baseMs * jitterRatio;
    await sleep(Math.max(0, gaussian(baseMs, jitter)));
  }

  async waitReaction() {
    await sleep(this.reactionTime());
  }

  async maybeTakeBreak() {
    if (!this.enabled || !this.options.breaksEnabled) return;
    if (Date.now() < this.nextBreakAt) return;
    const duration = randomBetween(20_000, 90_000);
    this.logger?.info(`taking a short human-like break for ${Math.round(duration / 1000)}s`);
    await sleep(duration);
    this.nextBreakAt = Date.now() + this.breakIntervalMs();
  }

  async turn(bot, targetYaw, targetPitch) {
    if (!this.enabled) {
      await bot.look(targetYaw, targetPitch, true);
      return;
    }
    const steps = Math.max(1, Math.round(this.options.aimSpeed));
    let yaw = bot.entity.yaw;
    let pitch = bot.entity.pitch;
    const deltaYaw = shortestAngle(yaw, targetYaw);
    const deltaPitch = targetPitch - pitch;
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      const jitter = this.options.aimJitter * (Math.random() - 0.5);
      yaw += deltaYaw * t + jitter * 0.01;
      pitch += deltaPitch * t + jitter * 0.01;
      await bot.look(yaw, pitch, false);
      await sleep(randomBetween(18, 45));
    }
  }

  async lookAtEntity(bot, entity) {
    const { yaw, pitch } = angleTo(bot.entity.position.offset(0, bot.entity.height ?? 1.62, 0), entity.position.offset(0, (entity.height ?? 1) / 2, 0));
    await this.turn(bot, yaw, pitch);
  }

  maybeTypo(text) {
    if (!this.enabled || Math.random() > this.options.typoChance || text.length < 4) return text;
    const i = 1 + Math.floor(Math.random() * (text.length - 2));
    return text.slice(0, i) + text[i + 1] + text[i] + text.slice(i + 2);
  }
}

function shortestAngle(from, to) {
  let delta = (to - from) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

function angleTo(from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const groundDist = Math.sqrt(dx * dx + dz * dz);
  const yaw = Math.atan2(-dx, -dz);
  const pitch = Math.atan2(dy, groundDist);
  return { yaw, pitch };
}

module.exports = { Humanizer, sleep, randomBetween, gaussian, shortestAngle, angleTo };
