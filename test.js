'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseAIBlueprint } = require('./lib/ai-blueprint');
const { checkMiningTargetSafety } = require('./lib/mining-safety');

const origin = { x: 10, y: 64, z: -5 };

test('parses a valid blueprint and converts offsets to world coordinates', () => {
  const result = parseAIBlueprint('{"name":"Small hut","blocks":[{"dx":1,"dy":0,"dz":2,"block":"oak_planks"}]}', origin);
  assert.equal(result.name, 'Small hut');
  assert.deepEqual(result.blocks[0], { x: 11, y: 64, z: -3, block: 'oak_planks' });
});

test('accepts fenced JSON from a provider', () => {
  const result = parseAIBlueprint('Here is the plan:\n```json\n{"blocks":[{"dx":0,"dy":0,"dz":0,"block":"stone"}]}\n```', origin);
  assert.equal(result.blocks.length, 1);
});

test('rejects out-of-range offsets and unapproved blocks', () => {
  assert.throws(() => parseAIBlueprint('{"blocks":[{"dx":6,"dy":0,"dz":0,"block":"stone"}]}', origin), /invalid offset/);
  assert.throws(() => parseAIBlueprint('{"blocks":[{"dx":0,"dy":0,"dz":0,"block":"tnt"}]}', origin), /allowlist/);
});

test('rejects duplicate coordinates, malformed JSON and oversized blueprints', () => {
  assert.throws(() => parseAIBlueprint('{"blocks":[{"dx":0,"dy":0,"dz":0,"block":"stone"},{"dx":0,"dy":0,"dz":0,"block":"glass"}]}', origin), /duplicate/);
  assert.throws(() => parseAIBlueprint('not json', origin));
  const blocks = Array.from({ length: 65 }, (_, i) => ({ dx: i % 6, dy: Math.floor(i / 36), dz: Math.floor(i / 6) % 6, block: 'stone' }));
  assert.throws(() => parseAIBlueprint(JSON.stringify({ blocks }), origin), /1-64/);
});

test('rejects invalid origins', () => {
  assert.throws(() => parseAIBlueprint('{"blocks":[{"dx":0,"dy":0,"dz":0,"block":"stone"}]}', { x: 1.2, y: 64, z: 0 }), /origin/);
});

const { createBuildLock } = require('./lib/build-lock');

test('build lock prevents overlapping approvals and releases for the next build', () => {
  const lock = createBuildLock();
  const releaseFirst = lock.acquire('proposal-a');
  assert.equal(typeof releaseFirst, 'function');
  assert.equal(lock.isBusy(), true);
  assert.equal(lock.activeId(), 'proposal-a');
  assert.equal(lock.acquire('proposal-b'), null);
  releaseFirst();
  assert.equal(lock.isBusy(), false);
  const releaseSecond = lock.acquire('proposal-b');
  assert.equal(typeof releaseSecond, 'function');
  assert.equal(lock.activeId(), 'proposal-b');
  releaseSecond();
});

test('build lock release is idempotent and cannot clear a later owner', () => {
  const lock = createBuildLock();
  const releaseA = lock.acquire('a');
  releaseA();
  const releaseB = lock.acquire('b');
  releaseA();
  assert.equal(lock.activeId(), 'b');
  releaseB();
  assert.equal(lock.activeId(), null);
  assert.equal(lock.acquire(''), null);
});

const { createResourcePlan } = require('./lib/resource-plan');

test('resource planner aggregates inventory stacks and calculates shortages', () => {
  const plan = createResourcePlan(
    [{ name: 'oak_planks', needed: 20 }, { name: 'glass', needed: 4 }],
    [{ name: 'oak_planks', count: 12 }, { name: 'oak_planks', count: 3 }, { name: 'sand', count: 8 }]
  );
  assert.equal(plan.ready, false);
  assert.equal(plan.shortageTypes, 2);
  assert.equal(plan.totalMissingItems, 9);
  assert.equal(plan.materials[0].available, 15);
  assert.equal(plan.materials[0].shortage, 5);
  assert.equal(plan.gatheringPlan[0].targets[0].item, 'oak_log');
  assert.equal(plan.gatheringPlan[1].targets[0].item, 'sand');
});

