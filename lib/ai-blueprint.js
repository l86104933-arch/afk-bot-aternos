'use strict';

const ALLOWED_BLOCKS = new Set([
  'cobblestone','stone','stone_bricks','mossy_stone_bricks','oak_planks',
  'spruce_planks','birch_planks','glass','bricks','deepslate_bricks','polished_andesite'
]);

function parseAIBlueprint(raw, origin) {
  if (!origin || !['x','y','z'].every(k => Number.isInteger(origin[k]))) {
    throw new Error('Blueprint origin must contain integer x/y/z coordinates.');
  }
  const text = String(raw || '').trim().replace(/^\\uFEFF/, '');
  const fence = String.fromCharCode(96).repeat(3);
  const cleaned = text.replace(new RegExp('^\\s*' + fence + '(?:json)?\\s*', 'i'), '')
    .replace(new RegExp('\\s*' + fence + '\\s*$'), '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('AI did not return a JSON blueprint. Try a simpler design request.');
  const design = JSON.parse(cleaned.slice(start, end + 1));
  if (!design || !Array.isArray(design.blocks) || design.blocks.length < 1 || design.blocks.length > 64) {
    throw new Error('AI blueprint must contain 1-64 blocks.');
  }
  const seen = new Set();
  const blocks = design.blocks.map(item => {
    const dx = Number(item && item.dx), dy = Number(item && item.dy), dz = Number(item && item.dz);
    const block = String(item && item.block || '').toLowerCase();
    if (!Number.isInteger(dx) || dx < 0 || dx > 5 || !Number.isInteger(dy) || dy < 0 || dy > 4 ||
        !Number.isInteger(dz) || dz < 0 || dz > 5 || !ALLOWED_BLOCKS.has(block)) {
      throw new Error('AI blueprint contains an invalid offset or a block outside the approved allowlist.');
    }
    const result = { x: origin.x + dx, y: origin.y + dy, z: origin.z + dz, block };
    const key = result.x + ',' + result.y + ',' + result.z;
    if (seen.has(key)) throw new Error('AI blueprint contains duplicate block coordinates.');
    seen.add(key);
    return result;
  });
  return { name: String(design.name || 'AI structure').trim().slice(0, 80) || 'AI structure', blocks };
}

module.exports = { parseAIBlueprint, ALLOWED_BLOCKS };
