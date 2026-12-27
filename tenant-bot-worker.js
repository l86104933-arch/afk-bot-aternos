'use strict';

const mineflayer = require('mineflayer');
const config = {
  host: process.env.TENANT_HOST, port: Number(process.env.TENANT_PORT),
  version: process.env.TENANT_VERSION, username: process.env.TENANT_USERNAME,
  orderId: process.env.TENANT_ORDER_ID
};
let bot = null, stopping = false, retryTimer = null, connectTimer = null;
let antiAfkTimer = null, snapshotTimer = null, attempts = 0;
const recentChat = [];
let settings = {
  antiAfk: process.env.TENANT_ANTI_AFK !== 'false',
  randomJump: process.env.TENANT_RANDOM_JUMP === 'true',
  lookAround: process.env.TENANT_LOOK_AROUND !== 'false',
  autoReconnect: process.env.TENANT_AUTO_RECONNECT !== 'false'
};
function send(message) {
  if (typeof process.send === 'function' && process.connected) {
    try { process.send(message); } catch (_) {}
  }
}
function report(status, detail, extra = {}) {
  const message = { type: 'status', status, detail: String(detail || '').slice(0, 300), at: new Date().toISOString(), ...extra };
  send(message);
  console.log('[tenant ' + config.orderId + '] ' + status + (detail ? ': ' + detail : ''));
}
function safeReason(reason) {
  try { return typeof reason === 'string' ? reason : JSON.stringify(reason); }
  catch (_) { return String(reason || 'Unknown reason'); }
}
function distance(a, b) {
  if (!a || !b) return null;
  return Math.round(Math.sqrt(a.distanceTo(b)) * 10) / 10;
}
function publishSnapshot() {
  if (!bot || !bot.entity || !bot.entity.position) return;
  const position = bot.entity.position;
  const nearbyEntities = Object.values(bot.entities || {}).filter(e => e && e.position && e !== bot.entity)
    .map(e => ({ name: String(e.username || e.name || e.displayName || e.type || 'entity').slice(0, 48), type: String(e.type || 'unknown').slice(0, 24), distance: distance(position, e.position) }))
    .filter(e => e.distance !== null && e.distance <= 32).sort((a,b) => a.distance-b.distance).slice(0, 30);
  const inventory = (bot.inventory && bot.inventory.items ? bot.inventory.items() : [])
    .slice(0, 45).map(item => ({ name: String(item.name || 'unknown').slice(0, 48), count: Number(item.count) || 0 }));
  const game = {
    connected: true, username: bot.username, version: bot.version,
    health: Number.isFinite(bot.health) ? bot.health : null,
    food: Number.isFinite(bot.food) ? bot.food : null,
    gameMode: bot.game && bot.game.gameMode || 'unknown',
    dimension: bot.game && bot.game.dimension || 'unknown',
    position: { x: Math.round(position.x*100)/100, y: Math.round(position.y*100)/100, z: Math.round(position.z*100)/100 },
    players: Object.keys(bot.players || {}).filter(name => name && name !== bot.username).slice(0, 100),
    nearbyEntities, inventory, heldItem: bot.heldItem ? bot.heldItem.name : null,
    chat: recentChat.slice(-30), timeOfDay: bot.time && Number.isFinite(bot.time.timeOfDay) ? bot.time.timeOfDay : null
  };
  send({ type: 'snapshot', game, at: new Date().toISOString() });
}
function clearAntiAfk() {
  if (antiAfkTimer) clearInterval(antiAfkTimer);
  antiAfkTimer = null;
}
function startAntiAfk() {
  clearAntiAfk();
  if (!settings.antiAfk || !bot) return;
  const current = bot;
  antiAfkTimer = setInterval(() => {
    if (bot !== current || !current.entity || stopping) return;
    try {
      if (settings.lookAround) current.look(Math.random()*Math.PI*2, (Math.random()-0.5)*0.2, true);
      if (settings.randomJump && Math.random() < 0.2) {
        current.setControlState('jump', true);
        setTimeout(() => { try { current.setControlState('jump', false); } catch (_) {} }, 140);
      }
    } catch (error) { report('warning', error.message); }
  }, 20000);
  antiAfkTimer.unref?.();
}
function applySettings(next) {
  if (!next || typeof next !== 'object') return;
  for (const key of ['antiAfk','randomJump','lookAround','autoReconnect']) {
    if (typeof next[key] === 'boolean') settings[key] = next[key];
  }
  startAntiAfk();
  send({ type: 'settings', settings: { ...settings }, at: new Date().toISOString() });
  if (!settings.autoReconnect && retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
  if (!bot && settings.autoReconnect && !stopping) scheduleReconnect('Automatic reconnect enabled');
}
function scheduleReconnect(reason) {
  if (stopping || retryTimer) return;
  clearAntiAfk();
  if (!settings.autoReconnect) {
    report('disconnected', reason + ' — automatic reconnect is disabled.');
    return;
  }
  const delay = Math.min(8000 * Math.pow(1.6, Math.min(attempts, 5)), 60000);
  attempts++;
  report('disconnected', reason + ' — reconnecting in ' + Math.round(delay/1000) + 's');
  retryTimer = setTimeout(() => { retryTimer = null; connect(); }, delay);
  retryTimer.unref?.();
}
function connect() {
  if (stopping) return;
  report('connecting', 'Connecting to ' + config.host + ':' + config.port);
  try {
    const current = mineflayer.createBot({
      host: config.host, port: config.port, username: config.username,
      version: config.version || false, auth: 'offline',
      hideErrors: false, checkTimeoutInterval: 120000
    });
    bot = current;
    let spawned = false;
    connectTimer = setTimeout(() => {
      if (bot === current && !spawned && !stopping) {
        report('warning', 'No spawn received within 30 seconds.');
        try { current.end(); } catch (_) { scheduleReconnect('connect timeout'); }
      }
    }, 30000);
    current.once('spawn', () => {
      if (bot !== current || stopping) { try { current.end(); } catch (_) {} return; }
      spawned = true;
      clearTimeout(connectTimer);
      attempts = 0;
      report('running', 'Connected as ' + current.username + ' on Minecraft ' + current.version, {
        connected: true, gameMode: current.game && current.game.gameMode, settings: { ...settings }
      });
      startAntiAfk();
      publishSnapshot();
      if (snapshotTimer) clearInterval(snapshotTimer);
      snapshotTimer = setInterval(publishSnapshot, 3000);
      snapshotTimer.unref?.();
    });
    current.on('messagestr', message => {
      const text = String(message || '').slice(0, 500);
      if (!text) return;
      recentChat.push({ message: text, time: new Date().toISOString() });
      if (recentChat.length > 50) recentChat.shift();
    });
    current.on('kicked', reason => { if (bot === current) report('warning', 'Kicked: ' + safeReason(reason)); });
    current.on('error', error => { if (bot === current) report('warning', 'Minecraft connection error: ' + error.message); });
    current.on('end', reason => {
      clearTimeout(connectTimer);
      if (bot !== current) return;
      bot = null;
      clearAntiAfk();
      if (snapshotTimer) clearInterval(snapshotTimer);
      snapshotTimer = null;
      if (!stopping) scheduleReconnect(safeReason(reason) || 'Connection ended');
    });
  } catch (error) {
    report('error', error.message);
    scheduleReconnect('Connection setup failed');
  }
}
function shutdown() {
  if (stopping) return;
  stopping = true;
  clearTimeout(retryTimer); clearTimeout(connectTimer);
  clearAntiAfk();
  if (snapshotTimer) clearInterval(snapshotTimer);
  snapshotTimer = null;
  report('stopped', 'Worker is stopping');
  const current = bot; bot = null;
  try { if (current) current.quit('Hosting service stopped'); } catch (_) { try { if (current) current.end(); } catch (_) {} }
  setTimeout(() => process.exit(0), 1200).unref?.();
}
process.on('message', message => {
  if (!message || typeof message !== 'object') return;
  if (message.type === 'stop') shutdown();
  if (message.type === 'configure') applySettings(message.settings);
});
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
process.on('disconnect', shutdown);
process.on('uncaughtException', error => { report('error', 'Worker crashed: ' + error.message); shutdown(); });
process.on('unhandledRejection', reason => report('warning', 'Unhandled rejection: ' + safeReason(reason)));
if (!config.host || !Number.isInteger(config.port) || !config.username || !config.orderId) {
  report('error', 'Missing worker connection settings.');
  process.exit(1);
} else {
  report('starting', 'Dedicated Minecraft worker launched', { settings: { ...settings } });
  connect();
}