test('resource planner marks fully stocked blueprint ready', () => {
  const plan = createResourcePlan([{ name: 'stone_bricks', needed: 8 }], [{ name: 'stone_bricks', count: 10 }]);
  assert.equal(plan.ready, true);
  assert.equal(plan.totalMissingItems, 0);
  assert.deepEqual(plan.gatheringPlan, []);
});

test('resource planner rejects malformed requirements', () => {
  assert.throws(() => createResourcePlan([{ name: 'stone', needed: -1 }], []), /non-negative/);
  assert.throws(() => createResourcePlan({}, []), /arrays/);
});

const { getSourceBlocks } = require('./lib/resource-plan');

test('resource scout maps supported materials to safe source block names', () => {
  assert.deepEqual(getSourceBlocks('oak_planks'), ['oak_log', 'oak_wood']);
  assert.deepEqual(getSourceBlocks('glass'), ['sand', 'red_sand']);
  assert.deepEqual(getSourceBlocks('BRICKS'), ['clay']);
});

test('resource scout rejects unsupported materials with no source list', () => {
  assert.deepEqual(getSourceBlocks('diamond_sword'), []);
  assert.deepEqual(getSourceBlocks(''), []);
});

const { createMiningMissionPlan } = require('./lib/mining-mission');

test('mining mission planner ranks nearby valid source targets and keeps execution disabled', () => {
  const mission = createMiningMissionPlan({
    material: 'oak_planks', sourceBlocks: ['oak_log', 'oak_wood'],
    origin: { x: 0, y: 64, z: 0 }, dimension: 'overworld', radius: 24, health: 20, food: 20,
    targets: [
      { block: 'oak_log', position: { x: 8, y: 64, z: 0 }, distance: 8 },
      { block: 'diamond_ore', position: { x: 1, y: 64, z: 0 }, distance: 1 },
      { block: 'oak_wood', position: { x: 3, y: 64, z: 0 }, distance: 3 }
    ]
  });
  assert.equal(mission.status, 'planned_only');
  assert.equal(mission.suggestedFirstTarget.distance, 3);
  assert.equal(mission.targetCount, 2);
  assert.equal(mission.execution.enabled, false);
  assert.equal(mission.safety.readyForManualReview, true);
});

test('mining mission planner warns about low health, hunger and empty scans', () => {
  const mission = createMiningMissionPlan({
    material: 'glass', sourceBlocks: ['sand'], origin: { x: 0, y: 64, z: 0 },
    radius: 16, health: 8, food: 5, targets: []
  });
  assert.equal(mission.safety.readyForManualReview, false);
  assert.equal(mission.safety.warnings.length, 3);
  assert.equal(mission.execution.enabled, false);
});

test('mining mission planner rejects invalid scan radii and positions', () => {
  const base = { material: 'stone', sourceBlocks: ['stone'], origin: { x: 0, y: 64, z: 0 }, health: 20, food: 20, targets: [] };
  assert.throws(() => createMiningMissionPlan({ ...base, radius: 25 }), /Radius/);
  assert.throws(() => createMiningMissionPlan({ ...base, radius: 24, origin: { x: Number.NaN, y: 64, z: 0 } }), /finite origin/);
});

test('mining planner prioritizes clear targets and marks hostile and hazard risks',()=>{const m=createMiningMissionPlan({material:'stone',sourceBlocks:['stone'],origin:{x:0,y:64,z:0},radius:24,health:20,food:20,threats:[{name:'zombie',position:{x:9,y:64,z:0},distance:9}],hazards:['2,64,0'],targets:[{block:'stone',position:{x:2,y:64,z:0},distance:2},{block:'stone',position:{x:12,y:64,z:0},distance:12},{block:'stone',position:{x:20,y:64,z:0},distance:20}]});assert.equal(m.suggestedFirstTarget.position.x,20);assert.equal(m.targets.find(t=>t.position.x===2).risk,'blocked_hazard');assert.equal(m.targets.find(t=>t.position.x===12).risk,'near_hostile');assert.equal(m.safety.readyForManualReview,false);assert.equal(m.execution.enabled,false);});
test('mining planner blocks review when every target is unsafe',()=>{const m=createMiningMissionPlan({material:'stone',sourceBlocks:['stone'],origin:{x:0,y:64,z:0},radius:24,health:20,food:20,threats:[{name:'zombie',position:{x:3,y:64,z:0},distance:3}],targets:[{block:'stone',position:{x:2,y:64,z:0},distance:2}]});assert.equal(m.safety.readyForManualReview,false);assert.equal(m.safety.blockedTargets,1);});

