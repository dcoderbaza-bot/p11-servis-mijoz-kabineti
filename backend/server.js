/**
 * P11 — TechFix Servis Kabineti (v1.5.0 Luxury Cyber-Hardened Edition)
 * Zero-dependency Node.js REST API Backend + RBAC Auth + Security Headers
 */
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { URL } = require('node:url');

const EstimatePolicy = require('../src/domain/estimatePolicy');
const SecurityPolicy = require('../src/security/securityPolicy');
const { createPostgresStore } = require('../src/db/postgresStore');
const { getInitialOrders, getDefaultSettings } = require('../data/seedOrders');

const ROOT_DIR = path.resolve(__dirname, '..');
const RUNTIME_DB_PATH = path.join(ROOT_DIR, 'data', 'runtime-db.json');
const MAX_BODY_BYTES = 32_768; // 32 KB DoS himoyasi
const API_RATE_LIMIT_MAX = 120;
const API_RATE_WINDOW_MS = 60_000;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};

const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' https://telegram.org; frame-src https://oauth.telegram.org; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https://t.me https://*.telegram.org https://*.telesco.pe; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
};

function createStore(options = {}) {
  const pgUrl = options.postgresUrl || (!options.inMemory ? (process.env.DATABASE_URL || process.env.POSTGRES_URL) : '');
  if (pgUrl || options.sqlClient) {
    return createPostgresStore({ connectionString: pgUrl, sqlClient: options.sqlClient });
  }

  const inMemory = Boolean(options.inMemory);
  let memoryState = null;

  function loadState() {
    if (inMemory) {
      if (!memoryState) {
        memoryState = {
          orders: JSON.parse(JSON.stringify(getInitialOrders())),
          users: SecurityPolicy.getDefaultAccounts(),
          settings: getDefaultSettings()
        };
      }
      return memoryState;
    }
    if (!fs.existsSync(RUNTIME_DB_PATH)) {
      const initial = {
        orders: getInitialOrders(),
        users: SecurityPolicy.getDefaultAccounts(),
        settings: getDefaultSettings()
      };
      fs.mkdirSync(path.dirname(RUNTIME_DB_PATH), { recursive: true });
      fs.writeFileSync(RUNTIME_DB_PATH, JSON.stringify(initial, null, 2), 'utf8');
      return initial;
    }
    const raw = JSON.parse(fs.readFileSync(RUNTIME_DB_PATH, 'utf8'));
    if (Array.isArray(raw)) {
      return { orders: raw, users: SecurityPolicy.getDefaultAccounts(), settings: getDefaultSettings() };
    }
    return {
      orders: Array.isArray(raw.orders) ? raw.orders : getInitialOrders(),
      users: Array.isArray(raw.users) ? raw.users : SecurityPolicy.getDefaultAccounts(),
      settings: raw.settings ? { ...getDefaultSettings(), ...raw.settings } : getDefaultSettings()
    };
  }

  function saveState(state) {
    if (inMemory) {
      memoryState = state;
      return;
    }
    fs.mkdirSync(path.dirname(RUNTIME_DB_PATH), { recursive: true });
    fs.writeFileSync(RUNTIME_DB_PATH, JSON.stringify(state, null, 2), 'utf8');
  }

  async function loadOrders() {
    return loadState().orders;
  }

  async function saveOrders(orders) {
    const state = loadState();
    state.orders = orders;
    saveState(state);
  }

  async function loadUsers() {
    return loadState().users;
  }

  async function saveUsers(users) {
    const state = loadState();
    state.users = users;
    saveState(state);
  }

  async function resetOrders(resetUsersToo = false) {
    const state = loadState();
    state.orders = JSON.parse(JSON.stringify(getInitialOrders()));
    if (resetUsersToo) {
      state.users = SecurityPolicy.getDefaultAccounts();
    }
    saveState(state);
    return state;
  }

  async function loadSettings() {
    return { ...getDefaultSettings(), ...(loadState().settings || {}) };
  }

  async function saveSettings(nextSettings) {
    const state = loadState();
    state.settings = { ...getDefaultSettings(), ...nextSettings };
    saveState(state);
    return state.settings;
  }

  return {
    mode: inMemory ? 'in-memory' : 'file-json',
    loadOrders,
    saveOrders,
    loadUsers,
    saveUsers,
    loadSettings,
    saveSettings,
    resetOrders
  };
}

function deriveFallbackSecret() {
  if (process.env.VERCEL || process.env.VERCEL_ENV) {
    const seed = [
      process.env.VERCEL_PROJECT_ID || 'p11-techfix',
      process.env.VERCEL_ORG_ID || 'dcoderbaza',
      process.env.VERCEL_ENV || 'production',
      'p11-hmac-v120'
    ].join(':');
    return crypto.createHash('sha256').update(seed).digest('hex');
  }
  return crypto.randomBytes(32).toString('hex');
}

function createTokenManager(secret) {
  const signingSecret = secret || process.env.P11_AUTH_SECRET || deriveFallbackSecret();
  const revokedJtis = new Set();

  function sign(user) {
    const payload = {
      sub: user.login,
      role: user.role,
      fullName: user.fullName,
      title: user.title,
      phone: user.phone,
      jti: crypto.randomBytes(12).toString('hex'),
      exp: Date.now() + SecurityPolicy.SESSION_TTL_MS
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto.createHmac('sha256', signingSecret).update(encoded).digest('base64url');
    return `${encoded}.${sig}`;
  }

  function verify(token) {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    const expectedSig = crypto.createHmac('sha256', signingSecret).update(encoded).digest('base64url');
    const bufA = Buffer.from(sig);
    const bufB = Buffer.from(expectedSig);
    if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
      return null;
    }
    try {
      const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
      if (!payload || !payload.exp || payload.exp < Date.now()) return null;
      if (revokedJtis.has(payload.jti)) return null;
      return {
        login: payload.sub,
        role: payload.role,
        fullName: payload.fullName,
        title: payload.title,
        phone: payload.phone,
        jti: payload.jti,
        exp: payload.exp
      };
    } catch {
      return null;
    }
  }

  function revoke(jti) {
    if (jti) revokedJtis.add(jti);
  }

  return { sign, verify, revoke };
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of String(cookieHeader).split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      out[k] = decodeURIComponent(v);
    }
  }
  return out;
}

function extractAuthToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies.p11_session || null;
}

function sendJson(res, statusCode, data, extraHeaders = {}) {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    ...extraHeaders
  });
  res.end(body);
}

function readJsonBody(req) {
  if (req.body !== undefined && req.body !== null) {
    if (Buffer.isBuffer(req.body)) {
      if (req.body.length > MAX_BODY_BYTES) {
        const err = new Error("So'rov hajmi ruxsat etilgan 32 KB chegaradan oshdi.");
        err.statusCode = 413;
        return Promise.reject(err);
      }
      const text = req.body.toString('utf8').trim();
      if (!text) return Promise.resolve({});
      try {
        return Promise.resolve(SecurityPolicy.sanitizeObject(JSON.parse(text)));
      } catch {
        const err = new Error("Noto'g'ri JSON formati yuborildi.");
        err.statusCode = 400;
        return Promise.reject(err);
      }
    }
    if (typeof req.body === 'string') {
      if (Buffer.byteLength(req.body, 'utf8') > MAX_BODY_BYTES) {
        const err = new Error("So'rov hajmi ruxsat etilgan 32 KB chegaradan oshdi.");
        err.statusCode = 413;
        return Promise.reject(err);
      }
      if (!req.body.trim()) return Promise.resolve({});
      try {
        return Promise.resolve(SecurityPolicy.sanitizeObject(JSON.parse(req.body)));
      } catch {
        const err = new Error("Noto'g'ri JSON formati yuborildi.");
        err.statusCode = 400;
        return Promise.reject(err);
      }
    }
    if (typeof req.body === 'object') {
      return Promise.resolve(SecurityPolicy.sanitizeObject(req.body));
    }
  }

  return new Promise((resolve, reject) => {
    let raw = '';
    let aborted = false;
    req.on('data', (chunk) => {
      if (aborted) return;
      raw += chunk;
      if (Buffer.byteLength(raw, 'utf8') > MAX_BODY_BYTES) {
        aborted = true;
        const err = new Error("So'rov hajmi ruxsat etilgan 32 KB chegaradan oshdi.");
        err.statusCode = 413;
        reject(err);
      }
    });
    req.on('end', () => {
      if (aborted) return;
      if (!raw.trim()) return resolve({});
      try {
        const parsed = JSON.parse(raw);
        resolve(SecurityPolicy.sanitizeObject(parsed));
      } catch {
        const err = new Error("Noto'g'ri JSON formati yuborildi.");
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function enrichOrder(order) {
  const copy = JSON.parse(JSON.stringify(order));
  if (copy.estimates && copy.estimates.length >= 2) {
    const prev = copy.estimates[copy.estimates.length - 2];
    const curr = copy.estimates[copy.estimates.length - 1];
    copy.latestComparison = EstimatePolicy.compareEstimates(prev, curr);
  } else {
    copy.latestComparison = null;
  }
  return copy;
}

function createRequestHandler(options = {}) {
  const store = createStore(options);
  const tokens = createTokenManager(options.authSecret);
  const loginGuard = SecurityPolicy.createLoginGuard();
  const ipBuckets = new Map();
  const securityEvents = [];

  function logSecurityEvent(type, actor, detail) {
    const ev = {
      at: new Date().toISOString(),
      type,
      actor: actor || 'ANONIM',
      detail
    };
    securityEvents.unshift(ev);
    if (securityEvents.length > 40) securityEvents.length = 40;
    if (typeof store.appendSecurityEvent === 'function') {
      void store.appendSecurityEvent(ev);
    }
  }

  function checkApiRateLimit(ip) {
    const now = Date.now();
    const rec = ipBuckets.get(ip);
    if (!rec || now - rec.windowStart > API_RATE_WINDOW_MS) {
      ipBuckets.set(ip, { count: 1, windowStart: now });
      return true;
    }
    rec.count += 1;
    return rec.count <= API_RATE_LIMIT_MAX;
  }

  return async function handleRequest(req, res) {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        ...SECURITY_HEADERS,
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization'
      });
      return res.end();
    }

    const forwardedFor = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    const clientIp = forwardedFor || req.socket?.remoteAddress || '127.0.0.1';
    const isHttps = String(req.headers['x-forwarded-proto'] || '').includes('https');
    const secureAttr = isHttps ? '; Secure' : '';
    const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = parsedUrl.pathname;

    try {
      if (pathname.startsWith('/api/') && !checkApiRateLimit(clientIp)) {
        logSecurityEvent('RATE_LIMIT_429', clientIp, 'API so‘rovlar limiti oshib ketdi');
        return sendJson(res, 429, {
          accepted: false,
          code: 'ERR_API_RATE_LIMIT',
          message: "So'rovlar soni me'yordan oshdi. Birozdan so'ng urinib ko'ring."
        });
      }

      // 1. Health check (Ochiq monitoring nuqtasi)
      if (pathname === '/api/health' && req.method === 'GET') {
        return sendJson(res, 200, {
          status: 'ok',
          projectCode: 'P11',
          version: '1.5.0',
          roles: ['SUPERADMIN', 'USTA', 'MIJOZ'],
          runtime: process.env.VERCEL ? 'vercel-serverless' : 'node-http',
          storage: store.mode,
          security: ['HMAC-SHA256', 'Salted-SHA256', 'RBAC-3Role', 'IDOR-Guard', 'CSP', 'RateLimit'],
          timestamp: new Date().toISOString()
        });
      }

      // 1.5 Ochiq sayt bog'lanish va manzil sozlamalari: GET /api/settings
      if (pathname === '/api/settings' && req.method === 'GET') {
        const settings = typeof store.loadSettings === 'function' ? await store.loadSettings() : getDefaultSettings();
        const tgBotUsername = String(options.telegramBotUsername || process.env.TELEGRAM_BOT_USERNAME || '').replace(/^@+/, '').trim();
        const tgBotToken = String(options.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN || '').trim();
        const tgBotId = tgBotToken.includes(':') ? tgBotToken.split(':')[0].replace(/\D+/g, '') : '';
        return sendJson(res, 200, {
          accepted: true,
          settings,
          telegramOAuth: {
            enabled: Boolean(tgBotUsername && tgBotToken && tgBotId),
            botUsername: tgBotUsername,
            botId: tgBotId
          }
        });
      }

      // 2. Autentifikatsiya: POST /api/auth/login
      if (pathname === '/api/auth/login' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const usersList = await store.loadUsers();
        const result = await SecurityPolicy.verifyCredentials(
          body.login,
          body.password,
          loginGuard,
          clientIp,
          usersList
        );
        if (!result.accepted) {
          logSecurityEvent(result.code, body.login || clientIp, result.message);
          return sendJson(res, result.status, result);
        }
        const token = tokens.sign(result.user);
        logSecurityEvent('AUTH_SUCCESS', result.user.login, `${result.user.role} tizimga kirdi`);
        const cookie = `p11_session=${encodeURIComponent(token)}; HttpOnly; Path=/; Max-Age=7200; SameSite=Strict${secureAttr}`;
        return sendJson(
          res,
          200,
          {
            accepted: true,
            code: 'AUTH_SUCCESS',
            message: result.message,
            token,
            user: result.user
          },
          { 'Set-Cookie': cookie }
        );
      }

      // 2.1 Mijoz mustaqil ro'yxatdan o'tishi: POST /api/auth/register (Faqat MIJOZ roli)
      if (pathname === '/api/auth/register' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const users = await store.loadUsers();
        const created = await SecurityPolicy.createAccountRecord(
          {
            login: body.login,
            password: body.password,
            role: 'MIJOZ',
            fullName: body.fullName,
            phone: body.phone,
            title: 'Mijoz (Onlayn kabinet)'
          },
          users
        );
        if (!created.accepted) {
          logSecurityEvent(created.code, body.login || clientIp, created.message);
          return sendJson(res, created.status, created);
        }
        users.push(created.account);
        await store.saveUsers(users);
        const publicUser = SecurityPolicy.toPublicUser(created.account);
        const token = tokens.sign(publicUser);
        logSecurityEvent('AUTH_REGISTER', publicUser.login, `Yangi mijoz ro'yxatdan o'tdi: ${publicUser.fullName}`);
        const cookie = `p11_session=${encodeURIComponent(token)}; HttpOnly; Path=/; Max-Age=7200; SameSite=Strict${secureAttr}`;
        return sendJson(
          res,
          201,
          {
            accepted: true,
            code: 'AUTH_REGISTERED',
            message: `Xush kelibsiz, ${publicUser.fullName}! Hisobingiz yaratildi.`,
            token,
            user: publicUser
          },
          { 'Set-Cookie': cookie }
        );
      }

      // 2.2 Telegram orqali real OAuth / tezkor kirish: POST /api/auth/telegram (Faqat MIJOZ roli)
      if (pathname === '/api/auth/telegram' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const botToken = String(options.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN || '').trim();
        let verifiedOfficial = false;

        if (botToken) {
          const providedHash = String(body.hash || '').trim().toLowerCase();
          const authDate = Number(body.auth_date || 0);
          if (!providedHash || !body.id || !authDate) {
            return sendJson(res, 400, {
              accepted: false,
              code: 'ERR_TG_OAUTH_REQUIRED',
              message: 'Rasmiy Telegram tugmasi orqali tasdiqlash talab etiladi.'
            });
          }
          if (Math.abs(Math.floor(Date.now() / 1000) - authDate) > 86400) {
            logSecurityEvent('ERR_TG_EXPIRED', clientIp, 'Telegram auth_date muddati tugagan');
            return sendJson(res, 401, {
              accepted: false,
              code: 'ERR_TG_EXPIRED',
              message: 'Telegram tasdiqlash muddati tugagan. Qaytadan kirib ko‘ring.'
            });
          }
          const allowedTgFields = ['auth_date', 'first_name', 'id', 'last_name', 'photo_url', 'username'];
          const checkFields = allowedTgFields
            .filter((k) => body[k] !== undefined && body[k] !== null && body[k] !== '')
            .sort()
            .map((k) => `${k}=${body[k]}`)
            .join('\n');
          const secretKey = crypto.createHash('sha256').update(botToken, 'utf8').digest();
          const expectedHash = crypto.createHmac('sha256', secretKey).update(checkFields, 'utf8').digest('hex');
          const hashOk =
            /^[0-9a-f]{64}$/.test(providedHash) &&
            crypto.timingSafeEqual(Buffer.from(expectedHash, 'hex'), Buffer.from(providedHash, 'hex'));
          if (!hashOk) {
            logSecurityEvent('ERR_TG_HASH', clientIp, 'Telegram HMAC-SHA256 imzosi tasdiqlanmadi');
            return sendJson(res, 401, {
              accepted: false,
              code: 'ERR_TG_SIGNATURE',
              message: 'Telegram avtorizatsiya imzosi haqiqiy emas.'
            });
          }
          verifiedOfficial = true;
        }

        const rawHandle = String(body.username || '')
          .trim()
          .replace(/^@+/, '')
          .toLowerCase()
          .replace(/[^a-z0-9_]/g, '');
        const cleanTgId = String(body.id || '').replace(/\D+/g, '');

        if (!verifiedOfficial && !/^[a-z0-9_]{3,26}$/.test(rawHandle)) {
          return sendJson(res, 400, {
            accepted: false,
            code: 'ERR_INVALID_TG_USERNAME',
            message: 'Telegram @username kamida 3 ta harf/raqamdan iborat bo‘lishi kerak (masalan: @dilshod_uz).'
          });
        }

        const tgLogin =
          rawHandle.length >= 3 ? `tg_${rawHandle.slice(0, 26)}` : `tg_id_${cleanTgId.slice(0, 20)}`;
        const tgDisplayName = [body.first_name, body.last_name]
          .filter(Boolean)
          .map((s) => SecurityPolicy.sanitizeText(s, 40))
          .join(' ')
          .trim();
        const fullName =
          tgDisplayName ||
          SecurityPolicy.sanitizeText(body.fullName, 80) ||
          (rawHandle ? `@${rawHandle}` : `Telegram Mijoz #${cleanTgId.slice(-4)}`);
        const phone = SecurityPolicy.sanitizeText(body.phone, 28) || '+998 90 000 00 00';
        const users = await store.loadUsers();
        let account = users.find((u) => u.login === tgLogin);
        let isNewUser = false;

        if (account) {
          if (account.active === false) {
            logSecurityEvent('ERR_ACCOUNT_DISABLED', tgLogin, 'Bloklangan Telegram hisobiga kirish urinishi');
            return sendJson(res, 403, {
              accepted: false,
              code: 'ERR_ACCOUNT_DISABLED',
              message: 'Ushbu hisob SuperAdmin tomonidan vaqtincha bloklangan.'
            });
          }
          if (fullName.length >= 2) account.fullName = fullName;
          if (body.phone && phone.length >= 7) account.phone = phone;
          await store.saveUsers(users);
        } else {
          const randomSecret = crypto.randomBytes(18).toString('hex');
          const created = await SecurityPolicy.createAccountRecord(
            {
              login: tgLogin,
              password: randomSecret,
              role: 'MIJOZ',
              fullName,
              phone,
              title: rawHandle ? `Telegram Mijoz (@${rawHandle})` : `Telegram Mijoz (ID ${cleanTgId})`
            },
            users
          );
          if (!created.accepted) {
            return sendJson(res, created.status, created);
          }
          account = created.account;
          users.push(account);
          await store.saveUsers(users);
          isNewUser = true;
        }

        const publicUser = SecurityPolicy.toPublicUser(account);
        const token = tokens.sign(publicUser);
        logSecurityEvent(
          verifiedOfficial
            ? isNewUser
              ? 'AUTH_TELEGRAM_OAUTH_NEW'
              : 'AUTH_TELEGRAM_OAUTH'
            : isNewUser
            ? 'AUTH_TELEGRAM_REGISTER'
            : 'AUTH_TELEGRAM_LOGIN',
          publicUser.login,
          `Telegram ${verifiedOfficial ? 'rasmiy OAuth' : 'tezkor'} kirish (${rawHandle ? '@' + rawHandle : 'ID ' + cleanTgId})`
        );
        const cookie = `p11_session=${encodeURIComponent(token)}; HttpOnly; Path=/; Max-Age=7200; SameSite=Strict${secureAttr}`;
        return sendJson(
          res,
          200,
          {
            accepted: true,
            code: 'AUTH_TELEGRAM_SUCCESS',
            verifiedOfficial,
            isNewUser,
            message: `Telegram (${fullName}) orqali muvaffaqiyatli kirdingiz!`,
            token,
            user: publicUser
          },
          { 'Set-Cookie': cookie }
        );
      }

      // Joriy sessiyani tekshirish
      const rawToken = extractAuthToken(req);
      const currentUser = tokens.verify(rawToken);

      if (pathname === '/api/auth/me' && req.method === 'GET') {
        if (!currentUser) {
          return sendJson(res, 401, {
            accepted: false,
            code: 'ERR_UNAUTHORIZED',
            message: 'Faol sessiya topilmadi.'
          });
        }
        return sendJson(res, 200, { accepted: true, user: currentUser });
      }

      if (pathname === '/api/auth/logout' && req.method === 'POST') {
        if (currentUser) {
          tokens.revoke(currentUser.jti);
          logSecurityEvent('AUTH_LOGOUT', currentUser.login, 'Sessiya yakunlandi');
        }
        return sendJson(
          res,
          200,
          { accepted: true, message: 'Tizimdan muvaffaqiyatli chiqildi.' },
          { 'Set-Cookie': `p11_session=; HttpOnly; Path=/; Max-Age=0; SameSite=Strict${secureAttr}` }
        );
      }

      if (pathname === '/api/security/audit' && req.method === 'GET') {
        if (!currentUser) {
          return sendJson(res, 401, { accepted: false, code: 'ERR_UNAUTHORIZED', message: 'Kirish talab etiladi.' });
        }
        const sourceEvents =
          typeof store.loadSecurityEvents === 'function'
            ? await store.loadSecurityEvents(40)
            : securityEvents;
        const events =
          currentUser.role === 'SUPERADMIN'
            ? sourceEvents.slice(0, 40)
            : currentUser.role === 'USTA'
              ? sourceEvents.slice(0, 15)
              : sourceEvents.filter((e) => e.actor === currentUser.login).slice(0, 8);
        return sendJson(res, 200, {
          accepted: true,
          activeLocks: loginGuard.activeLockCount(),
          protections: [
            'Salted SHA-256 parol xeshlash + Constant-Time solishtirish',
            'HMAC-SHA256 imzolangan sessiya tokeni + HttpOnly SameSite=Strict cookie',
            '3-Rolli RBAC (SuperAdmin / Usta / Mijoz) + Separation of Duties',
            'IDOR himoyasi (Mijoz faqat o‘z buyurtmasini ko‘ra oladi)',
            'Brute-Force qalqoni (5 xato urinish -> 60s blokirovka) + IP Rate-Limit',
            'Strict CSP (script-src self) + XSS escapeHtml + Prototype Pollution filtri'
          ],
          events
        });
      }

      // 2.5 SUPERADMIN Boshqaruv API'lari (/api/admin/*)
      if (pathname === '/api/admin/settings' && (req.method === 'POST' || req.method === 'PUT')) {
        const perm = SecurityPolicy.authorizeAction(currentUser, 'MANAGE_USERS');
        if (!perm.allowed) {
          logSecurityEvent(perm.code, currentUser?.login, `${req.method} /api/admin/settings rad etildi`);
          return sendJson(res, perm.status, { accepted: false, code: perm.code, message: perm.message });
        }
        const body = await readJsonBody(req);
        const current = typeof store.loadSettings === 'function' ? await store.loadSettings() : getDefaultSettings();

        const phone = SecurityPolicy.sanitizeText(body.phone ?? current.phone, 32) || current.phone;
        const rawTg = SecurityPolicy.sanitizeText(body.telegram ?? current.telegram, 90) || current.telegram;
        const rawIg = SecurityPolicy.sanitizeText(body.instagram ?? current.instagram, 90) || current.instagram;
        const address = SecurityPolicy.sanitizeText(body.address ?? current.address, 140) || current.address;
        const landmark = SecurityPolicy.sanitizeText(body.landmark ?? current.landmark, 100) || current.landmark;
        const workHours = SecurityPolicy.sanitizeText(body.workHours ?? current.workHours, 80) || current.workHours;
        const rawMap = SecurityPolicy.sanitizeText(body.mapUrl ?? current.mapUrl, 220) || current.mapUrl;

        const tgHandle = rawTg
          .replace(/^https?:\/\/(www\.)?t\.me\//i, '')
          .replace(/^@+/, '')
          .replace(/[^a-zA-Z0-9_]/g, '');
        const telegram = tgHandle ? `@${tgHandle}` : current.telegram;
        const telegramUrl = tgHandle ? `https://t.me/${tgHandle}` : current.telegramUrl;

        const igHandle = rawIg
          .replace(/^https?:\/\/(www\.)?instagram\.com\//i, '')
          .replace(/\/+$/, '')
          .replace(/^@+/, '')
          .replace(/[^a-zA-Z0-9._]/g, '');
        const instagram = igHandle ? `@${igHandle}` : current.instagram;
        const instagramUrl = igHandle ? `https://instagram.com/${igHandle}` : current.instagramUrl;

        const mapUrl = /^https?:\/\//i.test(rawMap) ? rawMap : current.mapUrl;

        const nextSettings = {
          phone,
          telegram,
          telegramUrl,
          instagram,
          instagramUrl,
          address,
          landmark,
          workHours,
          mapUrl
        };
        const saved = typeof store.saveSettings === 'function' ? await store.saveSettings(nextSettings) : nextSettings;
        logSecurityEvent('ADMIN_SETTINGS_UPDATED', currentUser.login, `Aloqa va manzil yangilandi: ${phone}, ${telegram}, ${instagram}`);
        return sendJson(res, 200, {
          accepted: true,
          code: 'SETTINGS_UPDATED',
          message: 'Sayt bog‘lanish ma’lumotlari va manzil muvaffaqiyatli yangilandi.',
          settings: saved
        });
      }

      if (pathname === '/api/admin/users' && req.method === 'GET') {
        const perm = SecurityPolicy.authorizeAction(currentUser, 'MANAGE_USERS');
        if (!perm.allowed) {
          logSecurityEvent(perm.code, currentUser?.login, 'GET /api/admin/users rad etildi');
          return sendJson(res, perm.status, { accepted: false, code: perm.code, message: perm.message });
        }
        const users = (await store.loadUsers()).map(SecurityPolicy.toPublicUser);
        return sendJson(res, 200, {
          accepted: true,
          users,
          stats: {
            totalUsers: users.length,
            activeUsers: users.filter((u) => u.active).length,
            blockedUsers: users.filter((u) => !u.active).length,
            activeLocks: loginGuard.activeLockCount(),
            securityEventCount: securityEvents.length
          }
        });
      }

      if (pathname === '/api/admin/users' && req.method === 'POST') {
        const perm = SecurityPolicy.authorizeAction(currentUser, 'MANAGE_USERS');
        if (!perm.allowed) {
          logSecurityEvent(perm.code, currentUser?.login, 'POST /api/admin/users rad etildi');
          return sendJson(res, perm.status, { accepted: false, code: perm.code, message: perm.message });
        }
        const body = await readJsonBody(req);
        const users = await store.loadUsers();
        const created = await SecurityPolicy.createAccountRecord(body, users);
        if (!created.accepted) {
          return sendJson(res, created.status, created);
        }
        users.push(created.account);
        await store.saveUsers(users);
        logSecurityEvent('ADMIN_USER_CREATED', currentUser.login, `Yangi ${created.account.role} hisobi yaratildi: ${created.account.login}`);
        return sendJson(res, 201, {
          accepted: true,
          code: 'USER_CREATED',
          message: `Yangi ${created.account.role} hisobi («${created.account.login}») muvaffaqiyatli yaratildi.`,
          user: SecurityPolicy.toPublicUser(created.account),
          users: users.map(SecurityPolicy.toPublicUser)
        });
      }

      const toggleMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/toggle$/);
      if (toggleMatch && req.method === 'POST') {
        const perm = SecurityPolicy.authorizeAction(currentUser, 'MANAGE_USERS');
        if (!perm.allowed) {
          logSecurityEvent(perm.code, currentUser?.login, `POST ${pathname} rad etildi`);
          return sendJson(res, perm.status, { accepted: false, code: perm.code, message: perm.message });
        }
        const targetLogin = decodeURIComponent(toggleMatch[1]).toLowerCase();
        if (targetLogin === 'superadmin' || targetLogin === currentUser.login) {
          return sendJson(res, 400, {
            accepted: false,
            code: 'ERR_PROTECTED_ACCOUNT',
            message: 'Bosh SuperAdmin hisobini bloklab bo‘lmaydi.'
          });
        }
        const users = await store.loadUsers();
        const target = users.find((u) => u.login === targetLogin);
        if (!target) {
          return sendJson(res, 404, { accepted: false, code: 'ERR_USER_NOT_FOUND', message: 'Foydalanuvchi topilmadi.' });
        }
        target.active = target.active === false;
        await store.saveUsers(users);
        logSecurityEvent(
          'ADMIN_USER_STATUS',
          currentUser.login,
          `${target.login} hisobi ${target.active ? 'faollashtirildi' : 'bloklandi'}`
        );
        return sendJson(res, 200, {
          accepted: true,
          message: `${target.fullName} (${target.login}) ${target.active ? 'faollashtirildi' : 'vaqtincha bloklandi'}.`,
          user: SecurityPolicy.toPublicUser(target),
          users: users.map(SecurityPolicy.toPublicUser)
        });
      }

      if (pathname === '/api/admin/unlock' && req.method === 'POST') {
        const perm = SecurityPolicy.authorizeAction(currentUser, 'UNLOCK_BRUTEFORCE');
        if (!perm.allowed) {
          logSecurityEvent(perm.code, currentUser?.login, 'POST /api/admin/unlock rad etildi');
          return sendJson(res, perm.status, { accepted: false, code: perm.code, message: perm.message });
        }
        const cleared = loginGuard.clearAll();
        ipBuckets.clear();
        logSecurityEvent('ADMIN_UNLOCK_LOCKS', currentUser.login, `Brute-Force va IP cheklovlar tozalandi (${cleared})`);
        return sendJson(res, 200, {
          accepted: true,
          cleared,
          message: 'Barcha Brute-Force va IP rate-limit qulflari tozalandi.'
        });
      }

      // 3. Demo tiklash (USTA buyurtmalarni, SUPERADMIN esa buyurtmalar + foydalanuvchilarni tiklaydi)
      if (pathname === '/api/reset' && req.method === 'POST') {
        if (!currentUser || (currentUser.role !== 'USTA' && currentUser.role !== 'SUPERADMIN')) {
          logSecurityEvent('RBAC_BLOCK', currentUser?.login, 'POST /api/reset rad etildi');
          return sendJson(res, currentUser ? 403 : 401, {
            accepted: false,
            code: currentUser ? 'ERR_FORBIDDEN_ROLE' : 'ERR_UNAUTHORIZED',
            message: 'Demo ma’lumotlarini tiklash faqat Usta yoki SuperAdmin hisobi orqali bajariladi.'
          });
        }
        const freshState = await store.resetOrders(currentUser.role === 'SUPERADMIN');
        logSecurityEvent('DEMO_RESET', currentUser.login, 'Ma’lumotlar boshlang‘ich holatga qaytarildi');
        return sendJson(res, 200, {
          accepted: true,
          message: "Ma'lumotlar dastlabki holatga qaytarildi.",
          orders: freshState.orders.map(enrichOrder),
          users: currentUser.role === 'SUPERADMIN' ? freshState.users.map(SecurityPolicy.toPublicUser) : undefined
        });
      }

      // 4. Buyurtmalar ro'yxati va yangi buyurtma
      if (pathname === '/api/orders' && req.method === 'GET') {
        if (!currentUser) {
          return sendJson(res, 401, {
            accepted: false,
            code: 'ERR_UNAUTHORIZED',
            message: 'Buyurtmalarni ko‘rish uchun tizimga kiring.'
          });
        }
        const query = (parsedUrl.searchParams.get('q') || '').trim().toLowerCase();
        let orders = (await store.loadOrders()).filter((o) => SecurityPolicy.canAccessOrder(currentUser, o));
        if (query) {
          orders = orders.filter(
            (o) =>
              o.id.toLowerCase().includes(query) ||
              o.customerName.toLowerCase().includes(query) ||
              o.customerPhone.toLowerCase().includes(query) ||
              o.deviceModel.toLowerCase().includes(query)
          );
        }
        return sendJson(res, 200, { orders: orders.map(enrichOrder) });
      }

      if (pathname === '/api/orders/request' && req.method === 'POST') {
        if (!currentUser) {
          return sendJson(res, 401, {
            accepted: false,
            code: 'ERR_UNAUTHORIZED',
            message: 'Ariza qoldirish uchun avval tizimga kiring.'
          });
        }
        const body = await readJsonBody(req);
        const deviceType = body.deviceType === 'Noutbuk' ? 'Noutbuk' : 'Smartfon';
        const deviceModel = SecurityPolicy.sanitizeText(body.deviceModel, 90);
        const complaint = SecurityPolicy.sanitizeText(body.complaint, 240);
        const customerPhone = SecurityPolicy.sanitizeText(body.customerPhone || currentUser.phone, 30) || '+998 90 000 00 00';

        if (!deviceModel || !complaint) {
          return sendJson(res, 400, {
            accepted: false,
            code: 'ERR_VALIDATION',
            message: "Qurilma modeli va muammo tavsifi to'ldirilishi shart."
          });
        }

        const orders = await store.loadOrders();
        const nextNum = 101 + orders.length;
        const now = new Date().toISOString();
        const newOrder = {
          id: `ORD-${nextNum}`,
          ownerLogin: currentUser.login,
          customerName: currentUser.fullName,
          customerPhone,
          deviceType,
          deviceModel,
          serialNumber: SecurityPolicy.sanitizeText(body.serialNumber || `ONL-${nextNum}`, 40),
          complaint,
          technicianName: 'Usta Karimov Anvar',
          createdAt: now,
          status: 'REGISTERED',
          statusLabel: EstimatePolicy.ORDER_STATUS_LABELS.REGISTERED,
          agreedVersion: null,
          agreedPrice: null,
          agreedDurationHours: null,
          estimates: [],
          history: [
            {
              at: now,
              actor: 'MIJOZ',
              action: 'ONLAYN_ARIZA',
              detail: `Mijoz onlayn ariza qoldirdi (${deviceModel}): ${complaint}`
            }
          ]
        };

        orders.unshift(newOrder);
        await store.saveOrders(orders);
        logSecurityEvent('ORDER_ONLINE_REQUEST', currentUser.login, `Yangi onlayn ariza: ${newOrder.id} (${deviceModel})`);
        return sendJson(res, 201, {
          accepted: true,
          message: `Arizangiz #${newOrder.id} raqami bilan qabul qilindi!`,
          order: enrichOrder(newOrder)
        });
      }

      if (pathname === '/api/orders' && req.method === 'POST') {
        const perm = SecurityPolicy.authorizeAction(currentUser, 'CREATE_ORDER');
        if (!perm.allowed) {
          logSecurityEvent(perm.code, currentUser?.login, 'POST /api/orders ruxsatsiz urinish');
          return sendJson(res, perm.status, { accepted: false, code: perm.code, message: perm.message });
        }

        const body = await readJsonBody(req);
        const customerName = SecurityPolicy.sanitizeText(body.customerName, 80);
        const customerPhone = SecurityPolicy.sanitizeText(body.customerPhone, 30);
        const deviceType = body.deviceType === 'Noutbuk' ? 'Noutbuk' : 'Smartfon';
        const deviceModel = SecurityPolicy.sanitizeText(body.deviceModel, 90);
        const complaint = SecurityPolicy.sanitizeText(body.complaint, 240);

        if (!customerName || !customerPhone || !deviceModel || !complaint) {
          return sendJson(res, 400, {
            accepted: false,
            code: 'ERR_VALIDATION',
            message: "Mijoz ismi, telefoni, qurilma modeli va shikoyat to'ldirilishi shart."
          });
        }

        const orders = await store.loadOrders();
        const nextNum = 101 + orders.length;
        const now = new Date().toISOString();
        const newOrder = {
          id: `ORD-${nextNum}`,
          ownerLogin: SecurityPolicy.sanitizeText(body.ownerLogin || '', 30).toLowerCase() || null,
          customerName,
          customerPhone,
          deviceType,
          deviceModel,
          serialNumber: SecurityPolicy.sanitizeText(body.serialNumber || `SN-${nextNum}`, 40),
          complaint,
          technicianName: SecurityPolicy.sanitizeText(body.technicianName || currentUser.fullName, 60),
          createdAt: now,
          status: 'REGISTERED',
          statusLabel: EstimatePolicy.ORDER_STATUS_LABELS.REGISTERED,
          agreedVersion: null,
          agreedPrice: null,
          agreedDurationHours: null,
          estimates: [],
          history: [
            {
              at: now,
              actor: 'QABUL_XODIMI',
              action: 'BUYURTMA_OCHILDI',
              detail: `Qurilma qabul qilindi: ${deviceModel}. Shikoyat: ${complaint}`
            }
          ]
        };

        orders.unshift(newOrder);
        await store.saveOrders(orders);
        return sendJson(res, 201, {
          accepted: true,
          message: `Buyurtma ${newOrder.id} ro'yxatga olindi.`,
          order: enrichOrder(newOrder)
        });
      }

      // 5. Bitta buyurtma ustida amallar (/api/orders/:id...)
      const orderMatch = pathname.match(/^\/api\/orders\/([^/]+)(?:\/([^/]+))?$/);
      if (orderMatch) {
        if (!currentUser) {
          return sendJson(res, 401, {
            accepted: false,
            code: 'ERR_UNAUTHORIZED',
            message: 'Tizimga login va parol bilan kiring.'
          });
        }

        const orderId = decodeURIComponent(orderMatch[1]).toUpperCase();
        const subAction = orderMatch[2] || null;
        const orders = await store.loadOrders();
        const order = orders.find((o) => o.id.toUpperCase() === orderId);

        if (!order) {
          return sendJson(res, 404, {
            accepted: false,
            code: 'ERR_NOT_FOUND',
            message: `Buyurtma topilmadi: ${orderId}`
          });
        }

        if (!SecurityPolicy.canAccessOrder(currentUser, order)) {
          logSecurityEvent('IDOR_BLOCK_403', currentUser.login, `${orderId} ga ruxsatsiz kirish to'xtatildi`);
          return sendJson(res, 403, {
            accepted: false,
            code: 'ERR_FORBIDDEN_IDOR',
            message: "IDOR himoyasi (403): Boshqa mijozning buyurtmasiga kirish taqiqlangan."
          });
        }

        if (!subAction && req.method === 'GET') {
          return sendJson(res, 200, { order: enrichOrder(order) });
        }

        if (subAction === 'estimates' && req.method === 'POST') {
          const perm = SecurityPolicy.authorizeAction(currentUser, 'CREATE_ESTIMATE', order);
          if (!perm.allowed) {
            logSecurityEvent(perm.code, currentUser.login, `${orderId}/estimates rad etildi`);
            return sendJson(res, perm.status, { accepted: false, code: perm.code, message: perm.message });
          }
          const body = await readJsonBody(req);
          const result = EstimatePolicy.createEstimateVersion(order, {
            ...body,
            technicianName: currentUser.fullName
          });
          if (!result.accepted) {
            return sendJson(res, 400, result);
          }
          await store.saveOrders(orders);
          return sendJson(res, 201, { ...result, order: enrichOrder(order) });
        }

        if (subAction === 'decision' && req.method === 'POST') {
          const perm = SecurityPolicy.authorizeAction(currentUser, 'CUSTOMER_DECISION', order);
          if (!perm.allowed) {
            logSecurityEvent(perm.code, currentUser.login, `${orderId}/decision rad etildi`);
            return sendJson(res, perm.status, { accepted: false, code: perm.code, message: perm.message });
          }
          const body = await readJsonBody(req);
          const result = EstimatePolicy.evaluateCustomerDecision(order, body);
          if (result.accepted || result.decisionRecorded) {
            await store.saveOrders(orders);
            return sendJson(res, 200, { ...result, order: enrichOrder(order) });
          }
          const status = result.code === 'ERR_REASON_REQUIRED' ? 400 : 409;
          return sendJson(res, status, { ...result, order: enrichOrder(order) });
        }

        if (subAction === 'followup' && req.method === 'POST') {
          const perm = SecurityPolicy.authorizeAction(currentUser, 'CUSTOMER_FOLLOWUP', order);
          if (!perm.allowed) {
            logSecurityEvent(perm.code, currentUser.login, `${orderId}/followup rad etildi`);
            return sendJson(res, perm.status, { accepted: false, code: perm.code, message: perm.message });
          }
          const body = await readJsonBody(req);
          const result = EstimatePolicy.applyFollowUpAction(order, body.actionId);
          if (!result.accepted) {
            return sendJson(res, 400, result);
          }
          await store.saveOrders(orders);
          return sendJson(res, 200, { ...result, order: enrichOrder(order) });
        }

        if (subAction === 'status' && req.method === 'POST') {
          const perm = SecurityPolicy.authorizeAction(currentUser, 'UPDATE_STATUS', order);
          if (!perm.allowed) {
            logSecurityEvent(perm.code, currentUser.login, `${orderId}/status rad etildi`);
            return sendJson(res, perm.status, { accepted: false, code: perm.code, message: perm.message });
          }
          const body = await readJsonBody(req);
          const result = EstimatePolicy.advanceRepairStatus(order, body.targetStatus);
          if (!result.accepted) {
            logSecurityEvent('BR_P11_409', currentUser.login, `${orderId} tasdiqsiz ta'mir bloklandi`);
            return sendJson(res, 409, { ...result, order: enrichOrder(order) });
          }
          await store.saveOrders(orders);
          return sendJson(res, 200, { ...result, order: enrichOrder(order) });
        }
      }

      // 6. Statik Frontend va Prototip fayllarini xavfsiz uzatish
      if (pathname === '/admin/') {
        res.writeHead(302, { ...SECURITY_HEADERS, Location: '/admin' });
        return res.end();
      }
      let relativePath = pathname === '/' || pathname === '/admin' ? '/index.html' : pathname;
      relativePath = path.normalize(relativePath).replace(/^(\.\.[/\\])+/, '');
      const filePath = path.join(ROOT_DIR, relativePath);

      if (
        filePath.startsWith(ROOT_DIR) &&
        !relativePath.includes('runtime-db.json') &&
        fs.existsSync(filePath) &&
        fs.statSync(filePath).isFile()
      ) {
        const ext = path.extname(filePath).toLowerCase();
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          'Content-Type': contentType
        });
        return fs.createReadStream(filePath).pipe(res);
      }

      return sendJson(res, 404, {
        accepted: false,
        message: 'Sahifa yoki API manzili topilmadi.'
      });
    } catch (err) {
      const code = err.statusCode || 500;
      return sendJson(res, code, {
        accepted: false,
        code: code === 413 ? 'ERR_PAYLOAD_TOO_LARGE' : 'ERR_SERVER',
        message: err.message || 'Ichki server xatoligi'
      });
    }
  };
}

function createAppServer(options = {}) {
  return http.createServer(createRequestHandler(options));
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  const server = createAppServer();
  server.listen(port, () => {
    console.log(`[P11 TechFix v1.5.0] Server ishga tushdi: http://localhost:${port}`);
    console.log(`[P11 UI/UX Prototip] http://localhost:${port}/prototype.html`);
  });
}

module.exports = { createAppServer, createRequestHandler };
