/**
 * P11 — Neon Postgres Serverless Storage Adapter (@neondatabase/serverless)
 * Lazy initialization: builds never fail when DATABASE_URL is not yet set.
 */
'use strict';

const { getInitialOrders, getDefaultSettings } = require('../../data/seedOrders');
const SecurityPolicy = require('../security/securityPolicy');

function createPostgresStore({ connectionString, sqlClient } = {}) {
  let _sql = sqlClient || null;
  let _initPromise = null;

  function getSql() {
    if (_sql) return _sql;
    if (!connectionString) {
      throw new Error('DATABASE_URL yoki POSTGRES_URL muhit o‘zgaruvchisi topilmadi.');
    }
    const { neon } = require('@neondatabase/serverless');
    _sql = neon(connectionString);
    return _sql;
  }

  async function ensureInitialized() {
    if (_initPromise) return _initPromise;
    _initPromise = (async () => {
      const sql = getSql();
      await sql`
        CREATE TABLE IF NOT EXISTS p11_orders (
          id TEXT PRIMARY KEY,
          position INTEGER NOT NULL,
          data JSONB NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS p11_users (
          login TEXT PRIMARY KEY,
          position INTEGER NOT NULL,
          data JSONB NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS p11_security_events (
          id BIGSERIAL PRIMARY KEY,
          at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          type TEXT NOT NULL,
          actor TEXT NOT NULL,
          detail TEXT NOT NULL
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS p11_settings (
          key TEXT PRIMARY KEY,
          data JSONB NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;

      const orderCountRows = await sql`SELECT COUNT(*)::int AS cnt FROM p11_orders`;
      if ((orderCountRows[0]?.cnt || 0) === 0) {
        const initialOrders = getInitialOrders();
        for (let i = 0; i < initialOrders.length; i += 1) {
          const ord = initialOrders[i];
          await sql`
            INSERT INTO p11_orders (id, position, data)
            VALUES (${ord.id}, ${i}, ${JSON.stringify(ord)}::jsonb)
            ON CONFLICT (id) DO NOTHING
          `;
        }
      }

      const userCountRows = await sql`SELECT COUNT(*)::int AS cnt FROM p11_users`;
      if ((userCountRows[0]?.cnt || 0) === 0) {
        const initialUsers = SecurityPolicy.getDefaultAccounts();
        for (let i = 0; i < initialUsers.length; i += 1) {
          const usr = initialUsers[i];
          await sql`
            INSERT INTO p11_users (login, position, data)
            VALUES (${usr.login}, ${i}, ${JSON.stringify(usr)}::jsonb)
            ON CONFLICT (login) DO NOTHING
          `;
        }
      }
    })().catch((err) => {
      _initPromise = null;
      throw err;
    });
    return _initPromise;
  }

  async function loadOrders() {
    await ensureInitialized();
    const sql = getSql();
    const rows = await sql`SELECT data FROM p11_orders ORDER BY position ASC`;
    return rows.map((r) => (typeof r.data === 'string' ? JSON.parse(r.data) : r.data));
  }

  async function saveOrders(orders) {
    await ensureInitialized();
    const sql = getSql();
    for (let i = 0; i < orders.length; i += 1) {
      const ord = orders[i];
      await sql`
        INSERT INTO p11_orders (id, position, data, updated_at)
        VALUES (${ord.id}, ${i}, ${JSON.stringify(ord)}::jsonb, NOW())
        ON CONFLICT (id) DO UPDATE
        SET position = EXCLUDED.position, data = EXCLUDED.data, updated_at = NOW()
      `;
    }
    const ids = orders.map((o) => o.id);
    if (ids.length > 0) {
      await sql`DELETE FROM p11_orders WHERE NOT (id = ANY(${ids}))`;
    } else {
      await sql`DELETE FROM p11_orders`;
    }
  }

  async function loadUsers() {
    await ensureInitialized();
    const sql = getSql();
    const rows = await sql`SELECT data FROM p11_users ORDER BY position ASC`;
    return rows.map((r) => (typeof r.data === 'string' ? JSON.parse(r.data) : r.data));
  }

  async function saveUsers(users) {
    await ensureInitialized();
    const sql = getSql();
    for (let i = 0; i < users.length; i += 1) {
      const usr = users[i];
      await sql`
        INSERT INTO p11_users (login, position, data, updated_at)
        VALUES (${usr.login}, ${i}, ${JSON.stringify(usr)}::jsonb, NOW())
        ON CONFLICT (login) DO UPDATE
        SET position = EXCLUDED.position, data = EXCLUDED.data, updated_at = NOW()
      `;
    }
    const logins = users.map((u) => u.login);
    if (logins.length > 0) {
      await sql`DELETE FROM p11_users WHERE NOT (login = ANY(${logins}))`;
    }
  }

  async function resetOrders(resetUsersToo = false) {
    await ensureInitialized();
    const freshOrders = JSON.parse(JSON.stringify(getInitialOrders()));
    await saveOrders(freshOrders);
    let freshUsers;
    if (resetUsersToo) {
      freshUsers = SecurityPolicy.getDefaultAccounts();
      await saveUsers(freshUsers);
    } else {
      freshUsers = await loadUsers();
    }
    return { orders: freshOrders, users: freshUsers };
  }

  async function appendSecurityEvent(ev) {
    try {
      await ensureInitialized();
      const sql = getSql();
      await sql`
        INSERT INTO p11_security_events (at, type, actor, detail)
        VALUES (${ev.at}, ${ev.type}, ${ev.actor}, ${ev.detail})
      `;
    } catch {
      // Non-fatal: in-memory securityEvents ring buffer still retains recent events
    }
  }

  async function loadSecurityEvents(limit = 40) {
    await ensureInitialized();
    const sql = getSql();
    const rows = await sql`
      SELECT at, type, actor, detail
      FROM p11_security_events
      ORDER BY id DESC
      LIMIT ${limit}
    `;
    return rows.map((r) => ({
      at: r.at instanceof Date ? r.at.toISOString() : String(r.at),
      type: r.type,
      actor: r.actor,
      detail: r.detail
    }));
  }

  async function loadSettings() {
    await ensureInitialized();
    const sql = getSql();
    const rows = await sql`SELECT data FROM p11_settings WHERE key = 'site_contact' LIMIT 1`;
    if (!rows.length) {
      const defaults = getDefaultSettings();
      await sql`
        INSERT INTO p11_settings (key, data, updated_at)
        VALUES ('site_contact', ${JSON.stringify(defaults)}::jsonb, NOW())
        ON CONFLICT (key) DO NOTHING
      `;
      return defaults;
    }
    const raw = typeof rows[0].data === 'string' ? JSON.parse(rows[0].data) : rows[0].data;
    return { ...getDefaultSettings(), ...raw };
  }

  async function saveSettings(settings) {
    await ensureInitialized();
    const sql = getSql();
    const merged = { ...getDefaultSettings(), ...settings };
    await sql`
      INSERT INTO p11_settings (key, data, updated_at)
      VALUES ('site_contact', ${JSON.stringify(merged)}::jsonb, NOW())
      ON CONFLICT (key) DO UPDATE
      SET data = EXCLUDED.data, updated_at = NOW()
    `;
    return merged;
  }

  return {
    mode: 'neon-postgres',
    ensureInitialized,
    loadOrders,
    saveOrders,
    loadUsers,
    saveUsers,
    loadSettings,
    saveSettings,
    resetOrders,
    appendSecurityEvent,
    loadSecurityEvents
  };
}

module.exports = { createPostgresStore };