test('mining live safety check approves only a nearby valid target with safe vitals',()=>{
 const r=checkMiningTargetSafety({target:{x:2,y:64,z:0},blockName:'stone',sourceBlocks:['stone'],origin:{x:0,y:64,z:0},health:20,food:20,threats:[],hazards:[],dimension:'overworld'});
 assert.equal(r.safe,true); // A clear check is informational only, never mining authorization.
 assert.equal(r.reasons.length,0);
 assert.equal(r.executionEnabled,false);
});
test('mining live safety check blocks wrong block, low vitals, hostile and hazards',()=>{
 const r=checkMiningTargetSafety({target:{x:2,y:64,z:0},blockName:'diamond_ore',sourceBlocks:['stone'],origin:{x:0,y:64,z:0},health:8,food:5,threats:[{name:'zombie',position:{x:3,y:64,z:0}}],hazards:['lava'],dimension:'nether',expectedDimension:'overworld'});
 assert.ok(r.reasons.length>=5);
 assert.equal(r.executionEnabled,false);
});

test('mining live safety check rejects unloaded or missing target blocks',()=>{
 const r=checkMiningTargetSafety({target:{x:2,y:64,z:0},blockName:null,sourceBlocks:['stone'],origin:{x:0,y:64,z:0},health:20,food:20,threats:[],hazards:[],dimension:'overworld'});
 assert.equal(r.safe,false);
 assert.match(r.reasons.join(' '),/target block no longer matches/i);
 assert.equal(r.executionEnabled,false);
});

const { createHealthReport } = require('./lib/health');

test('health report marks a connected bot ready and calculates runtime metrics', () => {
  const report = createHealthReport({
    now: 12000, startedAt: 2000, connected: true, shuttingDown: false,
    bot: { entity: {}, health: 18, food: 16, dimension: 'overworld' },
    memoryUsage: { rss: 1000, heapUsed: 40, heapTotal: 80 }, errors: []
  });
  assert.equal(report.status, 'ready');
  assert.equal(report.ready, true);
  assert.equal(report.uptimeSeconds, 10);
  assert.equal(report.memory.heapUsedPercent, 50);
  assert.deepEqual(report.bot, { health: 18, food: 16, dimension: 'overworld' });
});

test('health report marks disconnected, missing-entity and shutdown states not ready', () => {
  const disconnected = createHealthReport({ connected: false, bot: null });
  assert.equal(disconnected.ready, false);
  assert.equal(disconnected.status, 'degraded');
  const missingEntity = createHealthReport({ connected: true, bot: { health: 20 } });
  assert.equal(missingEntity.entityReady, false);
  assert.equal(missingEntity.bot, null);
  const shuttingDown = createHealthReport({ connected: true, bot: { entity: {} }, shuttingDown: true });
  assert.equal(shuttingDown.status, 'shutting_down');
  assert.equal(shuttingDown.ready, false);
});

test('health report safely handles missing memory and records latest error timestamp', () => {
  const report = createHealthReport({ errors: [{ time: '2026-12-25T00:00:00.000Z' }] });
  assert.equal(report.memory.heapUsedPercent, 0);
  assert.equal(report.lastErrorAt, '2026-12-25T00:00:00.000Z');
  assert.equal(report.errorCount, 1);
});

const { createRateLimiter } = require('./lib/rate-limit');

test('admin rate limiter allows the configured request budget and blocks excess calls', () => {
  let now = 1000;
  const limit = createRateLimiter({ windowMs: 60000, maxRequests: 2, maxEntries: 10, now: () => now });
  assert.equal(limit('admin').allowed, true);
  assert.equal(limit('admin').remaining, 0);
  const blocked = limit('admin');
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSeconds, 60);
});

