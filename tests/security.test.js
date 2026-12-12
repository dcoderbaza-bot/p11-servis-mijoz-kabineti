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
  const body = await res.json();
  return { status: res.status, body, headers: res.headers };
}

test('SEC-01 [AUTH & HEADERS]: Token bo‘lmasa /api/orders 401 qaytaradi hamda CSP va X-Frame-Options sarlavhalari mavjud', async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/orders`);
    assert.equal(res.status, 401);
    assert.match(res.headers.get('content-security-policy') || '', /script-src 'self'/);
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    const body = await res.json();
    assert.equal(body.code, 'ERR_UNAUTHORIZED');
  });
});

test('SEC-02 [RBAC & SOD]: Mijoz smeta yarata olmaydi (403) va Usta mijoz o‘rniga tasdiqlay olmaydi (403)', async () => {
  await withServer(async (baseUrl) => {
    const customer = await loginAs(baseUrl, 'jasur', 'Mijoz#101');
    assert.equal(customer.status, 200);

    const rbacRes = await fetch(`${baseUrl}/api/orders/ORD-101/estimates`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customer.body.token}`
      },
      body: JSON.stringify({ diagnosis: 'Soxta smeta', partsCost: 10000, laborCost: 5000, durationHours: 1 })
    });
    assert.equal(rbacRes.status, 403);
    const rbacBody = await rbacRes.json();
    assert.equal(rbacBody.code, 'ERR_FORBIDDEN_ROLE');

    const staff = await loginAs(baseUrl, 'usta', 'Usta#2026');
    assert.equal(staff.status, 200);

    const sodRes = await fetch(`${baseUrl}/api/orders/ORD-101/decision`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staff.body.token}`
      },
      body: JSON.stringify({ decision: 'APPROVE', version: 2 })
    });
    assert.equal(sodRes.status, 403);
    const sodBody = await sodRes.json();
    assert.equal(sodBody.code, 'ERR_FORBIDDEN_SOD');
  });
});

test('SEC-03 [IDOR HIMOYASI]: Mijoz faqat o‘z buyurtmasini ko‘radi va boshqa mijozning ORD-102 buyurtmasiga 403 oladi', async () => {
  await withServer(async (baseUrl) => {
    const customer = await loginAs(baseUrl, 'jasur', 'Mijoz#101');
    const listRes = await fetch(`${baseUrl}/api/orders`, {
      headers: { Authorization: `Bearer ${customer.body.token}` }
    });
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.orders.length, 1);
    assert.equal(listBody.orders[0].id, 'ORD-101');

    const idorRes = await fetch(`${baseUrl}/api/orders/ORD-102`, {
      headers: { Authorization: `Bearer ${customer.body.token}` }
    });
    assert.equal(idorRes.status, 403);
    const idorBody = await idorRes.json();
    assert.equal(idorBody.code, 'ERR_FORBIDDEN_IDOR');
  });
});

test('SEC-04 [BRUTE-FORCE & DB BLOCK]: 5 marta xato paroldan so‘ng 429 qaytaradi va runtime-db.json statik yuklanmaydi', async () => {
  await withServer(async (baseUrl) => {
    for (let i = 1; i <= 4; i += 1) {
      const attempt = await loginAs(baseUrl, 'usta', `WrongPass#${i}`);
      assert.equal(attempt.status, 401);
    }
    const fifth = await loginAs(baseUrl, 'usta', 'WrongPass#5');
    assert.equal(fifth.status, 429);
    assert.equal(fifth.body.code, 'ERR_TOO_MANY_ATTEMPTS');

    const dbLeakRes = await fetch(`${baseUrl}/data/runtime-db.json`);
    assert.equal(dbLeakRes.status, 404);
  });
});

test('SEC-05 [SUPERADMIN RBAC & USER MGMT]: Usta /api/admin/users ga 403 oladi; SuperAdmin hisob yaratadi, bloklaydi va SoD saqlanadi', async () => {
  await withServer(async (baseUrl) => {
    const staff = await loginAs(baseUrl, 'usta', 'Usta#2026');
    const staffDeny = await fetch(`${baseUrl}/api/admin/users`, {
      headers: { Authorization: `Bearer ${staff.body.token}` }
    });
    assert.equal(staffDeny.status, 403);
    assert.equal((await staffDeny.json()).code, 'ERR_FORBIDDEN_ADMIN');

    const admin = await loginAs(baseUrl, 'superadmin', 'SuperAdmin#2026');
    assert.equal(admin.status, 200);
    assert.equal(admin.body.user.role, 'SUPERADMIN');

    const listRes = await fetch(`${baseUrl}/api/admin/users`, {
      headers: { Authorization: `Bearer ${admin.body.token}` }
    });
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.users.length, 5);
    assert.equal(listBody.users[0].passwordHash, undefined);
    assert.equal(listBody.users[0].salt, undefined);

    const createRes = await fetch(`${baseUrl}/api/admin/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${admin.body.token}`
      },
      body: JSON.stringify({
        login: 'alisher.usta',
        password: 'NewUser#2026',
        role: 'USTA',
        fullName: 'Usta Alisher',
        phone: '+998 90 111 22 33'
      })
    });
    assert.equal(createRes.status, 201);

    const createdLogin = await loginAs(baseUrl, 'alisher.usta', 'NewUser#2026');
    assert.equal(createdLogin.status, 200);

    const toggleRes = await fetch(`${baseUrl}/api/admin/users/alisher.usta/toggle`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${admin.body.token}` }
    });
    assert.equal(toggleRes.status, 200);

    const disabledLogin = await loginAs(baseUrl, 'alisher.usta', 'NewUser#2026');
    assert.equal(disabledLogin.status, 403);
    assert.equal(disabledLogin.body.code, 'ERR_ACCOUNT_DISABLED');

    // Majburiyatlar taqsimoti (SoD): SuperAdmin ham mijoz o'rniga smetani tasdiqlay olmaydi
    const adminSod = await fetch(`${baseUrl}/api/orders/ORD-101/decision`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${admin.body.token}`
      },
      body: JSON.stringify({ decision: 'APPROVE', version: 2 })
    });
    assert.equal(adminSod.status, 403);
    assert.equal((await adminSod.json()).code, 'ERR_FORBIDDEN_SOD');
  });
});
