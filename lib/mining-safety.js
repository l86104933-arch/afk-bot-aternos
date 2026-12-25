'use strict';
function checkMiningTargetSafety(input){
 if(!input||typeof input!=='object')throw new Error('Safety check input is required.');
 const t=input.target,o=input.origin,blocks=Array.isArray(input.sourceBlocks)?input.sourceBlocks:[];
 if(!t||!o||![t.x,t.y,t.z,o.x,o.y,o.z].every(Number.isFinite))throw new Error('Finite target and origin coordinates are required.');
 const distance=Math.hypot(t.x-o.x,t.y-o.y,t.z-o.z);
 const reasons=[];
 if(!Number.isInteger(t.x)||!Number.isInteger(t.y)||!Number.isInteger(t.z))reasons.push('Target coordinates must be whole blocks.');
 if(distance>24)reasons.push('Target is beyond the 24-block safety-check radius.');
 if(!blocks.includes(input.blockName))reasons.push('The target block no longer matches the selected resource.');
 if(!Number.isFinite(input.health)||input.health<=12)reasons.push('Health must be above 12 HP.');
 if(!Number.isFinite(input.food)||input.food<=8)reasons.push('Food level must be above 8.');
 if(Array.isArray(input.threats)&&input.threats.some(e=>e&&e.position&&Math.hypot(t.x-e.position.x,t.y-e.position.y,t.z-e.position.z)<=8))reasons.push('A hostile mob is within 8 blocks of the target.');
 if(Array.isArray(input.threats)&&input.threats.some(e=>e&&e.position&&Math.hypot(o.x-e.position.x,o.y-e.position.y,o.z-e.position.z)<=12))reasons.push('A hostile mob is within 12 blocks of the bot.');
 if(Array.isArray(input.hazards)&&input.hazards.length)reasons.push('Adjacent environmental hazard detected: '+input.hazards.slice(0,4).join(', ')+'.');
 if(input.expectedDimension&&input.expectedDimension!==input.dimension)reasons.push('The world dimension changed since the plan was created.');
 return {safe:reasons.length===0,reasons,distance:Number(distance.toFixed(1)),target:{x:t.x,y:t.y,z:t.z},dimension:String(input.dimension||'unknown'),executionEnabled:false,checkedAt:new Date().toISOString()};
}
module.exports={checkMiningTargetSafety};