test('admin rate limiter resets after its window and handles clock rollback', () => {
  let now = 1000;
  const limit = createRateLimiter({ windowMs: 1000, maxRequests: 1, now: () => now });
  assert.equal(limit('client').allowed, true);
  assert.equal(limit('client').allowed, false);
  now = 2000;
  assert.equal(limit('client').allowed, true);
  now = 500;
  assert.equal(limit('client').allowed, true);
});

test('admin rate limiter bounds its client map under many unique keys', () => {
  let now = 5000;
  const limit = createRateLimiter({ windowMs: 60000, maxRequests: 5, maxEntries: 3, now: () => now });
  limit('a'); limit('b'); limit('c'); limit('d'); limit('e');
  assert.equal(limit('e').allowed, true);
  assert.equal(limit('a').allowed, true);
});

test('admin rate limiter normalizes empty and oversized client identifiers', () => {
  let now = 1;
  const limit = createRateLimiter({ maxRequests: 1, now: () => now });
  assert.equal(limit('').allowed, true);
  assert.equal(limit('unknown').allowed, false);
});

 
const { normalizePublicChatMessage } = require('./lib/chat-safety');

test('public chat messages are normalized and length-limited', () => {
  assert.equal(normalizePublicChatMessage('  Hello\nMinecraft  '), 'Hello Minecraft');
  assert.equal(normalizePublicChatMessage('x'.repeat(250)).length, 180);
});

test('public chat messages cannot execute slash commands', () => {
  assert.throws(() => normalizePublicChatMessage('/op player'), /cannot start with/);
  assert.throws(() => normalizePublicChatMessage('   /weather clear'), /cannot start with/);
  assert.throws(() => normalizePublicChatMessage('   '), /empty/);
});


const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { createPlatformStore, isPrivateIP, validatePublicHost } = require('./lib/platform-store');

test('platform store registers customers with salted password hashes and session tokens', async t => {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ag-platform-'));
  t.after(() => fs.promises.rm(dir, { recursive: true, force: true }));
  const store = createPlatformStore({ filePath: path.join(dir, 'platform.json') });
  await store.init();
  const user = await store.register({ email: 'Player@Example.com', password: 'correct-horse-123', displayName: 'Player' });
  assert.equal(user.email, 'player@example.com');
  assert.equal(user.displayName, 'Player');
  assert.equal(Object.hasOwn(user, 'passwordHash'), false);
  await assert.rejects(store.register({ email: 'player@example.com', password: 'another-password-123' }), /already exists/);
  assert.equal((await store.authenticate({ email: 'PLAYER@example.com', password: 'correct-horse-123' })).id, user.id);
  await assert.rejects(store.authenticate({ email: user.email, password: 'wrong-password-123' }), /incorrect/);
  const session = await store.createSession(user.id);
  assert.equal((await store.getUserForSession(session.token)).id, user.id);
  await store.deleteSession(session.token);
  assert.equal(await store.getUserForSession(session.token), null);
});

test('platform order requires exact quoted payment and keeps customer payment data private', async t => {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ag-platform-orders-'));
  t.after(() => fs.promises.rm(dir, { recursive: true, force: true }));
  const store = createPlatformStore({ filePath: path.join(dir, 'platform.json') });
  await store.init();
  const user = await store.register({ email: 'buyer@example.com', password: 'valid-password-123' });
  const server = { serverName: 'Buyer SMP', host: 'play.example.com', port: 25565, version: '1.21.11', botUsername: 'BuyerBot' };
  const order = await store.createOrder(user.id, server);
  assert.equal(order.status, 'awaiting_quote');
  const secondOrder = await store.createOrder(user.id, { ...server, serverName: 'Buyer SMP 2', botUsername: 'BuyerBot2' });
  assert.equal(secondOrder.status, 'awaiting_quote');
  await store.updateOrder(order.id, { status: 'payment_required', amountDue: 149 });
  await assert.rejects(store.submitPayment(user.id, order.id, { amount: 150, utr: 'ABC123456789' }), /exactly/);
  const submitted = await store.submitPayment(user.id, order.id, { amount: 149, utr: 'ABC123456789' });
  assert.equal(submitted.status, 'payment_submitted');
  const customerView = (await store.getCustomerOrders(user.id)).find(o => o.id === order.id);
  assert.equal(customerView.payment.utr, undefined);
  assert.equal(customerView.server.host, server.host);
  const adminView = (await store.adminOrders()).find(o => o.id === order.id);
  assert.equal(adminView.payment.utr, 'ABC123456789');
  assert.equal(adminView.customer.email, user.email);
});

