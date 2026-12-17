'use strict';

const { Vec3 } = require('vec3');

const INTERESTING = [
  'coal_ore', 'iron_ore', 'copper_ore', 'gold_ore', 'redstone_ore',
  'lapis_ore', 'diamond_ore', 'emerald_ore', 'deepslate_coal_ore',
  'deepslate_iron_ore', 'deepslate_copper_ore', 'deepslate_gold_ore',
  'deepslate_redstone_ore', 'deepslate_lapis_ore', 'deepslate_diamond_ore',
  'deepslate_emerald_ore', 'ancient_debris', 'quartz_ore',
];

function mergeChunkSample(prev, sample) {
  if (!prev) {
    return {
      surface: sample.surface ?? null,
      maxSurface: sample.surface ?? null,
      ores: sample.ores ?? 0,
      samples: 1,
    };
  }
  return {
    surface: sample.surface == null ? prev.surface : Math.min(prev.surface ?? Infinity, sample.surface),
    maxSurface: Math.max(prev.maxSurface ?? -Infinity, sample.surface ?? -Infinity),
    ores: (prev.ores ?? 0) + (sample.ores ?? 0),
    samples: (prev.samples ?? 1) + 1,
  };
}

function createTerrainScanner(bot, state, config, logger, perf) {
  const scan = config.scan || {};
  const radius = scan.radius ?? 24;
  const step = scan.step ?? 4;
  let timer = null;
  let running = false;

  async function scanOnce() {
    if (!bot.entity || running) return;
    running = true;
    try {
      const origin = bot.entity.position.floored();
      const dimension = bot.game?.dimension || bot.dimension || 'overworld';
      const chunkStats = new Map();
      const ores = {};
      let water = 0;
      let lava = 0;

      for (let dx = -radius; dx <= radius; dx += step) {
        for (let dz = -radius; dz <= radius; dz += step) {
          const x = origin.x + dx;
          const z = origin.z + dz;
          const chunkKey = `${Math.floor(x / 16)},${Math.floor(z / 16)}`;

          let surface = null;
          let columnOres = 0;
          for (let y = Math.min(origin.y + 24, 319); y >= Math.max(origin.y - 48, -64); y -= 1) {
            const block = bot.blockAt(new Vec3(x, y, z));
            if (!block || block.name === 'air') continue;
            if (block.name === 'water') water += 1;
            else if (block.name === 'lava') lava += 1;
            if (INTERESTING.includes(block.name)) {
              columnOres += 1;
              ores[block.name] = (ores[block.name] ?? 0) + 1;
            }
            if (!surface && block.boundingBox === 'block' && block.name !== 'water' && block.name !== 'lava') {
              surface = y;
            }
          }

          chunkStats.set(chunkKey, mergeChunkSample(chunkStats.get(chunkKey), { surface, ores: columnOres }));
        }
      }

      for (const [chunkKey, stats] of chunkStats) {
        const [cx, cz] = chunkKey.split(',').map(Number);
        const existing = state.data.map[chunkKey];
        state.recordChunk(cx, cz, {
          dimension,
          surface: stats.surface,
          maxSurface: stats.maxSurface,
          ores: Math.max(existing?.ores ?? 0, stats.ores),
          samples: stats.samples,
        });
      }

      for (const [name, count] of Object.entries(ores)) {
        if (count > 0) state.bumpOre(name);
      }
      if (Object.keys(ores).length) {
        logger.info(`terrain scan: ${Object.entries(ores).map(([n, c]) => `${n}×${c}`).join(', ')}`);
      }
      if (water || lava) logger.debug(`terrain scan: water=${water} lava=${lava}`);
    } catch (err) {
      logger.warn(`terrain scan failed: ${err.message}`);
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
      setTimeout(scanOnce, 5000).unref?.();
      schedule();
      logger.info(`terrain scanner started (radius ${radius}, step ${step})`);
    },
    stop() {
      if (timer) clearTimeout(timer);
      timer = null;
    },
    scanOnce,
  };
}

module.exports = { createTerrainScanner, mergeChunkSample };
