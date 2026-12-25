'use strict';

function createMiningMissionPlan(input) {
  if (!input || typeof input !== 'object') throw new Error('Mission input is required.');
  const material = String(input.material || '').trim().toLowerCase();
  const sourceBlocks = Array.isArray(input.sourceBlocks) ? input.sourceBlocks.filter(x => typeof x === 'string') : [];
  const origin = input.origin;
  const radius = Number(input.radius);
  const health = Number(input.health);
  const food = Number(input.food);
  if (!material || !sourceBlocks.length) throw new Error('A supported material and source blocks are required.');
  if (!origin || ![origin.x, origin.y, origin.z].every(Number.isFinite)) throw new Error('A finite origin position is required.');
  if (!Number.isInteger(radius) || radius < 8 || radius > 24) throw new Error('Radius must be an integer from 8 to 24.');
  if (!Number.isFinite(health) || !Number.isFinite(food)) throw new Error('Health and food must be finite numbers.');
  const targets = (Array.isArray(input.targets) ? input.targets : []).filter(t =>
    t && sourceBlocks.includes(t.block) && t.position &&
    [t.position.x, t.position.y, t.position.z].every(Number.isInteger) &&
    Number.isFinite(t.distance) && t.distance >= 0 && t.distance <= radius
  ).map(t => ({
    block: t.block,
    position: { x: t.position.x, y: t.position.y, z: t.position.z },
    distance: Number(t.distance.toFixed(1))
  })).sort((a, b) => a.distance - b.distance).slice(0, 20);
  const warnings = [];
  if (health <= 12) warnings.push('Health is low: recover before attempting any gathering.');
  if (food <= 8) warnings.push('Hunger is low: obtain food before attempting any gathering.');
  if (!targets.length) warnings.push('No matching source blocks were found in currently loaded chunks within the scan radius.');
  return {
    id: 'mission-' + Date.now().toString(36),
    status: 'planned_only',
    material,
    sourceBlocks,
    dimension: String(input.dimension || 'unknown').slice(0, 80),
    origin: { x: Math.round(origin.x * 10) / 10, y: Math.round(origin.y * 10) / 10, z: Math.round(origin.z * 10) / 10 },
    radius,
    targetCount: targets.length,
    suggestedFirstTarget: targets[0] || null,
    targets,
    safety: { health, food, warnings, readyForManualReview: warnings.length === 0 && targets.length > 0 },
    steps: [
      'Review the nearest target and confirm the area is safe.',
      'Check tool suitability, durability, inventory space and escape route.',
      'Gather manually, then create a fresh mission plan to refresh nearby targets.'
    ],
    execution: { enabled: false, actions: [] },
    note: 'Read-only plan from currently loaded blocks. It does not navigate, move, dig, mine, collect items, equip tools or craft.'
  };
}

module.exports = { createMiningMissionPlan };