test('platform store persists accounts and hosting requests across restarts', async t => {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ag-platform-restart-'));
  t.after(() => fs.promises.rm(dir, { recursive: true, force: true }));
  const filePath = path.join(dir, 'platform.json');
  const first = createPlatformStore({ filePath });
  await first.init();
  const user = await first.register({ email: 'persist@example.com', password: 'persistent-password-123' });
  const order = await first.createOrder(user.id, { serverName: 'Persist SMP', host: 'mc.example.com', port: 25565, version: '1.21.11', botUsername: 'PersistBot' });
  const second = createPlatformStore({ filePath });
  await second.init();
  assert.equal((await second.authenticate({ email: user.email, password: 'persistent-password-123' })).id, user.id);
  assert.equal((await second.getOrder(order.id)).server.serverName, 'Persist SMP');
});

test('customer server validation blocks localhost, private IPs and malformed usernames', async () => {
  assert.equal(isPrivateIP('10.10.0.5'), true);
  assert.equal(isPrivateIP('127.0.0.1'), true);
  assert.equal(isPrivateIP('192.168.1.2'), true);
  assert.equal(isPrivateIP('8.8.8.8'), false);
  await assert.rejects(validatePublicHost('127.0.0.1'), /Private or reserved/);
  await assert.rejects(validatePublicHost('localhost'), /valid public Minecraft/);
});


test('platform HTTP flow keeps customers isolated and only admin approval starts workers', async t => {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ag-platform-http-'));
  t.after(() => fs.promises.rm(dir, { recursive: true, force: true }));
  const express = require('express');
  const { createPlatformRoutes } = require('./lib/platform-routes');
  const store = createPlatformStore({ filePath: path.join(dir, 'platform.json') });
  const workers = new Map();
  const tenantManager = {
    maxBots: 2,
    count: () => workers.size,
    list: () => Array.from(workers.values()),
    get: id => workers.get(id) || { orderId: id, status: 'not_started', connected: false, logs: [] },
    start: order => {
      const worker = { orderId: order.id, status: 'running', connected: true, detail: 'Connected in test', logs: [] };
      workers.set(order.id, worker);
      return worker;
    },
    stop: id => { workers.delete(id); return { orderId: id, status: 'stopped', connected: false, logs: [] }; },
    stopAll: () => workers.clear()
  };
  const app = express();
  app.use(express.json({ limit: '16kb' }));
  const adminGuard = (req, res, next) => {
    if (req.get('authorization') !== 'Bearer test-admin-token') return res.status(401).json({ error: 'Unauthorized' });
    next();
  };
  createPlatformRoutes({ app, express, store, tenantManager, requireAdmin: adminGuard, upiId: 'test@upi', sessionTtlMs: 3600000, termDays: 30 });
  const server = await new Promise(resolve => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const register = await fetch(base + '/api/platform/auth/register', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'http-buyer@example.com', password: 'http-test-password-123', displayName: 'HTTP Buyer' })
  });
  assert.equal(register.status, 201);
  const cookie = String(register.headers.get('set-cookie') || '').split(';')[0];
  assert.match(cookie, /^ag_customer_session=/);
  const setPrice = await fetch(base + '/api/platform/admin/settings/pricing', {
    method: 'PATCH', headers: { 'content-type': 'application/json', authorization: 'Bearer test-admin-token' },
    body: JSON.stringify({ monthlyPrice: 149 })
  });
  assert.equal(setPrice.status, 200);
  const publicConfig = await fetch(base + '/api/platform/config');
  assert.equal((await publicConfig.json()).monthlyPrice, 149);
  const created = await fetch(base + '/api/platform/orders', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ serverName: 'HTTP SMP', host: '8.8.8.8', port: 25565, version: '1.21.11', botUsername: 'HTTPBot' })
  });
  assert.equal(created.status, 201);
  const firstOrder = (await created.json()).order;
  const orderId = firstOrder.id;
  assert.equal(firstOrder.status, 'payment_required');
  assert.equal(firstOrder.amountDue, 149);
  const secondCreated = await fetch(base + '/api/platform/orders', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ serverName: 'HTTP SMP 2', host: '8.8.4.4', port: 25566, version: '1.21.11', botUsername: 'HTTPBot2' })
  });
  assert.equal(secondCreated.status, 201);
  assert.equal((await secondCreated.json()).order.amountDue, 149);
  assert.equal(workers.size, 0);
  const payment = await fetch(base + '/api/platform/orders/' + orderId + '/payment', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ amount: 149, utr: 'TEST12345678' })
  });
  assert.equal(payment.status, 200);
  assert.equal(workers.size, 0);
  const premature = await fetch(base + '/api/platform/admin/orders/' + orderId + '/approve', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer wrong-token' }, body: '{}'
  });
  assert.equal(premature.status, 401);
  const customerView = await fetch(base + '/api/platform/orders', { headers: { cookie } });
  const customerOrder = (await customerView.json()).orders[0];
  assert.equal(customerOrder.payment.utr, undefined);
  const approval = await fetch(base + '/api/platform/admin/orders/' + orderId + '/approve', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer test-admin-token' }, body: '{}'
  });
  assert.equal(approval.status, 200);
  assert.equal((await approval.json()).order.status, 'active');
  assert.equal(workers.size, 1);
});


