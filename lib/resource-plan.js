'use strict';

const SOURCE_HINTS = {
  cobblestone: [{ item: 'stone', gather: 'mine stone with a suitable pickaxe' }],
  stone: [{ item: 'stone', gather: 'mine stone with a suitable pickaxe' }],
  stone_bricks: [{ item: 'stone', gather: 'gather stone, then smelt/craft stone bricks' }],
  mossy_stone_bricks: [{ item: 'stone_bricks', gather: 'make stone bricks, then combine with vines or moss' }],
  deepslate_bricks: [{ item: 'cobbled_deepslate', gather: 'mine deepslate with a suitable pickaxe' }],
  polished_andesite: [{ item: 'andesite', gather: 'mine andesite, then craft polished andesite' }],
  oak_planks: [{ item: 'oak_log', gather: 'chop oak trees, then craft planks' }],
  spruce_planks: [{ item: 'spruce_log', gather: 'chop spruce trees, then craft planks' }],
  birch_planks: [{ item: 'birch_log', gather: 'chop birch trees, then craft planks' }],
  glass: [{ item: 'sand', gather: 'collect sand, then smelt glass' }],
  bricks: [{ item: 'clay_ball', gather: 'collect clay, smelt clay balls, then craft bricks' }]
};

function createResourcePlan(materials, inventory) {
  if (!Array.isArray(materials) || !Array.isArray(inventory)) throw new Error('Materials and inventory must be arrays.');
  const counts = new Map();
  for (const item of inventory) {
    if (!item || typeof item.name !== 'string') continue;
    const count = Number(item.count);
    if (Number.isFinite(count) && count > 0) counts.set(item.name, (counts.get(item.name) || 0) + count);
  }
  const rows = materials.map(material => {
    const name = String(material && material.name || '');
    const needed = Number(material && material.needed);
    if (!name || !Number.isInteger(needed) || needed < 0) throw new Error('Each material needs a name and non-negative integer requirement.');
    const available = counts.get(name) || 0;
    const shortage = Math.max(0, needed - available);
    return { name, needed, available, shortage, gathering: shortage ? (SOURCE_HINTS[name] || []).map(x => ({...x, priority: 'suggested source; crafting yield not calculated'})) : [] };
  });
  const missing = rows.filter(x => x.shortage > 0);
  return {
    ready: missing.length === 0,
    totalMaterialTypes: rows.length,
    shortageTypes: missing.length,
    totalMissingItems: missing.reduce((n, x) => n + x.shortage, 0),
    materials: rows,
    gatheringPlan: missing.map(x => ({ material: x.name, missing: x.shortage, targets: x.gathering })),
    limitations: 'Gathering targets are hints, not exact recipe calculations. No pathfinding, mining, crafting, inventory transfer or block placement is performed.'
  };
}

module.exports = { createResourcePlan, SOURCE_HINTS };
