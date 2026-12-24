'use strict';
const mineflayer = require('mineflayer');
const express = require('express');
const crypto = require('crypto');

const env = process.env;
const required = ['MC_HOST', 'MC_PORT', 'BOT_USERNAME'];
const missing = required.filter((key) => !env[key]);
if (missing.length) {
  console.error('[Config] Missing variables: ' + missing.join(', '));
  process.exit(1);
}
const PORT = Number(env.PORT || 3000);
const MC_PORT = Number(env.MC_PORT);
if (!Number.isInteger(MC_PORT) || MC_PORT < 1 || MC_PORT > 65535) {
  console.error('[Config] MC_PORT must be a valid TCP port.');
  process.exit(1);
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '8kb' }));
const startedAt = Date.now();
const recentErrors = [];
let bot = null;
let connected = false;
let reconnectTimer = null;
let reconnectDelay = 5000;
let shuttingDown = false;
const aiCooldowns = new Map();

function log(level, message) {
  const line = '[' + new Date().toISOString() + '] [' + level + '] ' + message;
  console.log(line);
  if (level === 'ERROR' || level === 'WARN') {
    recentErrors.push({ time: new Date().toISOString(), level, message: String(message).slice(0, 500) });
    if (recentErrors.length > 100) recentErrors.shift();
  }
}
function safeChat(message) {
  if (!bot || !connected) return false;
  const clean = String(message).replace(/[\r\n§]/g, ' ').trim().slice(0, 240);
  if (!clean) return false;
  try { bot.chat(clean); return true; }
  catch (error) { log('ERROR', 'Chat send failed: ' + error.message); return false; }
}
function scheduleReconnect(reason) {
  if (shuttingDown || reconnectTimer) return;
  connected = false;
  const delay = reconnectDelay;
  reconnectDelay = Math.min(Math.round(reconnectDelay * 1.7), 60000);
  log('WARN', 'Reconnect in ' + Math.round(delay / 1000) + 's: ' + reason);
  reconnectTimer = setTimeout(() => { reconnectTimer = null; createBot(); }, delay);
}
function createBot() {
  if (shuttingDown) return;
  if (bot) {
    try { bot.removeAllListeners(); bot.end(); } catch (_) {}
    bot = null;
  }
  log('INFO', 'Connecting to ' + env.MC_HOST + ':' + MC_PORT + ' as ' + env.BOT_USERNAME);
  try {
    bot = mineflayer.createBot({
      host: env.MC_HOST, port: MC_PORT, username: env.BOT_USERNAME,
      auth: env.MC_AUTH || 'offline',
      ...(env.MC_VERSION ? { version: env.MC_VERSION } : {}),
      ...(env.MC_AUTH_PASSWORD ? { password: env.MC_AUTH_PASSWORD } : {}),
      hideErrors: false, checkTimeoutInterval: 120000
    });
    let authSent = false;
    bot.once('spawn', () => {
      connected = true;
      reconnectDelay = 5000;
      log('INFO', 'Spawned successfully as ' + bot.username);
      if (env.ANTI_AFK !== 'false') {
        const timer = setInterval(() => {
          if (!connected || !bot || !bot.entity) return;
          try {
            bot.look(Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.25, true);
            if (Math.random() > 0.5) {
              bot.setControlState('jump', true);
              setTimeout(() => { if (bot && connected) bot.setControlState('jump', false); }, 180);
            }
          } catch (error) { log('WARN', 'Anti-AFK failed: ' + error.message); }
        }, 25000);
        bot.once('end', () => clearInterval(timer));
      }
    });
    bot.on('messagestr', (message) => {
      if (authSent || !env.MC_AUTH_PASSWORD) return;
      const text = String(message).toLowerCase();
      if (text.includes('/login') || text.includes('please login') || text.includes('please log in')) {
        authSent = true; safeChat('/login ' + env.MC_AUTH_PASSWORD); log('INFO', 'Sent configured login.');
      } else if (text.includes('/register') || text.includes('please register')) {
        authSent = true;
        safeChat('/register ' + env.MC_AUTH_PASSWORD + ' ' + env.MC_AUTH_PASSWORD);
        log('INFO', 'Sent configured registration.');
      }
    });
    bot.on('chat', (username, message) => {
      if (username && username !== bot.username) handlePlayerChat(username, String(message));
    });
    bot.on('kicked', (reason) => log('WARN', 'Kicked: ' + (typeof reason === 'string' ? reason : JSON.stringify(reason))));
    bot.on('error', (error) => log('ERROR', 'Minecraft error: ' + error.message));
    bot.on('end', (reason) => {
      connected = false;
      log('WARN', 'Disconnected: ' + (reason || 'connection ended'));
      scheduleReconnect('connection ended');
    });
  } catch (error) {
    log('ERROR', 'Bot creation failed: ' + error.message);
    scheduleReconnect('creation failed');
  }
}
function limited(username) {
  const now = Date.now();
  const last = aiCooldowns.get(username) || 0;
  if (now - last < 15000) return true;
  aiCooldowns.set(username, now);
  if (aiCooldowns.size > 500) {
    for (const [name, time] of aiCooldowns) if (now - time > 60000) aiCooldowns.delete(name);
  }
  return false;
}
async function askAI(username, prompt) {
  if (!env.OPENAI_API_KEY) { safeChat(username + ': AI abhi configure nahi hai.'); return; }
  if (limited(username)) { safeChat(username + ': 15 seconds baad try karo.'); return; }
  const question = prompt.trim().slice(0, 500);
  if (!question) { safeChat(username + ': !ai ke baad apna question likho.'); return; }
  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + env.OPENAI_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: env.OPENAI_MODEL || 'gpt-4o-mini',
        messages: [
          { role: 'system', content: 'You are a friendly Minecraft survival server helper. Reply in simple Hinglish when the player writes Hinglish. Keep replies under 180 characters. Never claim to execute commands.' },
          { role: 'user', content: username + ' says: ' + question }
        ],
        max_tokens: 100, temperature: 0.6
      }),
      signal: AbortSignal.timeout(20000)
    });
    const data = await response.json();
    if (!response.ok) throw new Error((data.error && data.error.message) || ('OpenAI HTTP ' + response.status));
    const answer = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    safeChat(answer ? String(answer).trim().slice(0, 230) : username + ': reply nahi ban paya.');
  } catch (error) {
    log('ERROR', 'AI request failed: ' + error.message);
    safeChat(username + ': AI reply failed, baad mein try karo.');
  }
}
function handlePlayerChat(username, message) {
  if (message.toLowerCase().startsWith('!ai ')) { void askAI(username, message.slice(4)); return; }
  if (message.trim() === '!bot help') safeChat('Commands: !ai <question> | !bot help | !bot status');
  if (message.trim() === '!bot status') safeChat('Bot is ' + (connected ? 'online' : 'offline') + '.');
}
// Minecraft username checks are unsafe on offline-mode servers. Admin actions use a secret HTTP token.
function requireAdmin(req, res, next) {
  const expected = env.ADMIN_API_TOKEN || '';
  const supplied = (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const a = Buffer.from(supplied); const b = Buffer.from(expected);
  if (!expected || a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(401).json({ error: 'Unauthorized' });
  next();
}
app.get('/', (_req, res) => res.type('html').send(
  '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>AYUSH SMP Bot</title><style>body{font:16px system-ui;background:#0f172a;color:#e2e8f0;max-width:680px;margin:12vh auto;padding:24px}main{background:#1e293b;padding:28px;border-radius:16px}code{color:#5eead4}</style></head><body><main><h1>AYUSH SMP AI Bot</h1><p>Status: <strong>' + (connected ? 'Online' : 'Reconnecting') + '</strong></p><p>Uptime: ' + Math.floor((Date.now() - startedAt) / 1000) + ' seconds</p><p>Health endpoint: <code>/health</code></p></main></body></html>'
));
app.get('/health', (_req, res) => res.json({
  status: connected ? 'connected' : 'disconnected',
  uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
  botUsername: env.BOT_USERNAME, errorsInMemory: recentErrors.length
}));
app.get('/api/errors', requireAdmin, (_req, res) => res.json({ errors: recentErrors }));
app.post('/api/admin/command', requireAdmin, (req, res) => {
  if (!connected || !bot) return res.status(503).json({ error: 'Minecraft bot is not connected.' });
  const command = String((req.body && req.body.command) || '').trim();
  const allowed = { 'time day': '/time set day', 'weather clear': '/weather clear', 'list': '/list' };
  let outgoing = allowed[command.toLowerCase()];
  if (!outgoing && command.toLowerCase().startsWith('say ')) {
    const text = command.slice(4).replace(/[\r\n§]/g, ' ').trim().slice(0, 180);
    if (text) outgoing = '/say ' + text;
  }
  if (!outgoing) return res.status(400).json({ error: 'Allowed: time day, weather clear, list, say <message>.' });
  safeChat(outgoing);
  log('INFO', 'Authenticated admin command sent: ' + command.slice(0, 120));
  return res.json({ ok: true, sent: outgoing });
});
const server = app.listen(PORT, '0.0.0.0', () => log('INFO', 'Dashboard listening on port ' + PORT));
createBot();
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true; log('INFO', 'Shutting down: ' + signal);
  if (reconnectTimer) clearTimeout(reconnectTimer);
  try { if (bot) bot.quit('Service stopping'); } catch (_) {}
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
