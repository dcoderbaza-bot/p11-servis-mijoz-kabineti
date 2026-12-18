'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createAppServer } = require('../backend/server');

async function withServer(fn) {
  const server = createAppServer({ inMemory: true });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function loginAs(baseUrl, login, password) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login, password })
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.accepted, true);
  assert.ok(body.token);
  return body.token;
}

test('API-01 [INTEGRATSIYA - QABUL]: Mijoz (jasur) Smeta v2 ni tasdiqlaganda buyurtma IN_PROGRESS ga o‘tadi', async () => {
  await withServer(async (baseUrl) => {
    const customerToken = await loginAs(baseUrl, 'jasur', 'Mijoz#101');
    const res = await fetch(`${baseUrl}/api/orders/ORD-101/decision`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`
      },
      body: JSON.stringify({ decision: 'APPROVE', version: 2 })
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.accepted, true);
    assert.equal(body.order.status, 'IN_PROGRESS');
    assert.equal(body.order.agreedPrice, 1650000);
  });
});

test('API-02 [INTEGRATSIYA - RAD ETISH]: Tasdiqlanmagan Smeta v2 ustida Usta amali 409 Conflict qaytaradi va Mijoz rad eta oladi', async () => {
  await withServer(async (baseUrl) => {
    const staffToken = await loginAs(baseUrl, 'usta', 'Usta#2026');
    const blockedRes = await fetch(`${baseUrl}/api/orders/ORD-101/status`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staffToken}`
      },
      body: JSON.stringify({ targetStatus: 'COMPLETED' })
    });
    assert.equal(blockedRes.status, 409);
    const blockedBody = await blockedRes.json();
    assert.equal(blockedBody.accepted, false);
    assert.equal(blockedBody.code, 'ERR_UNAPPROVED_ESTIMATE');

    const customerToken = await loginAs(baseUrl, 'jasur', 'Mijoz#101');
    const rejectRes = await fetch(`${baseUrl}/api/orders/ORD-101/decision`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`
      },
      body: JSON.stringify({
        decision: 'REJECT',
        version: 2,
        reason: 'Muddat uzoq, faqat ekran almashtirilsin'
      })
    });
    assert.equal(rejectRes.status, 200);
    const rejectBody = await rejectRes.json();
    assert.equal(rejectBody.code, 'ESTIMATE_REJECTED');
    assert.equal(rejectBody.order.status, 'ESTIMATE_REJECTED');
  });
});

test('API-03 [VERCEL SERVERLESS]: api/index.js pre-parsed req.body bilan POST /api/auth/login da muammosiz ishlaydi', async () => {
  const vercelHandler = require('../api/index');
  let statusCode = 0;
  let headers = {};
  let rawOut = '';
  const mockRes = {
    writeHead(code, h) {
      statusCode = code;
      headers = h;
    },
    end(body) {
      rawOut = body;
    }
  };
  const mockReq = {
    method: 'POST',
    url: '/api/auth/login',
    headers: {
      host: 'p11-techfix.vercel.app',
      'x-forwarded-proto': 'https',
      'x-forwarded-for': '203.0.113.10'
    },
    body: { login: 'usta', password: 'Usta#2026' }
  };

  await vercelHandler(mockReq, mockRes);
  assert.equal(statusCode, 200);
  const parsed = JSON.parse(rawOut);
  assert.equal(parsed.accepted, true);
  assert.equal(parsed.user.role, 'USTA');
  assert.match(headers['Set-Cookie'] || '', /Secure/);
});

test('API-04 [NEON POSTGRES STORE]: postgresStore.js jadvallarni yaratadi, seed qiladi va buyurtmalarni SQL da saqlaydi', async () => {
  const { createPostgresStore } = require('../src/db/postgresStore');
  const orderRows = new Map();
  const userRows = new Map();
  const secRows = [];

  const mockSql = async (strings, ...values) => {
    const q = strings.join(' ').replace(/\s+/g, ' ').trim();
    if (q.startsWith('CREATE TABLE IF NOT EXISTS')) return [];
    if (q.startsWith('SELECT COUNT(*)::int AS cnt FROM p11_orders')) return [{ cnt: orderRows.size }];
    if (q.startsWith('SELECT COUNT(*)::int AS cnt FROM p11_users')) return [{ cnt: userRows.size }];
    if (q.startsWith('INSERT INTO p11_orders')) {
      orderRows.set(values[0], { id: values[0], position: values[1], data: JSON.parse(values[2]) });
      return [];
    }
    if (q.startsWith('INSERT INTO p11_users')) {
      userRows.set(values[0], { login: values[0], position: values[1], data: JSON.parse(values[2]) });
      return [];
    }
    if (q.startsWith('DELETE FROM p11_orders')) {
      const keep = new Set(values[0] || []);
      for (const k of orderRows.keys()) if (!keep.has(k)) orderRows.delete(k);
      return [];
    }
    if (q.startsWith('SELECT data FROM p11_orders')) {
      return [...orderRows.values()].sort((a, b) => a.position - b.position).map((r) => ({ data: r.data }));
    }
    if (q.startsWith('SELECT data FROM p11_users')) {
      return [...userRows.values()].sort((a, b) => a.position - b.position).map((r) => ({ data: r.data }));
    }
    if (q.startsWith('INSERT INTO p11_security_events')) {
      secRows.unshift({ at: values[0], type: values[1], actor: values[2], detail: values[3] });
      return [];
    }
    if (q.startsWith('SELECT at, type, actor, detail FROM p11_security_events')) {
      return secRows.slice(0, values[0] || 40);
    }
    if (q.startsWith('INSERT INTO p11_settings')) {
      mockSql._settings = JSON.parse(values[0]);
      return [];
    }
    if (q.startsWith('SELECT data FROM p11_settings')) {
      return mockSql._settings ? [{ data: mockSql._settings }] : [];
    }
    return [];
  };

  const store = createPostgresStore({ sqlClient: mockSql });
  const orders = await store.loadOrders();
  const users = await store.loadUsers();
  assert.equal(orders.length, 3);
  assert.equal(users.length, 5);

  const defSettings = await store.loadSettings();
  assert.match(defSettings.address, /Malika bozor/i);
  await store.saveSettings({ ...defSettings, phone: '+998 97 700 39 39' });
  const savedSettings = await store.loadSettings();
  assert.equal(savedSettings.phone, '+998 97 700 39 39');

  orders[0].agreedPrice = 1650000;
  await store.saveOrders(orders);
  const reloaded = await store.loadOrders();
  assert.equal(reloaded[0].agreedPrice, 1650000);

  await store.appendSecurityEvent({ at: '2026-12-15T10:00:00Z', type: 'TEST_PG', actor: 'superadmin', detail: 'OK' });
  const events = await store.loadSecurityEvents(10);
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'TEST_PG');
});

test('API-05 [SUPERADMIN ROUTE /admin] /admin sahifasi HTML qaytaradi va /admin/ ni yo\'naltiradi', async () => {
  await withServer(async (baseUrl) => {
    const adminRes = await fetch(`${baseUrl}/admin`);
    assert.equal(adminRes.status, 200);
    assert.match(adminRes.headers.get('content-type') || '', /text\/html/);
    const html = await adminRes.text();
    assert.match(html, /TechFix P11/);

    const slashRes = await fetch(`${baseUrl}/admin/`, { redirect: 'manual' });
    assert.equal(slashRes.status, 302);
    assert.equal(slashRes.headers.get('location'), '/admin');
  });
});

test('API-06 [REGISTER & TELEGRAM QUICK LOGIN] Mijoz ro‘yxatdan o‘tishi, Telegram tezkor kirishi va onlayn ariza ishlaydi', async () => {
  await withServer(async (baseUrl) => {
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Yangi Mijoz',
        phone: '+998 91 777 66 55',
        login: 'yangi_mijoz',
        password: 'MijozPass#1',
        role: 'SUPERADMIN' // imtiyoz oshirishga urinish MIJOZ ga tushirilishi shart
      })
    });
    assert.equal(regRes.status, 201);
    const regBody = await regRes.json();
    assert.equal(regBody.accepted, true);
    assert.equal(regBody.user.role, 'MIJOZ');
    assert.ok(regBody.token);

    const tgRes1 = await fetch(`${baseUrl}/api/auth/telegram`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: '@dilshod_client',
        fullName: 'Dilshod TG',
        phone: '+998 90 999 88 77'
      })
    });
    assert.equal(tgRes1.status, 200);
    const tgBody1 = await tgRes1.json();
    assert.equal(tgBody1.accepted, true);
    assert.equal(tgBody1.isNewUser, true);
    assert.equal(tgBody1.user.login, 'tg_dilshod_client');
    assert.equal(tgBody1.user.role, 'MIJOZ');

    const tgRes2 = await fetch(`${baseUrl}/api/auth/telegram`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'dilshod_client' })
    });
    const tgBody2 = await tgRes2.json();
    assert.equal(tgBody2.isNewUser, false);

    const reqOrderRes = await fetch(`${baseUrl}/api/orders/request`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tgBody2.token}`
      },
      body: JSON.stringify({
        deviceType: 'Smartfon',
        deviceModel: 'iPhone 15 Pro',
        complaint: 'Ekran almashtirish (telefon)'
      })
    });
    assert.equal(reqOrderRes.status, 201);
    const reqOrderBody = await reqOrderRes.json();
    assert.equal(reqOrderBody.order.ownerLogin, 'tg_dilshod_client');

    const myOrdersRes = await fetch(`${baseUrl}/api/orders`, {
      headers: { Authorization: `Bearer ${tgBody2.token}` }
    });
    const myOrders = await myOrdersRes.json();
    assert.equal(myOrders.orders.length, 1);
    assert.equal(myOrders.orders[0].deviceModel, 'iPhone 15 Pro');
  });
});

