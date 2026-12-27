'use strict';

const path = require('node:path');
const { fork } = require('node:child_process');

function createTenantManager({ maxBots = 0 } = {}) {
  const children = new Map();
  const records = new Map();
  function snapshot(orderId) {
    const record = records.get(orderId);
    return record ? { ...record, game: record.game || null, settings: { ...(record.settings || {}) }, logs: (record.logs || []).slice(-60) } :
      { orderId, status: 'not_started', connected: false, game: null, settings: {}, logs: [] };
  }
  function append(orderId, message) {
    const record = records.get(orderId);
    if (!record) return;
    record.logs.push({ at: message.at || new Date().toISOString(), status: message.status || 'info', detail: String(message.detail || '').slice(0, 300) });
    if (record.logs.length > 100) record.logs.shift();
    record.updatedAt = new Date().toISOString();
  }
  function start(order) {
    if (!order || !order.id || !order.server) throw new Error('A valid approved hosting request is required.');
    const existing = children.get(order.id);
    if (existing && existing.exitCode === null && !existing.killed) return snapshot(order.id);
    if (maxBots > 0 && children.size >= maxBots) throw new Error('Configured worker capacity reached (' + maxBots + '). Increase MAX_CUSTOMER_BOTS or stop another customer bot.');
    const server = order.server;
    const child = fork(path.join(__dirname, '..', 'tenant-bot-worker.js'), [], {
      env: {
        PATH: process.env.PATH || '',
        NODE_ENV: process.env.NODE_ENV || 'production',
        TENANT_ORDER_ID: order.id,
        TENANT_HOST: server.host,
        TENANT_PORT: String(server.port),
        TENANT_VERSION: server.version,
        TENANT_USERNAME: server.botUsername,
        TENANT_ANTI_AFK: String(!order.botSettings || order.botSettings.antiAfk !== false),
        TENANT_RANDOM_JUMP: String(!!(order.botSettings && order.botSettings.randomJump)),
        TENANT_LOOK_AROUND: String(!order.botSettings || order.botSettings.lookAround !== false),
        TENANT_AUTO_RECONNECT: String(!order.botSettings || order.botSettings.autoReconnect !== false)
      },
      stdio: ['ignore', 'inherit', 'inherit', 'ipc']
    });
    const now = new Date().toISOString();
    records.set(order.id, {
      orderId: order.id, status: 'starting', connected: false, pid: child.pid || null,
      createdAt: now, updatedAt: now, detail: 'Worker process started', game: null,
      settings: { antiAfk: true, randomJump: false, lookAround: true, autoReconnect: true, ...(order.botSettings || {}) }, logs: []
    });
    children.set(order.id, child);
    append(order.id, { status: 'starting', detail: 'Worker process started' });
    child.on('message', message => {
      if (!message || !['status','snapshot','settings'].includes(message.type)) return;
      const record = records.get(order.id);
      if (!record) return;
      if (message.type === 'snapshot') { record.game = message.game || null; record.updatedAt = message.at || new Date().toISOString(); return; }
      if (message.type === 'settings') { record.settings = { ...(record.settings || {}), ...(message.settings || {}) }; record.updatedAt = message.at || new Date().toISOString(); append(order.id, { status: 'settings', detail: 'Customer settings updated' }); return; }
      record.status = message.status || record.status;
      if (typeof message.connected === 'boolean') record.connected = message.connected;
      else if (message.status === 'running') record.connected = true;
      else if (['disconnected','stopped','crashed','error'].includes(message.status)) record.connected = false;
      record.detail = String(message.detail || '').slice(0, 300);
      record.updatedAt = message.at || new Date().toISOString();
      append(order.id, message);
    });
    child.on('error', error => {
      const record = records.get(order.id);
      if (record) { record.status = 'error'; record.connected = false; record.detail = error.message; append(order.id, { status: 'error', detail: error.message }); }
    });
    child.on('exit', (code, signal) => {
      children.delete(order.id);
      const record = records.get(order.id);
      if (record) {
        const wasStopping = record.stopRequested === true;
        record.status = wasStopping || code === 0 ? 'stopped' : 'crashed';
        record.connected = false;
        record.pid = null;
        record.detail = wasStopping ? 'Stopped by admin.' : 'Worker exited (code ' + code + ', signal ' + signal + ').';
        record.updatedAt = new Date().toISOString();
        append(order.id, { status: record.status, detail: record.detail });
        delete record.stopRequested;
      }
    });
    return snapshot(order.id);
  }
  function stop(orderId) {
    const child = children.get(orderId);
    if (!child) {
      const current = records.get(orderId);
      if (current) { current.status = 'stopped'; current.connected = false; current.detail = 'Worker is not running.'; current.updatedAt = new Date().toISOString(); }
      return snapshot(orderId);
    }
    const record = records.get(orderId);
    if (record) record.stopRequested = true;
    try { if (child.connected) child.send({ type: 'stop' }); } catch (_) {}
    const killTimer = setTimeout(() => { if (children.get(orderId) === child) child.kill('SIGTERM'); }, 3000);
    killTimer.unref?.();
    return snapshot(orderId);
  }
  function configure(orderId, settings) {
    const child = children.get(orderId);
    const record = records.get(orderId);
    if (!record || !child || child.exitCode !== null || child.killed) throw new Error('Bot worker is not running yet.');
    record.settings = { ...(record.settings || {}), ...settings };
    try { child.send({ type: 'configure', settings: record.settings }); } catch (_) { throw new Error('Could not send settings to the bot worker.'); }
    record.updatedAt = new Date().toISOString();
    return snapshot(orderId);
  }
  function get(orderId) { return snapshot(orderId); }
  function list() { return Array.from(records.keys()).map(snapshot); }
  function count() { return children.size; }
  function stopAll() { for (const id of children.keys()) stop(id); }
  return { start, stop, configure, get, list, count, stopAll, maxBots };
}
module.exports = { createTenantManager };