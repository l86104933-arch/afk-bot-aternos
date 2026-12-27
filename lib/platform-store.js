'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const dns = require('node:dns').promises;
const net = require('node:net');

function cleanText(value, max) {
  return String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}
function isPrivateIPv4(ip) {
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a,b] = p;
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 0 || b === 168)) ||
    (a === 198 && (b === 18 || b === 19));
}
function isPrivateIP(ip) {
  const family = net.isIP(ip);
  if (family === 4) return isPrivateIPv4(ip);
  if (family === 6) {
    const s = ip.toLowerCase();
    return s === '::' || s === '::1' || s.startsWith('fc') || s.startsWith('fd') ||
      s.startsWith('fe8') || s.startsWith('fe9') || s.startsWith('fea') ||
      s.startsWith('feb') || s.startsWith('ff') || s.startsWith('::ffff:');
  }
  return true;
}
async function validatePublicHost(input) {
  const host = cleanText(input, 253).toLowerCase();
  if (!host || host.length > 253 || /[^a-z0-9.-]/.test(host) || !host.includes('.') ||
      host.startsWith('.') || host.endsWith('.') || host.includes('..') ||
      host.split('.').some(label => !label || label.length > 63 || label.startsWith('-') || label.endsWith('-'))) {
    throw new Error('Enter a valid public Minecraft server hostname, for example play.example.com.');
  }
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') ||
      host === 'metadata.google.internal') throw new Error('Private or local hostnames are not allowed.');
  const family = net.isIP(host);
  if (family) {
    if (isPrivateIP(host)) throw new Error('Private or reserved IP addresses are not allowed.');
    return host;
  }
  let records;
  try { records = await dns.lookup(host, { all: true, verbatim: true }); }
  catch (_) { throw new Error('Server hostname could not be resolved. Check the address and try again.'); }
  if (!records.length || records.some(record => isPrivateIP(record.address))) {
    throw new Error('Server hostname must resolve only to public IP addresses.');
  }
  return host;
}
async function normalizeServerConfig(input) {
  const body = input && typeof input === 'object' ? input : {};
  const serverName = cleanText(body.serverName, 50);
  const host = await validatePublicHost(body.host);
  const port = Number(body.port);
  const version = cleanText(body.version || '1.21.11', 32);
  const botUsername = cleanText(body.botUsername, 16);
  if (serverName.length < 2) throw new Error('Server name must be at least 2 characters.');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Port must be an integer from 1 to 65535.');
  if (!/^[0-9A-Za-z._-]{1,32}$/.test(version)) throw new Error('Minecraft version contains invalid characters.');
  if (!/^[A-Za-z0-9_]{3,16}$/.test(botUsername)) throw new Error('Bot name must be 3–16 letters, numbers or underscores.');
  return { serverName, host, port, version, botUsername };
}
function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}
function publicUser(user) {
  return { id: user.id, email: user.email, displayName: user.displayName, createdAt: user.createdAt };
}
function publicOrder(order, includePayment = true) {
  const copy = { ...order };
  delete copy.ownerId;
  if (!includePayment && copy.payment) copy.payment = { status: copy.payment.status };
  return copy;
}
function createPlatformStore({ filePath, sessionTtlMs = 7 * 24 * 60 * 60 * 1000 }) {
  if (!filePath) throw new Error('Platform data file path is required.');
  let data = { version: 1, users: [], sessions: [], orders: [], settings: { monthlyPrice: null } };
  let saveChain = Promise.resolve();
  let initialized = false;

  async function save() {
    const snapshot = JSON.stringify(data, null, 2);
    saveChain = saveChain.catch(() => {}).then(async () => {
      await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
      const temp = filePath + '.tmp';
      await fs.promises.writeFile(temp, snapshot, { encoding: 'utf8', mode: 0o600 });
      await fs.promises.rename(temp, filePath);
      try { await fs.promises.chmod(filePath, 0o600); } catch (_) {}
    });
    await saveChain;
  }
  async function init() {
    if (initialized) return;
    try {
      const parsed = JSON.parse(await fs.promises.readFile(filePath, 'utf8'));
      if (parsed && parsed.version === 1 && Array.isArray(parsed.users) &&
          Array.isArray(parsed.sessions) && Array.isArray(parsed.orders)) data = parsed;
      else throw new Error('Unsupported platform database format.');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (!data.settings || typeof data.settings !== 'object') data.settings = { monthlyPrice: null };
    if (!Number.isInteger(data.settings.monthlyPrice) || data.settings.monthlyPrice < 1 || data.settings.monthlyPrice > 50000) data.settings.monthlyPrice = null;
    const now = Date.now();
    data.sessions = data.sessions.filter(s => s && s.expiresAt > now);
    for (const order of data.orders) {
      if (order.serviceStatus === 'starting' || order.serviceStatus === 'running' || order.serviceStatus === 'connecting') {
        order.serviceStatus = 'interrupted';
        order.lastServiceError = 'The hosting process restarted. Admin can restart this service.';
      }
    }
    initialized = true;
    await save();
  }
  function assertReady() { if (!initialized) throw new Error('Platform database is still loading.'); }
  function findUserById(id) { return data.users.find(u => u.id === id) || null; }
  function findOrder(id) { return data.orders.find(o => o.id === id) || null; }
  function safeOrder(order, includePayment = true) { return order ? publicOrder(order, includePayment) : null; }

  async function register({ email, password, displayName }) {
    assertReady();
    const normalizedEmail = cleanText(email, 254).toLowerCase();
    const name = cleanText(displayName, 60);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) throw new Error('Enter a valid email address.');
    if (normalizedEmail.length > 254) throw new Error('Email address is too long.');
    if (typeof password !== 'string' || password.length < 10 || password.length > 128) throw new Error('Password must be 10–128 characters.');
    if (data.users.some(u => u.email === normalizedEmail)) throw new Error('An account with this email already exists.');
    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = crypto.scryptSync(password, salt, 64).toString('hex');
    const user = { id: crypto.randomUUID(), email: normalizedEmail, displayName: name || normalizedEmail.split('@')[0], salt, passwordHash, createdAt: new Date().toISOString(), disabled: false };
    data.users.push(user);
    await save();
    return publicUser(user);
  }
  async function authenticate({ email, password }) {
    assertReady();
    const normalizedEmail = cleanText(email, 254).toLowerCase();
    const user = data.users.find(u => u.email === normalizedEmail);
    const salt = user ? user.salt : 'missing-user-salt';
    const expected = user ? Buffer.from(user.passwordHash, 'hex') : Buffer.alloc(64);
    const actual = crypto.scryptSync(typeof password === 'string' ? password.slice(0, 128) : '', salt, 64);
    const ok = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
    if (!user || !ok || user.disabled) throw new Error('Email or password is incorrect.');
    return publicUser(user);
  }
  async function createSession(userId) {
    assertReady();
    if (!findUserById(userId)) throw new Error('Account was not found.');
    const token = crypto.randomBytes(32).toString('base64url');
    data.sessions = data.sessions.filter(s => s.expiresAt > Date.now() && s.userId !== userId);
    data.sessions.push({ tokenHash: hashToken(token), userId, createdAt: Date.now(), expiresAt: Date.now() + sessionTtlMs });
    await save();
    return { token, expiresAt: Date.now() + sessionTtlMs };
  }
  async function getUserForSession(token) {
    assertReady();
    if (!token || typeof token !== 'string') return null;
    const digest = hashToken(token);
    const session = data.sessions.find(s => s.tokenHash === digest && s.expiresAt > Date.now());
    if (!session) return null;
    const user = findUserById(session.userId);
    return user && !user.disabled ? publicUser(user) : null;
  }
  async function deleteSession(token) {
    assertReady();
    if (!token) return;
    const digest = hashToken(token);
    data.sessions = data.sessions.filter(s => s.tokenHash !== digest);
    await save();
  }
  async function createOrder(userId, server) {
    assertReady();
    if (!findUserById(userId)) throw new Error('Account was not found.');
    const openCount = data.orders.filter(o => o.ownerId === userId && ['awaiting_quote','payment_required','payment_submitted','approved','active'].includes(o.status)).length;
    if (openCount >= 5) throw new Error('You can host up to 5 active or pending servers per account. Contact admin for more capacity.');
    const monthlyPrice = data.settings.monthlyPrice;
    const order = {
      id: crypto.randomUUID(), ownerId: userId, server,
      plan: 'monthly', status: Number.isInteger(monthlyPrice) ? 'payment_required' : 'awaiting_quote',
      amountDue: Number.isInteger(monthlyPrice) ? monthlyPrice : null, currency: 'INR',
      payment: { status: 'not_submitted', utr: null, amount: null, submittedAt: null, verifiedAt: null },
      serviceStatus: 'not_provisioned', subscriptionEndsAt: null,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), adminNote: ''
    };
    data.orders.push(order);
    await save();
    return safeOrder(order);
  }
  async function getSettings() {
    assertReady();
    return { monthlyPrice: data.settings.monthlyPrice, currency: 'INR', planDays: 30 };
  }
  async function updateSettings({ monthlyPrice }) {
    assertReady();
    const amount = Number(monthlyPrice);
    if (!Number.isInteger(amount) || amount < 1 || amount > 50000) {
      throw new Error('Monthly price must be a whole INR amount between ₹1 and ₹50,000.');
    }
    data.settings.monthlyPrice = amount;
    await save();
    return getSettings();
  }
  async function submitPayment(userId, orderId, { amount, utr }) {
    assertReady();
    const order = findOrder(orderId);
    if (!order || order.ownerId !== userId) throw new Error('Hosting request was not found.');
    if (order.status !== 'payment_required' || !Number.isFinite(order.amountDue)) throw new Error('Admin must set the payment amount before you can submit payment.');
    const paidAmount = Number(amount);
    const reference = cleanText(utr, 40);
    if (!Number.isFinite(paidAmount) || paidAmount !== order.amountDue) throw new Error('Payment amount must exactly match ₹' + order.amountDue + '.');
    if (!/^[A-Za-z0-9-]{6,40}$/.test(reference)) throw new Error('Enter a valid UPI transaction reference / UTR (6–40 letters or numbers).');
    order.payment = { status: 'submitted', utr: reference, amount: paidAmount, submittedAt: new Date().toISOString(), verifiedAt: null };
    order.status = 'payment_submitted';
    order.updatedAt = new Date().toISOString();
    await save();
    return safeOrder(order);
  }
  async function updateOrder(orderId, patch) {
    assertReady();
    const order = findOrder(orderId);
    if (!order) throw new Error('Hosting request was not found.');
    Object.assign(order, patch, { updatedAt: new Date().toISOString() });
    await save();
    return safeOrder(order);
  }
  async function getCustomerOrders(userId) {
    assertReady();
    return data.orders.filter(o => o.ownerId === userId).sort((a,b) => b.createdAt.localeCompare(a.createdAt)).map(o => safeOrder(o, false));
  }
  async function adminOrders() {
    assertReady();
    return data.orders.slice().sort((a,b) => b.createdAt.localeCompare(a.createdAt)).map(order => {
      const user = findUserById(order.ownerId);
      return { ...safeOrder(order), customer: user ? publicUser(user) : null };
    });
  }
  async function adminUsers() {
    assertReady();
    return data.users.map(user => ({
      ...publicUser(user),
      orderCount: data.orders.filter(o => o.ownerId === user.id).length,
      activeCount: data.orders.filter(o => o.ownerId === user.id && o.status === 'active').length
    }));
  }
  async function getOrder(orderId) {
    assertReady();
    const order = findOrder(orderId);
    return safeOrder(order);
  }
  async function orderForCustomer(userId, orderId) {
    assertReady();
    const order = findOrder(orderId);
    return order && order.ownerId === userId ? safeOrder(order, false) : null;
  }
  return { init, register, authenticate, createSession, getUserForSession, deleteSession, createOrder, submitPayment, updateOrder, getCustomerOrders, adminOrders, adminUsers, getOrder, orderForCustomer, getSettings, updateSettings, normalizeServerConfig };
}

module.exports = { createPlatformStore, normalizeServerConfig, validatePublicHost, isPrivateIP };