test('API-07 [SUPERADMIN CONTACT SETTINGS] Malika bozor A39 manzili va aloqa tarmoqlarini faqat SuperAdmin yangilay oladi', async () => {
  await withServer(async (baseUrl) => {
    const pubRes = await fetch(`${baseUrl}/api/settings`);
    assert.equal(pubRes.status, 200);
    const pubBody = await pubRes.json();
    assert.match(pubBody.settings.address, /A39/i);

    const ustaToken = await loginAs(baseUrl, 'usta', 'Usta#2026');
    const denyRes = await fetch(`${baseUrl}/api/admin/settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ustaToken}`
      },
      body: JSON.stringify({ phone: '+998 99 000 00 00' })
    });
    assert.equal(denyRes.status, 403);

    const adminToken = await loginAs(baseUrl, 'superadmin', 'SuperAdmin#2026');
    const updRes = await fetch(`${baseUrl}/api/admin/settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        phone: '+998 93 390 00 39',
        telegram: 'https://t.me/techfix_a39_new',
        instagram: '@techfix_malika_a39',
        address: 'Toshkent sh., Malika bozor, A39-do‘kon (1-qavat)'
      })
    });
    assert.equal(updRes.status, 200);
    const updBody = await updRes.json();
    assert.equal(updBody.settings.phone, '+998 93 390 00 39');
    assert.equal(updBody.settings.telegram, '@techfix_a39_new');
    assert.equal(updBody.settings.telegramUrl, 'https://t.me/techfix_a39_new');
    assert.equal(updBody.settings.instagram, '@techfix_malika_a39');
    assert.equal(updBody.settings.instagramUrl, 'https://instagram.com/techfix_malika_a39');

    const checkRes = await fetch(`${baseUrl}/api/settings`);
    const checkBody = await checkRes.json();
    assert.equal(checkBody.settings.phone, '+998 93 390 00 39');
  });
});

test('API-08 [OFFICIAL TELEGRAM OAUTH HMAC-SHA256] Haqiqiy Telegram imzosi qabul qilinadi, soxta imzo 401 bilan rad etiladi', async () => {
  const crypto = require('node:crypto');
  const testToken = '123456:TEST_BOT_TOKEN_SECRET';
  const server = createAppServer({
    inMemory: true,
    telegramBotToken: testToken,
    telegramBotUsername: 'Tech_fixuz_bot'
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const sRes = await fetch(`${baseUrl}/api/settings`);
    const sBody = await sRes.json();
    assert.equal(sBody.telegramOAuth.enabled, true);
    assert.equal(sBody.telegramOAuth.botUsername, 'Tech_fixuz_bot');

    const tgPayload = {
      id: 777000111,
      first_name: 'Dilshod',
      last_name: 'Temirov',
      username: 'dilshod_real',
      auth_date: Math.floor(Date.now() / 1000)
    };
    const dataCheck = Object.keys(tgPayload)
      .sort()
      .map((k) => `${k}=${tgPayload[k]}`)
      .join('\n');
    const secret = crypto.createHash('sha256').update(testToken, 'utf8').digest();
    const validHash = crypto.createHmac('sha256', secret).update(dataCheck, 'utf8').digest('hex');

    const badRes = await fetch(`${baseUrl}/api/auth/telegram`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...tgPayload, hash: '0'.repeat(64) })
    });
    assert.equal(badRes.status, 401);
    assert.equal((await badRes.json()).code, 'ERR_TG_SIGNATURE');

    const okRes = await fetch(`${baseUrl}/api/auth/telegram`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...tgPayload, hash: validHash })
    });
    assert.equal(okRes.status, 200);
    const okBody = await okRes.json();
    assert.equal(okBody.verifiedOfficial, true);
    assert.equal(okBody.user.login, 'tg_dilshod_real');
    assert.equal(okBody.user.fullName, 'Dilshod Temirov');
    assert.equal(okBody.user.role, 'MIJOZ');
    assert.ok(okBody.token);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
