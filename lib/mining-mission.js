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
  const threats = (Array.isArray(input.threats) ? input.threats : []).filter(t => t && t.position && [t.position.x,t.position.y,t.position.z].every(Number.isFinite));
  const hazards = new Set(Array.isArray(input.hazards) ? input.hazards.filter(x => typeof x === 'string') : []);
  const targets = (Array.isArray(input.targets) ? input.targets : []).filter(t =>
    t && sourceBlocks.includes(t.block) && t.position &&
    [t.position.x, t.position.y, t.position.z].every(Number.isInteger) &&
    Number.isFinite(t.distance) && t.distance >= 0 && t.distance <= radius
  ).map(t => ({
    block: t.block,
    position: { x: t.position.x, y: t.position.y, z: t.position.z },
    distance: Number(t.distance.toFixed(1)),
    nearestThreat: threats.reduce((best, threat) => { const dx=t.position.x-threat.position.x,dy=t.position.y-threat.position.y,dz=t.position.z-threat.position.z; const distance=Math.sqrt(dx*dx+dy*dy+dz*dz); return !best||distance<best.distance?{name:String(threat.name||'hostile').slice(0,40),distance:Number(distance.toFixed(1))}:best; }, null),
    hazard: hazards.has(t.position.x+','+t.position.y+','+t.position.z)
  })).map(t => ({...t,risk:t.hazard?'blocked_hazard':t.nearestThreat&&t.nearestThreat.distance<=8?'near_hostile':'clear',safeToApproach:!t.hazard&&!(t.nearestThreat&&t.nearestThreat.distance<=8)})).sort((a,b)=>Number(b.safeToApproach)-Number(a.safeToApproach)||a.distance-b.distance).slice(0,20);
  const warnings = [];
  if (health <= 12) warnings.push('Health is low: recover before attempting any gathering.');
  if (food <= 8) warnings.push('Hunger is low: obtain food before attempting any gathering.');
  if (!targets.length) warnings.push('No matching source blocks were found in currently loaded chunks within the scan radius.');
  if (targets.length && !targets.some(t => t.safeToApproach)) warnings.push('Every scanned target is near a hostile mob or adjacent to a detected hazard; do not approach.');
  if (threats.some(t => Number.isFinite(t.distance) && t.distance <= 12)) warnings.push('Hostile mobs are close to the bot; retreat or clear the area before gathering.');
  return {
    id: 'mission-' + Date.now().toString(36),
    status: 'planned_only',
    material,
    sourceBlocks,
    dimension: String(input.dimension || 'unknown').slice(0, 80),
    origin: { x: Math.round(origin.x * 10) / 10, y: Math.round(origin.y * 10) / 10, z: Math.round(origin.z * 10) / 10 },
    radius,
    targetCount: targets.length,
    suggestedFirstTarget: targets.find(t => t.safeToApproach) || targets[0] || null,
    targets,
    safety: { health, food, nearbyHostiles: threats.length, blockedTargets: targets.filter(t => !t.safeToApproach).length, warnings, readyForManualReview: warnings.length === 0 && targets.some(t => t.safeToApproach) },
    steps: [
      'Choose a clear target; avoid any target marked near_hostile or blocked_hazard.',
      'Check tool suitability, durability, inventory space and escape route.',
      'Gather manually, then create a fresh mission plan to refresh nearby targets.'
    ],
    execution: { enabled: false, actions: [] },
    note: 'Read-only plan with nearby-hostile and supplied hazard screening. It does not navigate, move, dig, mine, collect items, equip tools or craft.'
  };
}

module.exports = { createMiningMissionPlan };