test('global price applies to new orders and customer accounts are not blocked by an arbitrary server cap', async t => {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ag-platform-pricing-'));
  t.after(() => fs.promises.rm(dir, { recursive: true, force: true }));
  const store = createPlatformStore({ filePath: path.join(dir, 'platform.json') });
  await store.init();
  const user = await store.register({ email: 'multi@example.com', password: 'multi-server-password-123' });
  assert.equal((await store.getSettings()).monthlyPrice, null);
  await store.updateSettings({ monthlyPrice: 249 });
  assert.equal((await store.getSettings()).monthlyPrice, 249);
  const server = { serverName: 'Server', host: '8.8.8.8', port: 25565, version: '1.21.11', botUsername: 'MultiBot' };
  const orders = [];
  for (let i = 0; i < 5; i++) {
    const order = await store.createOrder(user.id, { ...server, serverName: 'Server ' + (i + 1), port: 25565 + i, botUsername: 'MultiBot' + i });
    assert.equal(order.status, 'payment_required');
    assert.equal(order.amountDue, 249);
    orders.push(order);
  }
  const sixth = await store.createOrder(user.id, { ...server, serverName: 'Server 6', botUsername: 'MultiBot6' });
  const seventh = await store.createOrder(user.id, { ...server, serverName: 'Server 7', botUsername: 'MultiBot7' });
  assert.equal(sixth.status, 'payment_required');
  assert.equal(seventh.status, 'payment_required');
  assert.equal(sixth.amountDue, 249);
  assert.equal(seventh.amountDue, 249);
  await store.updateOrder(orders[0].id, { status: 'rejected' });
  const eighth = await store.createOrder(user.id, { ...server, serverName: 'Server 8', botUsername: 'MultiBot8' });
  assert.equal(eighth.amountDue, 249);
});

test('global monthly price persists across platform restarts', async t => {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ag-platform-price-persist-'));
  t.after(() => fs.promises.rm(dir, { recursive: true, force: true }));
  const filePath = path.join(dir, 'platform.json');
  const first = createPlatformStore({ filePath });
  await first.init();
  await first.updateSettings({ monthlyPrice: 399 });
  const second = createPlatformStore({ filePath });
  await second.init();
  assert.equal((await second.getSettings()).monthlyPrice, 399);
});
