'use strict';

const mineflayer = require('mineflayer');

const config = {
  host: process.env.TENANT_HOST,
  port: Number(process.env.TENANT_PORT),
  version: process.env.TENANT_VERSION,
  username: process.env.TENANT_USERNAME,
  orderId: process.env.TENANT_ORDER_ID
};
let bot = null;
let stopping = false;
let retryTimer = null;
let connectTimer = null;
let antiAfkTimer = null;
let attempts = 0;

function report(status, detail, extra = {}) {
  const message = { type: 'status', status, detail: String(detail || '').slice(0, 300), at: new Date().toISOString(), ...extra };
  if (typeof process.send === 'function' && process.connected) {
    try { process.send(message); } catch (_) {}
  }
  console.log('[tenant ' + config.orderId + '] ' + status + (detail ? ': ' + detail : ''));
}
function clearAntiAfk() {
  if (antiAfkTimer) clearInterval(antiAfkTimer);
  antiAfkTimer = null;
}
function scheduleReconnect(reason) {
  if (stopping || retryTimer) return;
  clearAntiAfk();
  const delay = Math.min(8000 * Math.pow(1.6, Math.min(attempts, 5)), 60000);
  attempts++;
  report('disconnected', reason + ' — reconnecting in ' + Math.round(delay / 1000) + 's');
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
        connected: true, gameMode: current.game && current.game.gameMode
      });
      clearAntiAfk();
      antiAfkTimer = setInterval(() => {
        if (bot !== current || !current.entity || stopping) return;
        try {
          current.look(Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.2, true);
          if (Math.random() < 0.2) {
            current.setControlState('jump', true);
            setTimeout(() => { try { current.setControlState('jump', false); } catch (_) {} }, 140);
          }
        } catch (error) { report('warning', error.message); }
      }, 20000);
      antiAfkTimer.unref?.();
    });
    current.on('kicked', reason => {
      if (bot === current) report('warning', 'Kicked: ' + safeReason(reason));
    });
    current.on('error', error => {
      if (bot === current) report('warning', 'Minecraft connection error: ' + error.message);
    });
    current.on('end', reason => {
      clearTimeout(connectTimer);
      if (bot !== current) return;
      bot = null;
      clearAntiAfk();
      if (!stopping) scheduleReconnect(safeReason(reason) || 'Connection ended');
    });
  } catch (error) {
    report('error', error.message);
    scheduleReconnect('Connection setup failed');
  }
}
function safeReason(reason) {
  try { return typeof reason === 'string' ? reason : JSON.stringify(reason); }
  catch (_) { return String(reason || 'Unknown reason'); }
}
function shutdown() {
  if (stopping) return;
  stopping = true;
  clearTimeout(retryTimer);
  clearTimeout(connectTimer);
  clearAntiAfk();
  report('stopped', 'Worker is stopping');
  const current = bot;
  bot = null;
  try { if (current) current.quit('Hosting service stopped'); } catch (_) {
    try { if (current) current.end(); } catch (_) {}
  }
  setTimeout(() => process.exit(0), 1200).unref?.();
}
process.on('message', message => { if (message && message.type === 'stop') shutdown(); });
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
process.on('disconnect', shutdown);
process.on('uncaughtException', error => { report('error', 'Worker crashed: ' + error.message); shutdown(); });
process.on('unhandledRejection', reason => report('warning', 'Unhandled rejection: ' + safeReason(reason)));

if (!config.host || !Number.isInteger(config.port) || !config.username || !config.orderId) {
  report('error', 'Missing worker connection settings.');
  process.exit(1);
} else {
  report('starting', 'Dedicated Minecraft worker launched');
  connect();
}