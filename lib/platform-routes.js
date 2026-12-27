'use strict';

const path = require('node:path');

function createWindowLimiter({ windowMs = 60000, max = 10 } = {}) {
  const buckets = new Map();
  return (req, res, next) => {
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    let entry = buckets.get(key);
    if (!entry || entry.until <= now) entry = { count: 0, until: now + windowMs };
    entry.count++;
    buckets.set(key, entry);
    if (buckets.size > 2000) {
      for (const [k, value] of buckets) if (value.until <= now) buckets.delete(k);
    }
    res.set('RateLimit-Limit', String(max));
    res.set('RateLimit-Remaining', String(Math.max(0, max - entry.count)));
    if (entry.count > max) {
      res.set('Retry-After', String(Math.max(1, Math.ceil((entry.until - now) / 1000))));
      return res.status(429).json({ error: 'Too many attempts. Please try again shortly.' });
    }
    next();
  };
}
function cookieValue(req, name) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) {
      try { return decodeURIComponent(part.slice(index + 1).trim()); } catch (_) { return ''; }
    }
  }
  return '';
}
function sendSessionCookie(req, res, token, maxAgeSeconds) {
  const secure = req.secure ? '; Secure' : '';
  res.setHeader('Set-Cookie', 'ag_customer_session=' + encodeURIComponent(token) +
    '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + maxAgeSeconds + secure);
}
function clearSessionCookie(req, res) {
  const secure = req.secure ? '; Secure' : '';
  res.setHeader('Set-Cookie', 'ag_customer_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' + secure);
}
function sameOrigin(req, res, next) {
  const origin = req.get('origin');
  if (origin) {
    try {
      if (new URL(origin).host !== req.get('host')) return res.status(403).json({ error: 'Cross-origin request blocked.' });
    } catch (_) { return res.status(403).json({ error: 'Invalid request origin.' }); }
  } else if (req.get('sec-fetch-site') === 'cross-site') {
    return res.status(403).json({ error: 'Cross-origin request blocked.' });
  }
  next();
}
function createPlatformRoutes({ app, express, store, tenantManager, requireAdmin, upiId, sessionTtlMs = 7 * 86400000, termDays = 30 }) {
  const ready = store.init();
  const sessionSeconds = Math.floor(sessionTtlMs / 1000);
  const authLimit = createWindowLimiter({ windowMs: 60000, max: 8 });
  const customerWriteLimit = createWindowLimiter({ windowMs: 60000, max: 20 });

  app.get('/', (_req, res) => res.sendFile(path.join(__dirname, '..', 'customer.html')));
  app.get('/admin', (_req, res) => res.sendFile(path.join(__dirname, '..', 'admin-platform.html')));
  app.get('/bot-admin', (_req, res) => res.sendFile(path.join(__dirname, '..', 'dashboard.html')));
  app.use('/api/platform', async (_req, _res, next) => {
    try { await ready; next(); }
    catch (error) { console.error('[PLATFORM] Database unavailable:', error.message); _res.status(503).json({ error: 'Customer platform is temporarily unavailable.' }); }
  });
  app.use('/api/platform/auth', authLimit);
  app.use('/api/platform', (req, res, next) => {
    if (['POST','PUT','PATCH','DELETE'].includes(req.method)) return sameOrigin(req, res, next);
    next();
  });

  async function requireCustomer(req, res, next) {
    try {
      const token = cookieValue(req, 'ag_customer_session');
      const user = await store.getUserForSession(token);
      if (!user) return res.status(401).json({ error: 'Please sign in to continue.' });
      req.customer = user;
      req.customerSessionToken = token;
      next();
    } catch (error) { res.status(503).json({ error: 'Could not verify customer session.' }); }
  }
  function runtimeFor(order, includeLogs) {
    const runtime = tenantManager.get(order.id);
    return {
      ...order,
      serviceStatus: runtime.status === 'not_started' ? order.serviceStatus : runtime.status,
      runtime: {
        status: runtime.status, connected: runtime.connected, detail: runtime.detail || '',
        updatedAt: runtime.updatedAt || null, game: runtime.game || null,
        settings: runtime.settings || order.botSettings || {},
        ...(includeLogs ? { logs: runtime.logs || [] } : {})
      }
    };
  }
  async function startService(orderId) {
    const order = await store.getOrder(orderId);
    if (!order) throw new Error('Hosting request was not found.');
    if (!['approved','active'].includes(order.status)) throw new Error('Only an approved and payment-verified request can be started.');
    if (order.subscriptionEndsAt && Date.parse(order.subscriptionEndsAt) <= Date.now()) throw new Error('This subscription has expired. Renew it before starting the bot.');
    tenantManager.start(order);
    const expiry = order.subscriptionEndsAt || new Date(Date.now() + termDays * 86400000).toISOString();
    return store.updateOrder(orderId, {
      status: 'active', serviceStatus: 'starting', subscriptionEndsAt: expiry,
      lastServiceError: null
    });
  }

  app.get('/api/platform/config', async (_req, res) => {
    const settings = await store.getSettings();
    res.json({
      upiId, currency: 'INR', planName: 'Minecraft Bot Hosting · 30 days',
      monthlyPrice: settings.monthlyPrice,
      storeOpen: Number.isInteger(settings.monthlyPrice),
      note: 'Payment is verified manually by the admin. Service starts only after approval.'
    });
  });
  app.post('/api/platform/auth/register', customerWriteLimit, async (req, res) => {
    try {
      const user = await store.register(req.body || {});
      const session = await store.createSession(user.id);
      sendSessionCookie(req, res, session.token, sessionSeconds);
      res.status(201).json({ user });
    } catch (error) { res.status(400).json({ error: error.message }); }
  });
  app.post('/api/platform/auth/login', customerWriteLimit, async (req, res) => {
    try {
      const user = await store.authenticate(req.body || {});
      const session = await store.createSession(user.id);
      sendSessionCookie(req, res, session.token, sessionSeconds);
      res.json({ user });
    } catch (error) { res.status(401).json({ error: error.message }); }
  });
  app.post('/api/platform/auth/logout', requireCustomer, async (req, res) => {
    await store.deleteSession(req.customerSessionToken);
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });
  app.get('/api/platform/me', requireCustomer, (req, res) => res.json({ user: req.customer }));
  app.get('/api/platform/orders', requireCustomer, async (req, res) => {
    const orders = await store.getCustomerOrders(req.customer.id);
    res.json({ orders: orders.map(order => runtimeFor(order, false)) });
  });
  app.post('/api/platform/orders', requireCustomer, customerWriteLimit, async (req, res) => {
    try {
      const server = await store.normalizeServerConfig(req.body || {});
      const order = await store.createOrder(req.customer.id, server);
      res.status(201).json({ order, message: 'Request submitted. Admin will confirm the price before payment.' });
    } catch (error) { res.status(400).json({ error: error.message }); }
  });
  app.get('/api/platform/orders/:id/live', requireCustomer, async (req, res) => {
    try {
      const order = await store.orderForCustomer(req.customer.id, req.params.id);
      if (!order) return res.status(404).json({ error: 'Bot service was not found.' });
      if (!['approved','active'].includes(order.status)) return res.status(409).json({ error: 'Live controls become available after payment is verified and the service is approved.' });
      const fullOrder = await store.getOrder(order.id);
      const runtime = tenantManager.get(order.id);
      res.json({
        order: { id: order.id, status: order.status, serviceStatus: order.serviceStatus, subscriptionEndsAt: order.subscriptionEndsAt, server: order.server },
        runtime: {
          status: runtime.status, connected: runtime.connected, detail: runtime.detail || '',
          updatedAt: runtime.updatedAt || null, game: runtime.game || null,
          settings: runtime.settings || fullOrder.botSettings || { antiAfk: true, randomJump: false, lookAround: true, autoReconnect: true },
          logs: (runtime.logs || []).slice(-60)
        }
      });
    } catch (error) { res.status(400).json({ error: error.message }); }
  });
  app.patch('/api/platform/orders/:id/settings', requireCustomer, customerWriteLimit, async (req, res) => {
    try {
      const owned = await store.orderForCustomer(req.customer.id, req.params.id);
      if (!owned) return res.status(404).json({ error: 'Bot service was not found.' });
      if (!['approved','active'].includes(owned.status)) throw new Error('Bot settings unlock after payment is verified.');
      const body = req.body || {};
      const allowed = ['antiAfk','randomJump','lookAround','autoReconnect'];
      const settings = {};
      for (const key of allowed) {
        if (Object.prototype.hasOwnProperty.call(body, key)) {
          if (typeof body[key] !== 'boolean') throw new Error('Each bot setting must be true or false.');
          settings[key] = body[key];
        }
      }
      if (!Object.keys(settings).length) throw new Error('Choose at least one setting to update.');
      const fullOrder = await store.getOrder(owned.id);
      const nextSettings = {
        antiAfk: true, randomJump: false, lookAround: true, autoReconnect: true,
        ...(fullOrder.botSettings || {}), ...settings
      };
      const updated = await store.updateOrder(owned.id, { botSettings: nextSettings });
      let runtime = tenantManager.get(owned.id);
      if (['starting','running','connecting','disconnected','warning'].includes(runtime.status)) {
        try { runtime = tenantManager.configure(owned.id, nextSettings); }
        catch (error) { runtime = tenantManager.get(owned.id); }
      }
      res.json({ settings: nextSettings, runtime: runtimeFor(updated, true).runtime, message: 'Bot settings saved.' });
    } catch (error) { res.status(400).json({ error: error.message }); }
  });
  app.post('/api/platform/orders/:id/payment', requireCustomer, customerWriteLimit, async (req, res) => {
    try {
      const order = await store.submitPayment(req.customer.id, req.params.id, req.body || {});
      res.json({ order, message: 'Payment reference submitted. Please wait for manual verification.' });
    } catch (error) { res.status(400).json({ error: error.message }); }
  });

  app.use('/api/platform/admin', requireAdmin);
  app.use('/api/platform/admin', customerWriteLimit);
  app.get('/api/platform/admin/overview', async (_req, res) => {
    const [orders, users] = await Promise.all([store.adminOrders(), store.adminUsers()]);
    const enriched = orders.map(order => runtimeFor(order, true));
    res.json({
      counts: {
        customers: users.length,
        requests: orders.length,
        awaitingQuote: orders.filter(o => o.status === 'awaiting_quote').length,
        paymentReview: orders.filter(o => o.status === 'payment_submitted').length,
        active: enriched.filter(o => o.runtime.connected).length
      },
      capacity: { running: tenantManager.count(), maximum: tenantManager.maxBots },
      settings: await store.getSettings(), upiId, users, orders: enriched
    });
  });
  app.patch('/api/platform/admin/settings/pricing', async (req, res) => {
    try {
      const settings = await store.updateSettings({ monthlyPrice: req.body && req.body.monthlyPrice });
      res.json({ settings, message: 'Public 30-day hosting price updated. New customer requests will use this price automatically.' });
    } catch (error) { res.status(400).json({ error: error.message }); }
  });
  app.get('/api/platform/admin/orders', async (_req, res) => {
    const orders = await store.adminOrders();
    res.json({ orders: orders.map(order => runtimeFor(order, true)) });
  });
  app.get('/api/platform/admin/workers', (_req, res) => res.json({
    workers: tenantManager.list(), capacity: { running: tenantManager.count(), maximum: tenantManager.maxBots }
  }));
  app.patch('/api/platform/admin/orders/:id/quote', async (req, res) => {
    try {
      const amount = Number(req.body && req.body.amount);
      if (!Number.isInteger(amount) || amount < 1 || amount > 50000) throw new Error('Quote must be a whole INR amount between ₹1 and ₹50,000.');
      const order = await store.getOrder(req.params.id);
      if (!order || !['awaiting_quote','payment_required'].includes(order.status)) throw new Error('This request is not awaiting a price quote.');
      const updated = await store.updateOrder(req.params.id, {
        amountDue: amount, status: 'payment_required', adminNote: ''
      });
      res.json({ order: updated });
    } catch (error) { res.status(400).json({ error: error.message }); }
  });
  app.post('/api/platform/admin/orders/:id/approve', async (req, res) => {
    try {
      const order = await store.getOrder(req.params.id);
      if (!order || order.status !== 'payment_submitted' || !order.payment || order.payment.status !== 'submitted') {
        throw new Error('Approve only after checking the UTR in your UPI/bank app. This request has no submitted payment to verify.');
      }
      const verifiedPayment = { ...order.payment, status: 'verified', verifiedAt: new Date().toISOString() };
      const approved = await store.updateOrder(order.id, {
        status: 'approved', payment: verifiedPayment, serviceStatus: 'stopped',
        subscriptionEndsAt: null, adminNote: 'Payment manually verified by admin.'
      });
      try {
        const active = await startService(order.id);
        res.json({ order: runtimeFor(active, true), message: 'Payment marked verified and bot worker started.' });
      } catch (startError) {
        const waiting = await store.updateOrder(order.id, { serviceStatus: 'capacity_waiting', adminNote: 'Payment verified. Start service when capacity is available: ' + startError.message });
        res.status(202).json({ order: runtimeFor(waiting, true), warning: startError.message });
      }
    } catch (error) { res.status(400).json({ error: error.message }); }
  });
  app.post('/api/platform/admin/orders/:id/start', async (req, res) => {
    try {
      const order = await startService(req.params.id);
      res.json({ order: runtimeFor(order, true), message: 'Dedicated bot worker started.' });
    } catch (error) { res.status(400).json({ error: error.message }); }
  });
  app.post('/api/platform/admin/orders/:id/stop', async (req, res) => {
    try {
      const order = await store.getOrder(req.params.id);
      if (!order || !['approved','active'].includes(order.status)) throw new Error('Only an approved service can be stopped.');
      const runtime = tenantManager.stop(order.id);
      const updated = await store.updateOrder(order.id, { serviceStatus: 'stopping', lastServiceError: null });
      res.json({ order: runtimeFor(updated, true), worker: runtime, message: 'Stop command sent.' });
    } catch (error) { res.status(400).json({ error: error.message }); }
  });
  app.post('/api/platform/admin/orders/:id/reject', async (req, res) => {
    try {
      const order = await store.getOrder(req.params.id);
      if (!order || !['awaiting_quote','payment_required','payment_submitted'].includes(order.status)) throw new Error('This request can no longer be rejected.');
      tenantManager.stop(order.id);
      const note = String(req.body && req.body.reason || 'Request declined by admin.').trim().slice(0, 300);
      const updated = await store.updateOrder(order.id, { status: 'rejected', serviceStatus: 'stopped', adminNote: note });
      res.json({ order: runtimeFor(updated, true) });
    } catch (error) { res.status(400).json({ error: error.message }); }
  });

  const expiryTimer = setInterval(async () => {
    try {
      const orders = await store.adminOrders();
      for (const order of orders) {
        if (order.status === 'active' && order.subscriptionEndsAt && Date.parse(order.subscriptionEndsAt) <= Date.now()) {
          tenantManager.stop(order.id);
          await store.updateOrder(order.id, { status: 'expired', serviceStatus: 'expired', adminNote: '30-day hosting term ended.' });
        }
      }
    } catch (error) { console.error('[PLATFORM] Expiry check failed:', error.message); }
  }, 60000);
  expiryTimer.unref?.();

  ready.then(async () => {
    const orders = await store.adminOrders();
    for (const order of orders) {
      if (order.status !== 'active' || !order.subscriptionEndsAt || Date.parse(order.subscriptionEndsAt) <= Date.now()) continue;
      try {
        tenantManager.start(order);
      } catch (error) {
        await store.updateOrder(order.id, { serviceStatus: 'capacity_waiting', lastServiceError: error.message });
      }
    }
  }).catch(error => console.error('[PLATFORM] Initialization failed:', error.message));

  return { ready };
}
module.exports = { createPlatformRoutes };