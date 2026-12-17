'use strict';

// Heuristic landmark & player-base detection.
// It looks at loaded blocks around the bot for "man-made" signatures and
// clusters them. Everything is recorded into the local state file.

const PLAYER_INDICATORS = new Set([
  'chest', 'trapped_chest', 'barrel', 'crafting_table', 'furnace',
  'blast_furnace', 'smoker', 'anvil', 'chipped_anvil', 'damaged_anvil',
  'enchanting_table', 'brewing_stand', 'cauldron', 'water_cauldron',
  'beacon', 'respawn_anchor', 'lodestone', 'jukebox', 'shulker_box',
  'white_shulker_box', 'orange_shulker_box', 'magenta_shulker_box',
  'yellow_shulker_box', 'lime_shulker_box', 'pink_shulker_box',
  'gray_shulker_box', 'light_gray_shulker_box', 'cyan_shulker_box',
  'purple_shulker_box', 'blue_shulker_box', 'brown_shulker_box',
  'green_shulker_box', 'red_shulker_box', 'black_shulker_box',
  'glass', 'glass_pane', 'torch', 'wall_torch', 'lantern', 'campfire',
  'lectern', 'composter', 'note_block', 'redstone_lamp', 'hopper',
  'observer', 'piston', 'sticky_piston', 'dispenser', 'dropper',
]);

const STRUCTURE_SIGNS = {
  village: ['bell'],
  monument: ['sea_lantern', 'prismarine', 'prismarine_bricks', 'dark_prismarine'],
  portal: ['nether_portal', 'obsidian'],
  nether_base: ['crying_obsidian', 'respawn_anchor', 'ancient_debris'],
  mineshaft: ['rail', 'powered_rail', 'oak_planks'],
  dungeon: ['spawner', 'mossy_cobblestone'],
};

const ALL_SIGNATURES = new Set([
  ...PLAYER_INDICATORS,
  ...Object.values(STRUCTURE_SIGNS).flat(),
  'bed', 'white_bed', 'red_bed', 'blue_bed', 'green_bed', 'yellow_bed',
]);

function createStructureScanner(bot, state, config, logger, perf) {
  const scan = config.scan || {};
  const radius = scan.radius ?? 24;
  const threshold = scan.baseBlockThreshold ?? 12;
  const clusterRadius = scan.baseClusterRadius ?? 10;
  const dedupeRadius = scan.dedupeRadius ?? 48;
  let timer = null;
  let running = false;

  function classify(blockName) {
    const tags = [];
    if (PLAYER_INDICATORS.has(blockName)) tags.push('player');
    for (const [kind, names] of Object.entries(STRUCTURE_SIGNS)) {
      if (names.includes(blockName)) tags.push(kind);
    }
    if (blockName.endsWith('_bed')) tags.push('village', 'player');
    return tags;
  }

  async function scanOnce() {
    if (!bot.entity || running) return;
    running = true;
    try {
      const dimension = bot.game?.dimension || bot.dimension || 'overworld';
      const hits = [];

      const positions = bot.findBlocks({
        matching: (block) => ALL_SIGNATURES.has(block.name),
        maxDistance: radius,
        count: 512,
      });

      for (const pos of positions) {
        const block = bot.blockAt(pos);
        if (!block) continue;
        hits.push({ x: pos.x, y: pos.y, z: pos.z, name: block.name, tags: classify(block.name) });
      }

      const clusters = clusterHits(hits, clusterRadius);
      for (const cluster of clusters) {
        const playerHits = cluster.filter((h) => h.tags.includes('player'));
        const kinds = [...new Set(cluster.flatMap((h) => h.tags).filter((t) => t !== 'player'))];
        const center = centroid(cluster);

        if (playerHits.length >= threshold) {
          state.recordBase({
            x: Math.round(center.x),
            y: Math.round(center.y),
            z: Math.round(center.z),
            dimension,
            confidence: Math.min(0.95, 0.5 + playerHits.length / 60),
            blocks: playerHits.length,
            evidence: summarizeBlocks(playerHits),
            dedupeRadius,
          });
        }

        if (kinds.length) {
          state.addWaypoint({
            type: kinds[0],
            x: Math.round(center.x),
            y: Math.round(center.y),
            z: Math.round(center.z),
            dimension,
            evidence: summarizeBlocks(cluster),
          });
          logger.info(`landmark detected: ${kinds.join('/')} near ${Math.round(center.x)}, ${Math.round(center.z)}`);
        }
      }
    } catch (err) {
      logger.warn(`structure scan failed: ${err.message}`);
    } finally {
      running = false;
    }
  }

  function schedule() {
    const base = scan.intervalMs ?? 30000;
    const interval = perf ? perf.scanInterval(base) : base;
    timer = setTimeout(async () => {
      await scanOnce();
      schedule();
    }, interval);
    if (timer.unref) timer.unref();
  }

  return {
    start() {
      if (!scan.enabled) return;
      setTimeout(scanOnce, 8000).unref?.();
      schedule();
      logger.info(`structure scanner started (radius ${radius})`);
    },
    stop() {
      if (timer) clearTimeout(timer);
      timer = null;
    },
    scanOnce,
  };
}

function clusterHits(hits, radius) {
  const clusters = [];
  for (const hit of hits) {
    let placed = false;
    for (const cluster of clusters) {
      const c = centroid(cluster);
      if (Math.hypot(c.x - hit.x, c.z - hit.z) <= radius) {
        cluster.push(hit);
        placed = true;
        break;
      }
    }
    if (!placed) clusters.push([hit]);
  }
  return clusters;
}

function centroid(items) {
  const sum = items.reduce((acc, it) => ({ x: acc.x + it.x, y: acc.y + it.y, z: acc.z + it.z }), { x: 0, y: 0, z: 0 });
  return { x: sum.x / items.length, y: sum.y / items.length, z: sum.z / items.length };
}

function summarizeBlocks(items) {
  const counts = {};
  for (const it of items) counts[it.name] = (counts[it.name] ?? 0) + 1;
  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, n]) => `${name}×${n}`);
}

module.exports = { createStructureScanner, clusterHits, centroid };
