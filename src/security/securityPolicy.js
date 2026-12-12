/**
 * P11 — Kiberxavfsizlik, Autentifikatsiya (Login/Parol) va 3-Rolli RBAC Moduli (v1.3.0)
 * (Node.js REST API + Vercel Serverless + Brauzer Web Crypto muhitida bir xil ishlaydi)
 *
 * Himoya qatlamlari:
 * 1. Salted SHA-256 parol xeshlash + Constant-Time solishtirish (ochiq parollar saqlanmaydi)
 * 2. 3 ta rol: SUPERADMIN, USTA va MIJOZ (RBAC + Separation of Duties + IDOR himoyasi)
 * 3. Brute-force hujumidan himoya (5 ta xato urinish -> 60 soniya blokirovka)
 * 4. XSS filtrlash (escapeHtml), Prototype Pollution tozalash va foydalanuvchi blokirovkasi
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SecurityPolicy = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MAX_LOGIN_ATTEMPTS = 5;
  const LOCKOUT_WINDOW_MS = 60 * 1000;
  const SESSION_TTL_MS = 2 * 60 * 60 * 1000; // 2 soat

  // Salted SHA-256 xeshlangan boshlang'ich hisoblar (ochiq matnli parollar yo'q)
  const DEFAULT_ACCOUNTS = [
    {
      login: 'superadmin',
      role: 'SUPERADMIN',
      fullName: 'Temirov Dilshod',
      title: 'Bosh Administrator (SuperAdmin)',
      phone: '+998 71 200 00 01',
      active: true,
      salt: 'p11_salt_superadmin_8d4e',
      passwordHash: 'f36fabcb85cb9eeb1f89eed6af59d6e283d3c567e0bfcd58cb86c5e371383d7f'
    },
    {
      login: 'usta',
      role: 'USTA',
      fullName: 'Usta Karimov Anvar',
      title: 'Bosh diagnostika ustasi',
      phone: '+998 71 200 11 11',
      active: true,
      salt: 'p11_salt_usta_9f2a',
      passwordHash: '02d394c83fab4d95308e26edb9dd23d35fa27e196b0400f2100d015f336b1c9b'
    },
    {
      login: 'jasur',
      role: 'MIJOZ',
      fullName: 'Azizov Jasur',
      title: 'Mijoz (#ORD-101 · iPhone 14 Pro)',
      phone: '+998 90 123 45 67',
      active: true,
      salt: 'p11_salt_jasur_4c8b',
      passwordHash: 'c36e1fa66ccf0725e6fd2d34cbaf3b75d7c098714bdc089ba24e0add1aba530f'
    },
    {
      login: 'madina',
      role: 'MIJOZ',
      fullName: 'Rahimova Madina',
      title: 'Mijoz (#ORD-102 · ASUS VivoBook 15)',
      phone: '+998 93 555 22 11',
      active: true,
      salt: 'p11_salt_madina_7e1d',
      passwordHash: 'a660c1e099ac8779783108d8e1eccd01802dfc7fd1972ed658fdefc682773bef'
    },
    {
      login: 'sardor',
      role: 'MIJOZ',
      fullName: 'Tursunov Sardor',
      title: 'Mijoz (#ORD-103 · MacBook Air M2)',
      phone: '+998 99 777 88 99',
      active: true,
      salt: 'p11_salt_sardor_3a6f',
      passwordHash: '736c6744e90e3891fcc6670cfc6f2a298ed837f35073a0818bac0bbaea25a43b'
    }
  ];

  const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

  function getDefaultAccounts() {
    return JSON.parse(JSON.stringify(DEFAULT_ACCOUNTS));
  }

  function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sanitizeText(value, maxLen = 280) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .replace(/<\s*\/?\s*script\b[^>]*>/gi, '')
      .replace(/javascript\s*:/gi, '')
      .trim()
      .slice(0, maxLen);
  }

  function sanitizeObject(input, depth = 0) {
    if (depth > 5 || input === null || input === undefined) return input;
    if (typeof input === 'string') return sanitizeText(input, 400);
    if (typeof input === 'number' || typeof input === 'boolean') return input;
    if (Array.isArray(input)) {
      return input.slice(0, 25).map((item) => sanitizeObject(item, depth + 1));
    }
    if (typeof input === 'object') {
      const clean = {};
      for (const key of Object.keys(input)) {
        if (FORBIDDEN_KEYS.has(key)) continue;
        clean[key] = sanitizeObject(input[key], depth + 1);
      }
      return clean;
    }
    return input;
  }

  function normalizePhone(phone) {
    return String(phone || '').replace(/\D+/g, '');
  }

  function randomSaltHex() {
    if (typeof process !== 'undefined' && process.versions && process.versions.node) {
      const nodeCrypto = require('node:crypto');
      return 'p11_salt_' + nodeCrypto.randomBytes(6).toString('hex');
    }
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const arr = new Uint8Array(6);
      crypto.getRandomValues(arr);
      return 'p11_salt_' + Array.from(arr).map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    return 'p11_salt_' + Date.now().toString(16);
  }

  async function sha256HexAsync(text) {
    if (typeof process !== 'undefined' && process.versions && process.versions.node) {
      const nodeCrypto = require('node:crypto');
      return nodeCrypto.createHash('sha256').update(String(text), 'utf8').digest('hex');
    }
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const bytes = new TextEncoder().encode(String(text));
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
    throw new Error('SHA-256 kriptografiya moduli topilmadi.');
  }

  function constantTimeEqualHex(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i += 1) {
      diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    }
    return diff === 0;
  }

  function findAccount(login, accountsList) {
    const clean = sanitizeText(login, 40).toLowerCase();
    const list = Array.isArray(accountsList) && accountsList.length ? accountsList : DEFAULT_ACCOUNTS;
    return list.find((a) => a.login === clean) || null;
  }

  function toPublicUser(acc) {
    return {
      login: acc.login,
      role: acc.role,
      fullName: acc.fullName,
      title: acc.title,
      phone: acc.phone,
      active: acc.active !== false
    };
  }

  async function createAccountRecord(payload, existingAccounts) {
    const cleanLogin = sanitizeText(payload?.login, 32).toLowerCase();
    const rawPass = String(payload?.password || '');
    const role = payload?.role === 'USTA' ? 'USTA' : payload?.role === 'MIJOZ' ? 'MIJOZ' : null;
    const fullName = sanitizeText(payload?.fullName, 80);
    const phone = sanitizeText(payload?.phone, 28);
    const title = sanitizeText(payload?.title, 80) || (role === 'USTA' ? 'Servis ustasi' : 'Mijoz hisobi');

    if (!/^[a-z0-9._-]{3,32}$/.test(cleanLogin)) {
      return {
        accepted: false,
        status: 400,
        code: 'ERR_INVALID_LOGIN',
        message: "Login 3–32 ta lotin harfi, raqam yoki . _ - belgilaridan iborat bo'lishi kerak."
      };
    }
    if (!role) {
      return {
        accepted: false,
        status: 400,
        code: 'ERR_INVALID_ROLE',
        message: "Faqat USTA yoki MIJOZ hisobini yaratish mumkin."
      };
    }
    if (rawPass.length < 6) {
      return {
        accepted: false,
        status: 400,
        code: 'ERR_WEAK_PASSWORD',
        message: "Parol kamida 6 ta belgidan iborat bo'lishi shart."
      };
    }
    if (!fullName) {
      return {
        accepted: false,
        status: 400,
        code: 'ERR_NAME_REQUIRED',
        message: "Foydalanuvchi F.I.Sh. kiritilishi shart."
      };
    }
    const list = Array.isArray(existingAccounts) ? existingAccounts : DEFAULT_ACCOUNTS;
    if (list.some((a) => a.login === cleanLogin)) {
      return {
        accepted: false,
        status: 409,
        code: 'ERR_LOGIN_EXISTS',
        message: `«${cleanLogin}» logini tizimda allaqachon mavjud.`
      };
    }

    const salt = randomSaltHex();
    const passwordHash = await sha256HexAsync(`${salt}:${rawPass}`);
    return {
      accepted: true,
      status: 201,
      code: 'USER_CREATED',
      account: {
        login: cleanLogin,
        role,
        fullName,
        title,
        phone: phone || '+998 90 000 00 00',
        active: true,
        salt,
        passwordHash
      }
    };
  }

  /**
   * Brute-force himoyasi: 5 ta xato urinishdan so'ng 60 soniyaga bloklaydi.
   */
  function createLoginGuard() {
    const tracker = new Map();

    function checkLock(key, nowMs = Date.now()) {
      const rec = tracker.get(key);
      if (!rec) return { locked: false, remainingSec: 0, attempts: 0 };
      if (rec.lockedUntil && nowMs < rec.lockedUntil) {
        return {
          locked: true,
          remainingSec: Math.ceil((rec.lockedUntil - nowMs) / 1000),
          attempts: rec.attempts
        };
      }
      if (nowMs - rec.firstAttemptAt > LOCKOUT_WINDOW_MS) {
        tracker.delete(key);
        return { locked: false, remainingSec: 0, attempts: 0 };
      }
      return { locked: false, remainingSec: 0, attempts: rec.attempts };
    }

    function recordFailure(key, nowMs = Date.now()) {
      const cur = tracker.get(key);
      if (!cur || nowMs - cur.firstAttemptAt > LOCKOUT_WINDOW_MS) {
        tracker.set(key, { attempts: 1, firstAttemptAt: nowMs, lockedUntil: 0 });
        return { locked: false, attemptsLeft: MAX_LOGIN_ATTEMPTS - 1 };
      }
      cur.attempts += 1;
      if (cur.attempts >= MAX_LOGIN_ATTEMPTS) {
        cur.lockedUntil = nowMs + LOCKOUT_WINDOW_MS;
        return {
          locked: true,
          attemptsLeft: 0,
          remainingSec: Math.ceil(LOCKOUT_WINDOW_MS / 1000)
        };
      }
      return { locked: false, attemptsLeft: MAX_LOGIN_ATTEMPTS - cur.attempts };
    }

    function resetKey(key) {
      tracker.delete(key);
    }

    function clearAll() {
      const count = tracker.size;
      tracker.clear();
      return count;
    }

    function activeLockCount(nowMs = Date.now()) {
      let n = 0;
      for (const rec of tracker.values()) {
        if (rec.lockedUntil && nowMs < rec.lockedUntil) n += 1;
      }
      return n;
    }

    return { checkLock, recordFailure, resetKey, clearAll, activeLockCount };
  }

  async function verifyCredentials(login, password, guard, clientKey = 'local', accountsList = null) {
    const cleanLogin = sanitizeText(login, 40).toLowerCase();
    const rawPass = String(password || '');
    const key = `${clientKey}:${cleanLogin || 'unknown'}`;

    if (guard) {
      const lockState = guard.checkLock(key);
      if (lockState.locked) {
        return {
          accepted: false,
          status: 429,
          code: 'ERR_TOO_MANY_ATTEMPTS',
          message: `Brute-force himoyasi: Hisob vaqtincha bloklandi. ${lockState.remainingSec} soniyadan so'ng qayta urinib ko'ring.`
        };
      }
    }

    if (!cleanLogin || !rawPass) {
      return {
        accepted: false,
        status: 400,
        code: 'ERR_CREDENTIALS_REQUIRED',
        message: 'Login va parol kiritilishi shart.'
      };
    }

    const account = findAccount(cleanLogin, accountsList);
    const salt = account ? account.salt : 'p11_dummy_salt_0000';
    const expected = account
      ? account.passwordHash
      : '0000000000000000000000000000000000000000000000000000000000000000';
    const computed = await sha256HexAsync(`${salt}:${rawPass}`);
    const matched = Boolean(account) && constantTimeEqualHex(computed, expected);

    if (!matched) {
      const failInfo = guard ? guard.recordFailure(key) : { locked: false, attemptsLeft: 4 };
      if (failInfo.locked) {
        return {
          accepted: false,
          status: 429,
          code: 'ERR_TOO_MANY_ATTEMPTS',
          message: `5 marta xato parol kiritildi! Xavfsizlik qalqoni kirishni ${failInfo.remainingSec} soniyaga blokladi.`
        };
      }
      return {
        accepted: false,
        status: 401,
        code: 'ERR_INVALID_CREDENTIALS',
        message: `Login yoki parol noto'g'ri (qolgan urinishlar: ${failInfo.attemptsLeft}).`
      };
    }

    if (account.active === false) {
      return {
        accepted: false,
        status: 403,
        code: 'ERR_ACCOUNT_DISABLED',
        message: 'Ushbu hisob SuperAdmin tomonidan vaqtincha bloklangan.'
      };
    }

    if (guard) guard.resetKey(key);
    return {
      accepted: true,
      status: 200,
      code: 'AUTH_SUCCESS',
      user: toPublicUser(account),
      message: `Xush kelibsiz, ${account.fullName}!`
    };
  }

  /**
   * IDOR Himoyasi: Mijoz faqat o'z buyurtmasini ko'radi; USTA va SUPERADMIN barchasini ko'radi.
   */
  function canAccessOrder(user, order) {
    if (!user || !order) return false;
    if (user.role === 'SUPERADMIN' || user.role === 'USTA') return true;
    if (user.role === 'MIJOZ') {
      if (order.ownerLogin && order.ownerLogin.toLowerCase() === user.login.toLowerCase()) {
        return true;
      }
      const userDigits = normalizePhone(user.phone);
      const orderDigits = normalizePhone(order.customerPhone);
      return Boolean(userDigits && userDigits === orderDigits);
    }
    return false;
  }

  /**
   * 3-Rolli RBAC + Separation of Duties (Majburiyatlar taqsimoti):
   * - SUPERADMIN: foydalanuvchilar boshqaruvi, to'liq xavfsizlik auditi, tizim nazorati va ustaxona amallari
   * - USTA: buyurtma ochish, smeta v1/v2 yaratish, ta'mir holatini yangilash
   * - MIJOZ: faqat o'z buyurtmasida smetani APPROVE/REJECT qilish va follow-up tanlash
   * - SoD qoidasi: USTA ham, SUPERADMIN ham mijoz o'rniga smetani tasdiqlay/rad eta olmaydi!
   */
  function authorizeAction(user, action, order) {
    if (!user) {
      return {
        allowed: false,
        status: 401,
        code: 'ERR_UNAUTHORIZED',
        message: 'Avtorizatsiya talab etiladi. Tizimga login va parol bilan kiring.'
      };
    }

    const adminOnly = new Set(['MANAGE_USERS', 'VIEW_FULL_AUDIT', 'UNLOCK_BRUTEFORCE', 'SYSTEM_RESET']);
    const staffOnly = new Set(['CREATE_ORDER', 'CREATE_ESTIMATE', 'UPDATE_STATUS']);
    const customerOnly = new Set(['CUSTOMER_DECISION', 'CUSTOMER_FOLLOWUP']);

    if (adminOnly.has(action) && user.role !== 'SUPERADMIN') {
      return {
        allowed: false,
        status: 403,
        code: 'ERR_FORBIDDEN_ADMIN',
        message: 'SuperAdmin ruxsati talab etiladi (RBAC 403): Ushbu boshqaruv amali faqat SuperAdmin uchun ochiq.'
      };
    }

    if (staffOnly.has(action) && user.role !== 'USTA' && user.role !== 'SUPERADMIN') {
      return {
        allowed: false,
        status: 403,
        code: 'ERR_FORBIDDEN_ROLE',
        message: 'Ruxsat rad etildi (RBAC 403): Ushbu amal faqat Usta yoki SuperAdmin uchun ruxsat etilgan.'
      };
    }

    if (customerOnly.has(action) && user.role !== 'MIJOZ') {
      return {
        allowed: false,
        status: 403,
        code: 'ERR_FORBIDDEN_SOD',
        message: "Majburiyatlar taqsimoti (403): Usta yoki SuperAdmin mijoz o'rniga smetani tasdiqlay yoki rad eta olmaydi!"
      };
    }

    if (order && !canAccessOrder(user, order)) {
      return {
        allowed: false,
        status: 403,
        code: 'ERR_FORBIDDEN_IDOR',
        message: "IDOR himoyasi (403): Boshqa mijozning buyurtmasiga kirish taqiqlangan."
      };
    }

    return { allowed: true, status: 200, code: 'OK' };
  }

  return {
    MAX_LOGIN_ATTEMPTS,
    LOCKOUT_WINDOW_MS,
    SESSION_TTL_MS,
    getDefaultAccounts,
    toPublicUser,
    createAccountRecord,
    escapeHtml,
    sanitizeText,
    sanitizeObject,
    normalizePhone,
    sha256HexAsync,
    createLoginGuard,
    verifyCredentials,
    canAccessOrder,
    authorizeAction
  };
});
