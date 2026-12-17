'use strict';

// Threat scoring: turns a situation into a number so the bot can decide
// between ignoring, kiting, fighting, or fleeing.

const MOB_DANGER = {
  creeper: 6, warden: 10, wither: 8, ender_dragon: 8, ravager: 5,
  piglin_brute: 5, vindicator: 4, evoker: 4, blaze: 4, witch: 3.5,
  skeleton: 3, stray: 3, bogged: 3, zombie: 2, husk: 2.2, drowned: 2.2,
  spider: 2.2, cave_spider: 2.5, zombie_villager: 2, pillager: 2.5,
  enderman: 3, slime: 1.5, phantom: 2.5, magma_cube: 2, hoglin: 3,
  zoglin: 3, breeze: 4, silverfish: 1, endermite: 1,
};

const WEAPON_SCORE = [
  [/netherite_sword/, 5], [/diamond_sword/, 4.5], [/iron_sword/, 3.5],
  [/stone_sword/, 2.5], [/wooden_sword/, 1.5], [/netherite_axe/, 4],
  [/diamond_axe/, 3.8], [/iron_axe/, 3], [/trident/, 4],
];

function weaponScore(items = []) {
  let best = 0;
  for (const item of items) {
    for (const [re, score] of WEAPON_SCORE) {
      if (re.test(item.name)) best = Math.max(best, score);
    }
  }
  return best;
}

function armorScore(items = []) {
  const pieces = new Set();
  for (const item of items) {
    if (/_helmet$/.test(item.name)) pieces.add('helmet');
    if (/_chestplate$/.test(item.name)) pieces.add('chestplate');
    if (/_leggings$/.test(item.name)) pieces.add('leggings');
    if (/_boots$/.test(item.name)) pieces.add('boots');
  }
  return pieces.size;
}

function assessThreat(bot, entity, weights = {}) {
  const w = {
    health: 1.4, weapon: 1.0, armor: 0.8, distance: 0.6, mobType: 1.2, numbers: 1.0,
    ...weights,
  };
  if (!entity || !bot.entity) return { score: 0, factors: {} };

  const distance = entity.position.distanceTo(bot.entity.position);
  const factors = {
    health: w.health * Math.max(0, (20 - bot.health) / 20) * 3,
    weapon: entity.type === 'player' ? w.weapon * weaponScore(entity.heldItem ? [entity.heldItem] : []) : 0,
    armor: entity.type === 'player' ? w.armor * armorScore(Object.values(entity.equipment || {})) : 0,
    distance: w.distance * Math.max(0, (16 - distance) / 16) * 2,
    mobType: entity.type === 'player' ? w.mobType * 2 : w.mobType * (MOB_DANGER[entity.name] ?? 1),
    numbers: w.numbers * Math.max(0, nearbyEnemies(bot, entity) - 1) * 1.5,
  };
  const score = Object.values(factors).reduce((a, b) => a + b, 0);
  return { score: Math.round(score * 10) / 10, factors, distance };
}

function nearbyEnemies(bot, like) {
  const hostile = (e) =>
    e !== bot.entity &&
    (e.type === 'hostile' || e.type === 'player' || MOB_DANGER[e.name]) &&
    e.position.distanceTo(like.position) < 16;
  return Object.values(bot.entities).filter(hostile).length;
}

function decide(assessment, config = {}) {
  const flee = config.fleeThreshold ?? 4.5;
  const engage = config.engageThreshold ?? 2.0;
  const { score, distance } = assessment;

  if (distance <= 3.2 && score >= flee) return 'flee';
  if (score >= flee) return 'flee';
  if (score >= engage) return 'kite';
  return 'engage';
}

module.exports = { assessThreat, decide, weaponScore, armorScore, MOB_DANGER };
