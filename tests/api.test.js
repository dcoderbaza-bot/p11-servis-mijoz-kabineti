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
