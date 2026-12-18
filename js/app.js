/**
 * P11 — TechFix Servis Kabineti (v1.5.0 Luxury Cyber-Hardened SaaS Edition)
 * - Alohida Mijoz va Usta login/parol autentifikatsiyasi (RBAC + IDOR + Separation of Duties)
 * - Strict CSP (script-src 'self' — inline onclick yo'q, to'liq event delegation)
 * - XSS himoyasi (escapeHtml + textContent) va Brute-Force qalqoni (5/60s)
 * - Boyitilgan Analitik Dashboard (moliya, konversiya, SLA, qismlar vs ish haqi, ustalar yuklamasi)
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'p11_techfix_orders_v3';
  const USERS_STORAGE_KEY = 'p11_techfix_users_v3';
  const SETTINGS_STORAGE_KEY = 'p11_techfix_settings_v3';
  const SESSION_KEY = 'p11_techfix_session_v3';
  const THEME_KEY = 'p11_techfix_theme';
  const IS_ADMIN_ROUTE = /^\/admin(\/|$)/i.test(window.location.pathname);

  const esc = window.SecurityPolicy.escapeHtml;
  const localLoginGuard = window.SecurityPolicy.createLoginGuard();

  let apiOnline = false;
  let authToken = null;
  let currentUser = null;
  let authTabRole = 'MIJOZ';
  let activeStaffTab = 'dashboard';
  let allOrders = [];
  let orders = [];
  let adminUsers = [];
  let adminAudit = { events: [], activeLocks: 0 };
  let selectedOrderId = 'ORD-101';
  let activeFilter = 'ALL';
  let searchQuery = '';
  let authModalMode = 'login';
  let pendingServiceContext = null;
  let viewingLandingWhileLoggedIn = false;
  let telegramOAuthConfig = { enabled: false, botUsername: '', botId: '' };
  let telegramMessageListenerBound = false;
  let siteSettings = window.SeedOrders.getDefaultSettings
    ? window.SeedOrders.getDefaultSettings()
    : {
        phone: '+998 90 123 45 67',
        telegram: '@techfix_malika',
        telegramUrl: 'https://t.me/techfix_malika',
        instagram: '@techfix.a39',
        instagramUrl: 'https://instagram.com/techfix.a39',
        address: "Toshkent sh., Malika bozor (Fleshka savdo majmuasi), A39-do‘kon",
        landmark: "A-blok, 1-qavat, A39-do‘kon",
        workHours: 'Har kuni: 09:00 – 20:00',
        mapUrl: 'https://maps.google.com/?q=Malika+bozor+Tashkent'
      };
  const localSecurityEvents = [];

  const ICONS = {
    crown: '<svg class="ui-ic-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="m2 4 3 12h14l3-12-6 7-4-7-4 7-6-7z"/><path d="M5 20h14"/></svg>',
    wrench: '<svg class="ui-ic-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>',
    user: '<svg class="ui-ic-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
    users: '<svg class="ui-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    wallet: '<svg class="ui-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12V7H5a2 2 0 0 1 0-4h14v4"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"/><path d="M18 12a2 2 0 0 0 0 4h4v-4Z"/></svg>',
    trending: '<svg class="ui-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>',
    clock: '<svg class="ui-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
    layers: '<svg class="ui-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>',
    shield: '<svg class="ui-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/></svg>',
    server: '<svg class="ui-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="2" width="20" height="8" rx="2"/><rect x="2" y="14" width="20" height="8" rx="2"/><line x1="6" y1="6" x2="6.01" y2="6"/><line x1="6" y1="18" x2="6.01" y2="18"/></svg>',
    phone: '<svg class="ui-ic-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>',
    laptop: '<svg class="ui-ic-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><line x1="2" y1="20" x2="22" y2="20"/></svg>',
    fileText: '<svg class="ui-ic-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>',
    printer: '<svg class="ui-ic-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>',
    check: '<svg class="ui-ic-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
    x: '<svg class="ui-ic-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
    zap: '<svg class="ui-ic-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
    lock: '<svg class="ui-ic-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
    scale: '<svg class="ui-ic-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="M7 21h10"/><path d="M12 3v18"/><path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"/></svg>',
    sun: '<svg class="ui-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>',
    moon: '<svg class="ui-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>',
    cpu: '<svg class="ui-ic-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3"/></svg>'
  };

  function getServiceVisualForOrder(order) {
    if (!order) return './assets/hero-devices.png';
    const text = `${order.deviceType || ''} ${order.deviceModel || ''} ${order.complaint || ''}`.toLowerCase();
    if (/suv|namlik|suyuq|cho‘k|water/.test(text)) return './assets/srv-water.jpg';
    if (/batareya|akkumulyator|quvvat|zaryad|battery/.test(text)) return './assets/srv-battery.jpg';
    if (/ssd|hdd|xotira|nvme/.test(text)) return './assets/srv-ssd.jpg';
    if (/dastur|os |windows|macos|virus|tizim/.test(text)) return './assets/srv-software.jpg';
    if (order.deviceType === 'Noutbuk' || /macbook|asus|lenovo|hp|dell|noutbuk|laptop/.test(text)) {
      return './assets/srv-laptop.jpg';
    }
    return './assets/srv-screen.jpg';
  }

  function updateWorkspaceHero() {
    if (!currentUser) return;
    const badge = document.getElementById('wsWelcomeBadge');
    const title = document.getElementById('wsHeroTitle');
    const sub = document.getElementById('wsHeroSubtitle');
    const img = document.getElementById('wsHeroImage');
    const cap = document.getElementById('wsHeroCaption');
    const backBtn = document.getElementById('wsBackToLandingBtn');

    if (backBtn) backBtn.hidden = IS_ADMIN_ROUTE;

    if (currentUser.role === 'SUPERADMIN') {
      if (badge) badge.innerHTML = `${ICONS.crown}<span>SuperAdmin · ${esc(currentUser.fullName)}</span>`;
      if (title) title.textContent = 'SuperAdmin Boshqaruv Markazi';
      if (sub) {
        sub.textContent = '3-rolli RBAC hisoblar, Malika bozor A39 bog‘lanish sozlamalari va jonli Neon Postgres audit nazorati.';
      }
      if (img) img.src = './assets/store-malika-a39.svg';
      if (cap) cap.innerHTML = `${ICONS.shield}<span>3-Rolli RBAC · Malika Bozor A39</span>`;
    } else if (currentUser.role === 'USTA') {
      if (badge) badge.innerHTML = `${ICONS.wrench}<span>Bosh Usta · ${esc(currentUser.fullName)}</span>`;
      if (title) title.textContent = 'Ustaxona Analitika va Diagnostika';
      if (sub) {
        sub.textContent = 'Jonli tushum voronkasi, smeta v1/v2 yaratish va BR-P11 409 Conflict mijoz roziligi himoyasi.';
      }
      if (img) img.src = './assets/why-repair.png';
      if (cap) cap.innerHTML = `${ICONS.wrench}<span>Professional Ustaxona · BR-P11 Faol</span>`;
    } else {
      const selOrder = getSelectedOrder();
      if (badge) badge.innerHTML = `${ICONS.user}<span>Mijoz Kabineti · ${esc(currentUser.fullName)}</span>`;
      if (title) title.textContent = `Xush kelibsiz, ${currentUser.fullName}!`;
      if (sub) {
        sub.textContent = 'Qurilmangiz ta’mir jarayonini real vaqtda kuzating, smetani tasdiqlang yoki 1-bosishda yangi ariza qoldiring.';
      }
      if (img) img.src = getServiceVisualForOrder(selOrder);
      if (cap) {
        cap.innerHTML = selOrder
          ? `${ICONS.shield}<span>Faol buyurtma #${esc(selOrder.id)} · ${esc(selOrder.deviceModel)}</span>`
          : `${ICONS.shield}<span>Shaffof Smeta · Bepul Diagnostika</span>`;
      }
    }
  }

  function isStaffRole(role) {
    return role === 'USTA' || role === 'SUPERADMIN';
  }

  function recordLocalSecEvent(type, actor, detail) {
    localSecurityEvents.unshift({
      at: new Date().toISOString(),
      type,
      actor: actor || 'ANONIM',
      detail
    });
    if (localSecurityEvents.length > 20) localSecurityEvents.length = 20;
  }

  function formatMoney(amount) {
    if (amount == null || Number.isNaN(Number(amount))) return '—';
    return Number(amount).toLocaleString('ru-RU') + ' so‘m';
  }

  function formatShortMoney(amount) {
    const n = Number(amount) || 0;
    if (n >= 1_000_000) return (n / 1_000_000).toFixed(2).replace(/\.?0+$/, '') + ' mln so‘m';
    if (n >= 1_000) return Math.round(n / 1_000) + ' ming so‘m';
    return n + ' so‘m';
  }

  function formatTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString('uz-UZ', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function actorShort(actor) {
    if (actor === 'MIJOZ') return 'MJ';
    if (actor === 'USTA') return 'US';
    return 'QX';
  }

  // XSS-safe toast (faqat textContent ishlatiladi!)
  function showToast(message, isError) {
    const banner = document.getElementById('toastBanner');
    const txt = document.getElementById('toastText');
    if (!banner || !txt) return;
    const errFlag = isError === true || isError === 'err';
    txt.textContent = (errFlag ? '✕ ' : '✓ ') + String(message || '');
    banner.className = 'toast-banner show ' + (errFlag ? 'err' : 'ok');
  }

  function hideToast() {
    const banner = document.getElementById('toastBanner');
    if (banner) banner.className = 'toast-banner';
  }

  function authHeaders(extra = {}) {
    const h = { ...extra };
    if (authToken) h.Authorization = `Bearer ${authToken}`;
    return h;
  }

  function enrichLocalOrder(order) {
    const copy = JSON.parse(JSON.stringify(order));
    if (copy.estimates && copy.estimates.length >= 2) {
      copy.latestComparison = window.EstimatePolicy.compareEstimates(
        copy.estimates[copy.estimates.length - 2],
        copy.estimates[copy.estimates.length - 1]
      );
    } else {
      copy.latestComparison = null;
    }
    return copy;
  }

  function loadLocalStore() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    } catch {}
    const seed = window.SeedOrders.getInitialOrders();
    saveLocalStore(seed);
    return seed;
  }

  function saveLocalStore(data) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {}
  }

  function loadLocalUsers() {
    try {
      const saved = localStorage.getItem(USERS_STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    } catch {}
    const seed = window.SecurityPolicy.getDefaultAccounts();
    saveLocalUsers(seed);
    return seed;
  }

  function saveLocalUsers(list) {
    try {
      localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(list));
    } catch {}
  }

  function saveSession(user, token) {
    currentUser = user;
    authToken = token || null;
    try {
      sessionStorage.setItem(
        SESSION_KEY,
        JSON.stringify({
          user,
          token: authToken,
          exp: Date.now() + window.SecurityPolicy.SESSION_TTL_MS
        })
      );
    } catch {}
  }

  function clearSession() {
    currentUser = null;
    authToken = null;
    allOrders = [];
    orders = [];
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {}
  }

  async function restoreSession() {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.user || !parsed.exp || parsed.exp < Date.now()) {
        clearSession();
        return false;
      }
      authToken = parsed.token || null;
      if (apiOnline) {
        const res = await fetch('./api/auth/me', { headers: authHeaders() });
        if (!res.ok) {
          clearSession();
          return false;
        }
        const data = await res.json();
        currentUser = data.user;
        return true;
      }
      currentUser = parsed.user;
      return true;
    } catch {
      clearSession();
      return false;
    }
  }

  async function detectBackend() {
    const badge = document.getElementById('engineBadge');
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1100);
      const res = await fetch('./api/health', { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        if (data && data.projectCode === 'P11') {
          apiOnline = true;
          badge.textContent = '● REST API';
          badge.classList.add('api');
          return;
        }
      }
    } catch {}
    apiOnline = false;
    badge.textContent = '● Web Engine';
    badge.classList.remove('api');
  }

  // ==================== AUTH MODAL, REGISTER & TELEGRAM UI ====================
  function setActiveNavPill(targetId) {
    if (!targetId) return;
    document.querySelectorAll('.tf-nav-pill').forEach((link) => {
      link.classList.toggle('active', link.dataset.target === targetId);
    });
  }

  function applyPendingServiceToForm() {
    const reqCard = document.getElementById('customerRequestCard');
    if (!reqCard) return;
    if (!currentUser || currentUser.role !== 'MIJOZ') {
      reqCard.hidden = true;
      return;
    }
    reqCard.hidden = false;
    const badge = document.getElementById('selectedServiceBadge');
    const typeEl = document.getElementById('custReqType');
    const compEl = document.getElementById('custReqComplaint');
    if (pendingServiceContext) {
      if (badge) badge.textContent = pendingServiceContext.service;
      if (typeEl && pendingServiceContext.deviceType) typeEl.value = pendingServiceContext.deviceType;
      if (compEl) compEl.value = pendingServiceContext.service;
      document.querySelectorAll('.tf-mini-srv').forEach((el) => {
        el.classList.toggle('active', el.dataset.service === pendingServiceContext.service);
      });
      setTimeout(() => document.getElementById('custReqModel')?.focus(), 120);
    } else {
      if (badge) badge.textContent = 'Onlayn qabul';
      document.querySelectorAll('.tf-mini-srv').forEach((el) => el.classList.remove('active'));
    }
  }

  function switchAuthMode(mode) {
    if (IS_ADMIN_ROUTE) mode = 'login';
    authModalMode = mode === 'register' ? 'register' : mode === 'telegram' ? 'telegram' : 'login';
    const loginForm = document.getElementById('loginForm');
    const regForm = document.getElementById('registerForm');
    const tgForm = document.getElementById('telegramForm');
    const errBox = document.getElementById('authErrorBox');
    const title = document.getElementById('authTitle');
    const sub = document.getElementById('authSub');
    const promptEl = document.getElementById('authSwitchPrompt');
    const toggleBtn = document.getElementById('authModeToggleBtn');
    const openTgBtn = document.getElementById('openTgAuthBtn');

    if (errBox) errBox.hidden = true;
    if (loginForm) loginForm.hidden = authModalMode !== 'login';
    if (regForm) regForm.hidden = authModalMode !== 'register';
    if (tgForm) tgForm.hidden = authModalMode !== 'telegram';

    if (!IS_ADMIN_ROUTE) {
      if (authModalMode === 'register') {
        if (title) title.textContent = 'Mijoz ro‘yxatdan o‘tishi';
        if (sub) sub.textContent = 'Yangi shaxsiy kabinet oching va buyurtmalaringizni onlayn kuzating';
        if (promptEl) promptEl.textContent = 'Hisobingiz bormi?';
        if (toggleBtn) {
          toggleBtn.textContent = 'Login bilan kirish →';
          toggleBtn.dataset.mode = 'login';
        }
        if (openTgBtn) openTgBtn.hidden = false;
      } else if (authModalMode === 'telegram') {
        if (title) title.textContent = 'Telegram orqali tezkor kirish';
        if (sub) sub.textContent = 'Parol eslab qolmasdan Telegram @username orqali bir zumda kiring';
        if (promptEl) promptEl.textContent = 'Login va parol orqali kirmoqchimisiz?';
        if (toggleBtn) {
          toggleBtn.textContent = 'Oddiy kirishga qaytish →';
          toggleBtn.dataset.mode = 'login';
        }
        if (openTgBtn) openTgBtn.hidden = true;
      } else {
        if (title) title.textContent = 'Mijoz sifatida kirish';
        if (sub) sub.textContent = 'Buyurtma qoldirish va smetani tasdiqlash uchun hisobingizga kiring';
        if (promptEl) promptEl.textContent = 'Hisobingiz yo‘qmi?';
        if (toggleBtn) {
          toggleBtn.textContent = 'Ro‘yxatdan o‘tish →';
          toggleBtn.dataset.mode = 'register';
        }
        if (openTgBtn) openTgBtn.hidden = false;
      }
    }
  }

  function openAuthModal(serviceCtx = null) {
    if (serviceCtx) {
      pendingServiceContext = serviceCtx;
    }
    if (currentUser) {
      viewingLandingWhileLoggedIn = false;
      updateShellVisibility();
      applyPendingServiceToForm();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const srvBox = document.getElementById('authSelectedServiceBox');
    const srvName = document.getElementById('authSelectedServiceName');
    if (srvBox && srvName) {
      if (pendingServiceContext && !IS_ADMIN_ROUTE) {
        srvName.textContent = pendingServiceContext.service;
        srvBox.hidden = false;
      } else {
        srvBox.hidden = true;
      }
    }

    if (!IS_ADMIN_ROUTE) {
      setAuthRoleTab('MIJOZ');
      switchAuthMode('login');
    }
    const authView = document.getElementById('authView');
    if (authView) {
      authView.hidden = false;
      authView.classList.add('open');
    }
    setTimeout(() => document.getElementById('loginInput')?.focus(), 80);
  }

  function closeAuthModal() {
    if (IS_ADMIN_ROUTE && !currentUser) return;
    const authView = document.getElementById('authView');
    if (authView) {
      authView.classList.remove('open');
      authView.hidden = true;
    }
  }

  function configureAdminRouteUI() {
    if (!IS_ADMIN_ROUTE) return;
    document.body.classList.add('admin-route');
    document.title = 'TechFix P11 — SuperAdmin Portali (/admin)';
    const primaryNav = document.getElementById('primaryNavLinks');
    if (primaryNav) primaryNav.hidden = true;
    const openBtn = document.getElementById('openAuthModalBtn');
    if (openBtn) openBtn.hidden = true;
    const navLink = document.getElementById('adminPortalNavLink');
    if (navLink) navLink.hidden = false;
    const extras = document.getElementById('customerAuthExtras');
    if (extras) extras.hidden = true;
    const pill = document.getElementById('authHeadPill');
    if (pill) pill.textContent = '👑 SuperAdmin · Maxsus kirish yo‘li (/admin)';
    const title = document.getElementById('authTitle');
    if (title) title.textContent = 'SuperAdmin portali';
    const sub = document.getElementById('authSub');
    if (sub) sub.textContent = 'Foydalanuvchilar, xavfsizlik auditi va tizim boshqaruvi';
    const roleSwitch = document.getElementById('authRoleSwitch');
    if (roleSwitch) roleSwitch.hidden = true;
    const foot = document.getElementById('authFootNote');
    if (foot) {
      foot.innerHTML = '🔒 Faqat SuperAdmin kirishi uchun. <a href="./">← Asosiy sahifaga qaytish</a>';
    }
    setAuthRoleTab('SUPERADMIN');
  }

  function setAuthRoleTab(role) {
    authTabRole = role === 'SUPERADMIN' ? 'SUPERADMIN' : role === 'USTA' ? 'USTA' : 'MIJOZ';
    document.querySelectorAll('.auth-role-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.authRole === authTabRole);
    });
    const loginEl = document.getElementById('loginInput');
    const passEl = document.getElementById('passwordInput');
    if (loginEl) {
      loginEl.placeholder =
        authTabRole === 'SUPERADMIN' ? 'SuperAdmin logini' : authTabRole === 'USTA' ? 'Usta logini' : 'Mijoz logini';
    }
    if (loginEl) loginEl.value = '';
    if (passEl) passEl.value = '';
    const errBox = document.getElementById('authErrorBox');
    if (errBox) errBox.hidden = true;
  }

  async function handleLoginSubmit(event) {
    event.preventDefault();
    const login = document.getElementById('loginInput').value.trim();
    const password = document.getElementById('passwordInput').value;
    const errBox = document.getElementById('authErrorBox');
    errBox.hidden = true;

    let result;
    if (apiOnline) {
      const res = await fetch('./api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login, password })
      });
      result = await res.json();
      if (!res.ok) {
        errBox.textContent = result.message || 'Kirish rad etildi.';
        errBox.hidden = false;
        return;
      }
      if (IS_ADMIN_ROUTE && result.user.role !== 'SUPERADMIN') {
        try {
          await fetch('./api/auth/logout', {
            method: 'POST',
            headers: { Authorization: `Bearer ${result.token}` }
          });
        } catch {}
        errBox.textContent = 'Bu manzil (/admin) faqat SuperAdmin uchun. Mijoz va Usta asosiy sahifadan kiradi.';
        errBox.hidden = false;
        return;
      }
      saveSession(result.user, result.token);
    } else {
      result = await window.SecurityPolicy.verifyCredentials(
        login,
        password,
        localLoginGuard,
        'browser',
        loadLocalUsers()
      );
      if (!result.accepted) {
        recordLocalSecEvent(result.code, login, result.message);
        errBox.textContent = result.message;
        errBox.hidden = false;
        return;
      }
      if (IS_ADMIN_ROUTE && result.user.role !== 'SUPERADMIN') {
        recordLocalSecEvent('RBAC_DENIED', login, '/admin faqat SuperAdmin uchun');
        errBox.textContent = 'Bu manzil (/admin) faqat SuperAdmin uchun. Mijoz va Usta asosiy sahifadan kiradi.';
        errBox.hidden = false;
        return;
      }
      recordLocalSecEvent('AUTH_SUCCESS', result.user.login, `${result.user.role} tizimga kirdi`);
      saveSession(result.user, 'local_webcrypto_session');
    }

    document.getElementById('passwordInput').value = '';
    viewingLandingWhileLoggedIn = false;
    closeAuthModal();
    hideToast();
    activeStaffTab = currentUser.role === 'SUPERADMIN' ? 'admin' : currentUser.role === 'USTA' ? 'dashboard' : 'orders';
    activeFilter = 'ALL';
    searchQuery = '';
    const sInput = document.getElementById('searchOrderInput');
    if (sInput) sInput.value = '';
    await enterWorkspace();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleRegisterSubmit(event) {
    event.preventDefault();
    const fullName = document.getElementById('regFullName').value.trim();
    const phone = document.getElementById('regPhone').value.trim();
    const login = document.getElementById('regLogin').value.trim().toLowerCase();
    const password = document.getElementById('regPassword').value;
    const errBox = document.getElementById('authErrorBox');
    errBox.hidden = true;

    if (apiOnline) {
      const res = await fetch('./api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName, phone, login, password })
      });
      const result = await res.json();
      if (!res.ok) {
        errBox.textContent = result.message || 'Ro‘yxatdan o‘tishda xatolik.';
        errBox.hidden = false;
        return;
      }
      saveSession(result.user, result.token);
    } else {
      const users = loadLocalUsers();
      const created = await window.SecurityPolicy.createAccountRecord(
        { login, password, role: 'MIJOZ', fullName, phone, title: 'Mijoz (Onlayn kabinet)' },
        users
      );
      if (!created.accepted) {
        errBox.textContent = created.message;
        errBox.hidden = false;
        return;
      }
      users.push(created.account);
      saveLocalUsers(users);
      const pubUser = window.SecurityPolicy.toPublicUser(created.account);
      recordLocalSecEvent('AUTH_REGISTER', pubUser.login, `Yangi mijoz ro'yxatdan o'tdi: ${pubUser.fullName}`);
      saveSession(pubUser, 'local_webcrypto_session');
    }

    document.getElementById('registerForm')?.reset();
    viewingLandingWhileLoggedIn = false;
    closeAuthModal();
    activeStaffTab = 'orders';
    await enterWorkspace();
    showToast(`Xush kelibsiz, ${currentUser.fullName}! Shaxsiy kabinetingiz tayyor.`, 'ok');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleTelegramSubmit(event) {
    event.preventDefault();
    const username = document.getElementById('tgUsername').value.trim();
    const fullName = document.getElementById('tgFullName').value.trim();
    const phone = document.getElementById('tgPhone').value.trim();
    const errBox = document.getElementById('authErrorBox');
    errBox.hidden = true;

    if (apiOnline) {
      const res = await fetch('./api/auth/telegram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, fullName, phone })
      });
      const result = await res.json();
      if (!res.ok) {
        errBox.textContent = result.message || 'Telegram orqali kirishda xatolik.';
        errBox.hidden = false;
        return;
      }
      saveSession(result.user, result.token);
    } else {
      const cleanHandle = username.replace(/^@+/, '').toLowerCase();
      if (!/^[a-z0-9_]{3,26}$/.test(cleanHandle)) {
        errBox.textContent = 'Telegram @username kamida 3 ta harf/raqamdan iborat bo‘lishi kerak.';
        errBox.hidden = false;
        return;
      }
      const tgLogin = `tg_${cleanHandle}`;
      const users = loadLocalUsers();
      let account = users.find((u) => u.login === tgLogin);
      if (!account) {
        const created = await window.SecurityPolicy.createAccountRecord(
          {
            login: tgLogin,
            password: 'TgSecret_' + Date.now(),
            role: 'MIJOZ',
            fullName: fullName || `@${cleanHandle}`,
            phone: phone || '+998 90 000 00 00',
            title: `Telegram Mijoz (@${cleanHandle})`
          },
          users
        );
        if (!created.accepted) {
          errBox.textContent = created.message;
          errBox.hidden = false;
          return;
        }
        account = created.account;
        users.push(account);
        saveLocalUsers(users);
      }
      const pubUser = window.SecurityPolicy.toPublicUser(account);
      recordLocalSecEvent('AUTH_TELEGRAM', pubUser.login, `Telegram orqali tezkor kirish (@${cleanHandle})`);
      saveSession(pubUser, 'local_webcrypto_session');
    }

    document.getElementById('telegramForm')?.reset();
    viewingLandingWhileLoggedIn = false;
    closeAuthModal();
    activeStaffTab = 'orders';
    await enterWorkspace();
    showToast(`✈️ Telegram orqali xush kelibsiz, ${currentUser.fullName}!`, 'ok');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleCustomerRequestSubmit(event) {
    event.preventDefault();
    if (!currentUser) return;
    const deviceType = document.getElementById('custReqType').value === 'Noutbuk' ? 'Noutbuk' : 'Smartfon';
    const deviceModel = window.SecurityPolicy.sanitizeText(document.getElementById('custReqModel').value, 90);
    const complaint = window.SecurityPolicy.sanitizeText(document.getElementById('custReqComplaint').value, 240);
    if (!deviceModel || !complaint) {
      showToast('Qurilma modeli va xizmat turini kiriting.', 'err');
      return;
    }

    if (apiOnline) {
      const res = await fetch('./api/orders/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ deviceType, deviceModel, complaint, customerPhone: currentUser.phone })
      });
      const result = await res.json();
      if (!res.ok) {
        showToast(result.message || 'Ariza yuborishda xatolik.', 'err');
        return;
      }
      selectedOrderId = result.order.id;
      pendingServiceContext = null;
      document.getElementById('customerRequestForm')?.reset();
      await fetchOrders();
      showToast(result.message, 'ok');
    } else {
      const nextNum = 101 + allOrders.length;
      const now = new Date().toISOString();
      const newOrder = enrichLocalOrder({
        id: `ORD-${nextNum}`,
        ownerLogin: currentUser.login,
        customerName: currentUser.fullName,
        customerPhone: currentUser.phone || '+998 90 000 00 00',
        deviceType,
        deviceModel,
        serialNumber: `ONL-${nextNum}`,
        complaint,
        technicianName: 'Usta Karimov Anvar',
        createdAt: now,
        status: 'REGISTERED',
        agreedVersion: null,
        agreedPrice: null,
        agreedDurationHours: null,
        estimates: [],
        history: [{ at: now, actor: 'MIJOZ', action: 'ONLAYN_ARIZA', detail: `Onlayn ariza: ${deviceModel} — ${complaint}` }]
      });
      allOrders.unshift(newOrder);
      saveLocalOrders(allOrders);
      selectedOrderId = newOrder.id;
      pendingServiceContext = null;
      document.getElementById('customerRequestForm')?.reset();
      applyClientFilter();
      renderAll();
      showToast(`Arizangiz #${newOrder.id} raqami bilan qabul qilindi!`, 'ok');
    }
  }

  async function handleLogout() {
    if (apiOnline && authToken) {
      try {
        await fetch('./api/auth/logout', { method: 'POST', headers: authHeaders() });
      } catch {}
    } else if (currentUser) {
      recordLocalSecEvent('AUTH_LOGOUT', currentUser.login, 'Sessiya yakunlandi');
    }
    clearSession();
    hideToast();
    updateShellVisibility();
  }

  function updateShellVisibility() {
    const authView = document.getElementById('authView');
    const wsView = document.getElementById('workspaceView');
    const landingEl = document.getElementById('landingContainer');
    const openAuthBtn = document.getElementById('openAuthModalBtn');
    const primaryNav = document.getElementById('primaryNavLinks');
    const userBar = document.getElementById('sessionUserBar');
    const userLbl = document.getElementById('sessionUserLabel');
    const wsBadge = document.getElementById('wsWelcomeBadge');
    const staffNav = document.getElementById('staffNavBar');
    const custKpis = document.getElementById('customerKpis');
    const sidebar = document.getElementById('ordersSidebar');
    const layout = document.getElementById('ordersLayout');

    if (!currentUser) {
      wsView.hidden = true;
      userBar.hidden = true;
      if (landingEl) landingEl.hidden = IS_ADMIN_ROUTE;
      if (openAuthBtn) openAuthBtn.hidden = IS_ADMIN_ROUTE;
      if (primaryNav) primaryNav.hidden = IS_ADMIN_ROUTE;
      if (IS_ADMIN_ROUTE) {
        authView.hidden = false;
        authView.classList.add('open');
      } else {
        authView.classList.remove('open');
        authView.hidden = true;
      }
      return;
    }

    authView.classList.remove('open');
    authView.hidden = true;
    if (openAuthBtn) openAuthBtn.hidden = true;
    userBar.hidden = false;

    const showLandingNow = viewingLandingWhileLoggedIn && !IS_ADMIN_ROUTE;
    if (landingEl) landingEl.hidden = !showLandingNow;
    wsView.hidden = showLandingNow;
    if (primaryNav) primaryNav.hidden = !showLandingNow || IS_ADMIN_ROUTE;

    const roleIcon = currentUser.role === 'SUPERADMIN' ? ICONS.crown : currentUser.role === 'USTA' ? ICONS.wrench : ICONS.user;
    userLbl.innerHTML = `<span class="tf-inline-pill-icon">${roleIcon}<span>${showLandingNow ? 'Kabinetga qaytish' : esc(currentUser.fullName)}</span></span>`;
    updateWorkspaceHero();

    const adminTabBtn = document.getElementById('adminNavTab');
    if (adminTabBtn) adminTabBtn.hidden = currentUser.role !== 'SUPERADMIN';

    applyPendingServiceToForm();

    if (isStaffRole(currentUser.role)) {
      staffNav.hidden = false;
      custKpis.hidden = true;
      sidebar.hidden = false;
      layout.classList.remove('single-col');
      switchStaffTab(activeStaffTab);
    } else {
      staffNav.hidden = true;
      custKpis.hidden = false;
      switchStaffTab('orders');
    }
  }

  function switchStaffTab(tabName) {
    if (currentUser && !isStaffRole(currentUser.role)) {
      tabName = 'orders';
    }
    if (tabName === 'admin' && (!currentUser || currentUser.role !== 'SUPERADMIN')) {
      tabName = 'dashboard';
    }
    activeStaffTab = tabName;
    document.querySelectorAll('.seg-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `tab-${tabName}`);
    });
  }

  async function enterWorkspace() {
    updateShellVisibility();
    await fetchOrders();
    if (currentUser && currentUser.role === 'SUPERADMIN') {
      await fetchAdminData();
    }
  }

  async function fetchAdminData() {
    if (!currentUser || currentUser.role !== 'SUPERADMIN') return;
    if (apiOnline) {
      try {
        const [uRes, aRes] = await Promise.all([
          fetch('./api/admin/users', { headers: authHeaders() }),
          fetch('./api/security/audit', { headers: authHeaders() })
        ]);
        if (uRes.ok) {
          const uData = await uRes.json();
          adminUsers = uData.users || [];
        }
        if (aRes.ok) {
          const aData = await aRes.json();
          adminAudit = { events: aData.events || [], activeLocks: aData.activeLocks || 0 };
        }
      } catch {}
    } else {
      adminUsers = loadLocalUsers().map(window.SecurityPolicy.toPublicUser);
      adminAudit = { events: localSecurityEvents, activeLocks: localLoginGuard.activeLockCount() };
    }
    renderAdminPanel();
  }

  function renderAdminPanel() {
    if (!currentUser || currentUser.role !== 'SUPERADMIN') return;
    const kpiBox = document.getElementById('adminKpis');
    const tbody = document.getElementById('adminUsersTable');
    const auditEl = document.getElementById('adminAuditList');
    if (!kpiBox || !tbody || !auditEl) return;

    const totalUsers = adminUsers.length;
    const activeUsers = adminUsers.filter((u) => u.active).length;
    const blockedUsers = totalUsers - activeUsers;
    const totalAgreed = allOrders.reduce((s, o) => s + (Number(o.agreedPrice) || 0), 0);
    const blockedEvents = (adminAudit.events || []).filter((e) => /BLOCK|403|429|409|FORBIDDEN/i.test(e.type)).length;

    kpiBox.innerHTML = `
      <div class="kpi-card">
        <div class="kpi-top">
          <div class="kpi-head-row"><span class="tf-icon-pill purple">${ICONS.users}</span><span class="kpi-label">Tizim hisoblari (RBAC)</span></div>
          <span class="status-pill role-SUPERADMIN">3 rol</span>
        </div>
        <div class="kpi-value mono">${totalUsers} ta</div>
        <div class="kpi-foot"><span>Faol: <strong>${activeUsers}</strong></span><span>Bloklangan: <strong>${blockedUsers}</strong></span></div>
      </div>
      <div class="kpi-card">
        <div class="kpi-top">
          <div class="kpi-head-row"><span class="tf-icon-pill emerald">${ICONS.wallet}</span><span class="kpi-label">Servis aylanmasi</span></div>
          <span class="status-pill st-IN_PROGRESS">${allOrders.length} buyurtma</span>
        </div>
        <div class="kpi-value mono">${formatShortMoney(totalAgreed)}</div>
        <div class="kpi-foot"><span>Tasdiqlangan smeta</span><span>Malika A39</span></div>
      </div>
      <div class="kpi-card">
        <div class="kpi-top">
          <div class="kpi-head-row"><span class="tf-icon-pill amber">${ICONS.shield}</span><span class="kpi-label">Xavfsizlik hodisalari</span></div>
          <span class="status-pill ${blockedEvents ? 'st-ESTIMATE_REJECTED' : 'st-IN_PROGRESS'}">${blockedEvents} blok</span>
        </div>
        <div class="kpi-value mono">${(adminAudit.events || []).length} yozuv</div>
        <div class="kpi-foot"><span>Faol Brute-Force qulf:</span><span class="mono">${adminAudit.activeLocks || 0}</span></div>
      </div>
      <div class="kpi-card">
        <div class="kpi-top">
          <div class="kpi-head-row"><span class="tf-icon-pill brand">${ICONS.server}</span><span class="kpi-label">Himoya va Baza</span></div>
          <span class="status-pill st-IN_PROGRESS">6 qatlam</span>
        </div>
        <div class="kpi-value" style="font-size:17px;">${apiOnline ? 'Neon Postgres API' : 'Web Engine'}</div>
        <div class="kpi-foot"><span>Salted SHA-256 · HMAC</span><span>Strict CSP</span></div>
      </div>
    `;

    tbody.innerHTML = adminUsers
      .map((u) => {
        const isSelf = u.login === 'superadmin' || u.login === currentUser.login;
        const roleBadge =
          u.role === 'SUPERADMIN'
            ? `<span class="tf-inline-pill-icon">${ICONS.crown}<span>SUPERADMIN</span></span>`
            : u.role === 'USTA'
            ? `<span class="tf-inline-pill-icon">${ICONS.wrench}<span>USTA</span></span>`
            : `<span class="tf-inline-pill-icon">${ICONS.user}<span>MIJOZ</span></span>`;
        return `
          <tr>
            <td class="mono" style="font-weight:700;">${esc(u.login)}</td>
            <td><strong>${esc(u.fullName)}</strong><div class="muted-sm">${esc(u.phone || '')}</div></td>
            <td><span class="status-pill role-${esc(u.role)}">${roleBadge}</span></td>
            <td><span class="status-pill ${u.active ? 'st-IN_PROGRESS' : 'st-ESTIMATE_REJECTED'}">${u.active ? 'Faol' : 'Bloklangan'}</span></td>
            <td style="text-align:right;">
              ${
                isSelf
                  ? '<span class="muted-sm">Himoyalangan</span>'
                  : `<button type="button" class="btn btn-sm ${u.active ? 'btn-secondary' : 'btn-success'}" data-action="admin-toggle-user" data-login="${esc(u.login)}">${u.active ? 'Bloklash' : 'Faollashtirish'}</button>`
              }
            </td>
          </tr>
        `;
      })
      .join('');

    const evs = adminAudit.events || [];
    auditEl.innerHTML = evs.length
      ? evs
          .slice(0, 12)
          .map(
            (ev) => `
          <div class="history-entry" style="justify-content:space-between;">
            <span><strong class="mono">${esc(ev.type)}</strong> · <span class="mono">${esc(ev.actor)}</span> — ${esc(ev.detail)}</span>
            <span class="mono muted-sm">${esc(formatTime(ev.at))}</span>
          </div>
        `
          )
          .join('')
      : '<div class="sec-item muted-sm">Hozircha audit hodisalari qayd etilmagan.</div>';

    populateAdminSettingsForm();
  }

  function normalizeClientSettings(input) {
    const base = siteSettings;
    const phone = window.SecurityPolicy.sanitizeText(input.phone ?? base.phone, 32) || base.phone;
    const rawTg = window.SecurityPolicy.sanitizeText(input.telegram ?? base.telegram, 90) || base.telegram;
    const rawIg = window.SecurityPolicy.sanitizeText(input.instagram ?? base.instagram, 90) || base.instagram;
    const address = window.SecurityPolicy.sanitizeText(input.address ?? base.address, 140) || base.address;
    const landmark = window.SecurityPolicy.sanitizeText(input.landmark ?? base.landmark, 100) || base.landmark;
    const workHours = window.SecurityPolicy.sanitizeText(input.workHours ?? base.workHours, 80) || base.workHours;
    const rawMap = window.SecurityPolicy.sanitizeText(input.mapUrl ?? base.mapUrl, 220) || base.mapUrl;

    const tgHandle = rawTg
      .replace(/^https?:\/\/(www\.)?t\.me\//i, '')
      .replace(/^@+/, '')
      .replace(/[^a-zA-Z0-9_]/g, '');
    const igHandle = rawIg
      .replace(/^https?:\/\/(www\.)?instagram\.com\//i, '')
      .replace(/\/+$/, '')
      .replace(/^@+/, '')
      .replace(/[^a-zA-Z0-9._]/g, '');

    return {
      phone,
      telegram: tgHandle ? `@${tgHandle}` : base.telegram,
      telegramUrl: tgHandle ? `https://t.me/${tgHandle}` : base.telegramUrl,
      instagram: igHandle ? `@${igHandle}` : base.instagram,
      instagramUrl: igHandle ? `https://instagram.com/${igHandle}` : base.instagramUrl,
      address,
      landmark,
      workHours,
      mapUrl: /^https?:\/\//i.test(rawMap) ? rawMap : base.mapUrl
    };
  }

  function renderSiteSettings() {
    const s = siteSettings;
    const telHref = 'tel:' + String(s.phone || '').replace(/[^\d+]/g, '');

    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };
    const setHref = (id, url) => {
      const el = document.getElementById(id);
      if (el && url) el.setAttribute('href', url);
    };

    setTxt('headerPhoneText', s.phone);
    setHref('headerPhonePill', telHref);
    setTxt('ctaPhoneText', s.phone);
    setHref('ctaPhoneBtn', telHref);

    setTxt('contactAddressFull', s.address);
    setTxt('contactLandmark', s.landmark);
    setTxt('contactWorkHours', s.workHours);

    setTxt('contactPhoneText', s.phone);
    setHref('contactPhoneLink', telHref);

    setTxt('contactTelegramText', s.telegram);
    setHref('contactTelegramLink', s.telegramUrl);

    setTxt('contactInstagramText', s.instagram);
    setHref('contactInstagramLink', s.instagramUrl);

    setHref('contactMapLink', s.mapUrl);

    setHref('footerPhoneIconLink', telHref);
    setHref('footerTelegramLink', s.telegramUrl);
    setHref('footerInstagramLink', s.instagramUrl);
    setTxt('footerAddressStrip', `${s.address} · ${s.workHours}`);
    setTxt('footerPhonePillLink', s.phone);
    setHref('footerPhonePillLink', telHref);
    setTxt('footerTelegramPillLink', s.telegram);
    setHref('footerTelegramPillLink', s.telegramUrl);
    setTxt('footerInstagramPillLink', s.instagram);
    setHref('footerInstagramPillLink', s.instagramUrl);
  }

  function populateAdminSettingsForm() {
    const s = siteSettings;
    const map = {
      setPhone: s.phone,
      setTelegram: s.telegram,
      setInstagram: s.instagram,
      setAddress: s.address,
      setLandmark: s.landmark,
      setWorkHours: s.workHours,
      setMapUrl: s.mapUrl
    };
    for (const [id, val] of Object.entries(map)) {
      const el = document.getElementById(id);
      if (el) el.value = val || '';
    }
  }

  async function completeOfficialTelegramAuth(tgUser) {
    if (!tgUser || !tgUser.hash) return;
    const errBox = document.getElementById('authErrorBox');
    if (errBox) errBox.hidden = true;
    try {
      const res = await fetch('./api/auth/telegram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(tgUser)
      });
      const result = await res.json();
      if (!res.ok) {
        if (errBox) {
          errBox.textContent = result.message || 'Telegram orqali kirishda xatolik.';
          errBox.hidden = false;
        }
        showToast(result.message || 'Telegram orqali kirishda xatolik.', true);
        return;
      }
      saveSession(result.user, result.token);
      viewingLandingWhileLoggedIn = false;
      closeAuthModal();
      activeStaffTab = 'orders';
      await enterWorkspace();
      showToast(result.message || `Xush kelibsiz, ${result.user.fullName}!`, false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      if (errBox) {
        errBox.textContent = 'Telegram serveri bilan bog‘lanishda xatolik yuz berdi.';
        errBox.hidden = false;
      }
    }
  }

  function startOfficialTelegramOAuth() {
    if (!telegramOAuthConfig.enabled || !telegramOAuthConfig.botId) {
      switchAuthMode('telegram');
      return;
    }

    const origin = window.location.origin;
    const returnTo = `${origin}${window.location.pathname}`;
    const authUrl =
      `https://oauth.telegram.org/auth?bot_id=${encodeURIComponent(telegramOAuthConfig.botId)}` +
      `&origin=${encodeURIComponent(origin)}` +
      `&embed=1&request_access=write&return_to=${encodeURIComponent(returnTo)}`;

    const w = 550;
    const h = 480;
    const left = Math.max(0, Math.round((window.screen.width - w) / 2));
    const top = Math.max(0, Math.round((window.screen.height - h) / 2));
    const popup = window.open(authUrl, 'techfix_telegram_oauth', `width=${w},height=${h},left=${left},top=${top},status=0,location=0,menubar=0,toolbar=0`);
    if (!popup) {
      window.location.href = authUrl;
    }
  }

  function mountOfficialTelegramWidget() {
    const labelEl = document.getElementById('openTgAuthLabel');
    const wrap = document.getElementById('tgOfficialWidgetWrap');
    const btn = document.getElementById('openTgAuthBtn');
    if (wrap) wrap.hidden = true;
    if (btn && !IS_ADMIN_ROUTE) btn.hidden = false;

    if (telegramOAuthConfig.enabled && telegramOAuthConfig.botUsername) {
      if (labelEl) labelEl.textContent = `Telegram orqali kirish (@${telegramOAuthConfig.botUsername})`;
    } else if (labelEl) {
      labelEl.textContent = 'Telegram orqali tezkor kirish';
    }

    window.onTelegramAuth = completeOfficialTelegramAuth;

    if (!telegramMessageListenerBound) {
      telegramMessageListenerBound = true;
      window.addEventListener('message', (event) => {
        if (event.origin !== 'https://oauth.telegram.org') return;
        try {
          const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
          if (data && data.event === 'auth_result' && data.result) {
            completeOfficialTelegramAuth(data.result);
          }
        } catch {}
      });
    }
  }

  async function checkTelegramHashCallback() {
    const hash = window.location.hash || '';
    const match = hash.match(/tgAuthResult=([^&]+)/);
    if (!match) return false;
    try {
      const b64 = match[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
      const jsonStr = decodeURIComponent(escape(window.atob(padded)));
      const tgUser = JSON.parse(jsonStr);
      if (window.history && window.history.replaceState) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
      await completeOfficialTelegramAuth(tgUser);
      return true;
    } catch {
      return false;
    }
  }

  async function fetchSiteSettings() {
    if (apiOnline) {
      try {
        const res = await fetch('./api/settings');
        if (res.ok) {
          const data = await res.json();
          if (data && data.settings) {
            siteSettings = { ...siteSettings, ...data.settings };
          }
          if (data && data.telegramOAuth) {
            telegramOAuthConfig = {
              enabled: Boolean(data.telegramOAuth.enabled),
              botUsername: String(data.telegramOAuth.botUsername || ''),
              botId: String(data.telegramOAuth.botId || '')
            };
          }
        }
      } catch {}
    } else {
      try {
        const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
        if (raw) siteSettings = { ...siteSettings, ...JSON.parse(raw) };
      } catch {}
    }
    renderSiteSettings();
    mountOfficialTelegramWidget();
  }

  async function handleSaveSettings(event) {
    event.preventDefault();
    if (!currentUser || currentUser.role !== 'SUPERADMIN') return;
    const payload = {
      phone: document.getElementById('setPhone').value.trim(),
      telegram: document.getElementById('setTelegram').value.trim(),
      instagram: document.getElementById('setInstagram').value.trim(),
      address: document.getElementById('setAddress').value.trim(),
      landmark: document.getElementById('setLandmark').value.trim(),
      workHours: document.getElementById('setWorkHours').value.trim(),
      mapUrl: document.getElementById('setMapUrl').value.trim()
    };

    if (apiOnline) {
      const res = await fetch('./api/admin/settings', {
        method: 'PUT',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.message || 'Sozlamalarni saqlashda xatolik.', true);
        return;
      }
      siteSettings = { ...siteSettings, ...data.settings };
      renderSiteSettings();
      await fetchAdminData();
      showToast(data.message, false);
      return;
    }

    siteSettings = normalizeClientSettings(payload);
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(siteSettings));
    } catch {}
    recordLocalSecEvent('ADMIN_SETTINGS_UPDATED', currentUser.login, `Aloqa va manzil yangilandi: ${siteSettings.phone}`);
    renderSiteSettings();
    await fetchAdminData();
    showToast('Sayt bog‘lanish ma’lumotlari va manzil yangilandi!', false);
  }

  async function handleCreateUser(event) {
    event.preventDefault();
    if (!currentUser || currentUser.role !== 'SUPERADMIN') return;
    const payload = {
      fullName: document.getElementById('newUserName').value.trim(),
      role: document.getElementById('newUserRole').value,
      login: document.getElementById('newUserLogin').value.trim().toLowerCase(),
      password: document.getElementById('newUserPass').value,
      phone: document.getElementById('newUserPhone').value.trim()
    };

    if (apiOnline) {
      const res = await fetch('./api/admin/users', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.message || 'Hisob yaratilmadi.', true);
        return;
      }
      showToast(data.message, false);
      event.target.reset();
      await fetchAdminData();
      return;
    }

    const users = loadLocalUsers();
    const created = await window.SecurityPolicy.createAccountRecord(payload, users);
    if (!created.accepted) {
      showToast(created.message, true);
      return;
    }
    users.push(created.account);
    saveLocalUsers(users);
    recordLocalSecEvent('ADMIN_USER_CREATED', currentUser.login, `Yangi ${created.account.role} hisobi: ${created.account.login}`);
    showToast(`Yangi ${created.account.role} hisobi («${created.account.login}») yaratildi.`, false);
    event.target.reset();
    await fetchAdminData();
  }

  async function toggleUserStatus(targetLogin) {
    if (!currentUser || currentUser.role !== 'SUPERADMIN') return;
    if (apiOnline) {
      const res = await fetch(`./api/admin/users/${encodeURIComponent(targetLogin)}/toggle`, {
        method: 'POST',
        headers: authHeaders()
      });
      const data = await res.json();
      showToast(data.message || 'Holat yangilandi.', !res.ok);
      await fetchAdminData();
      return;
    }

    if (targetLogin === 'superadmin') return;
    const users = loadLocalUsers();
    const target = users.find((u) => u.login === targetLogin);
    if (!target) return;
    target.active = target.active === false;
    saveLocalUsers(users);
    recordLocalSecEvent('ADMIN_USER_STATUS', currentUser.login, `${target.login} -> ${target.active ? 'Faol' : 'Bloklangan'}`);
    showToast(`${target.fullName} ${target.active ? 'faollashtirildi' : 'bloklandi'}.`, false);
    await fetchAdminData();
  }

  async function unlockBruteForceLocks() {
    if (!currentUser || currentUser.role !== 'SUPERADMIN') return;
    if (apiOnline) {
      const res = await fetch('./api/admin/unlock', { method: 'POST', headers: authHeaders() });
      const data = await res.json();
      showToast(data.message, !res.ok);
      await fetchAdminData();
      return;
    }
    localLoginGuard.clearAll();
    recordLocalSecEvent('ADMIN_UNLOCK_LOCKS', currentUser.login, 'Brute-Force qulflari tozalandi');
    showToast('Barcha Brute-Force qulflari tozalandi.', false);
    await fetchAdminData();
  }

  // ==================== DATA & FILTERING ====================
  function applyClientFilter() {
    const q = searchQuery.trim().toLowerCase();
    orders = allOrders.filter((o) => {
      const matchQuery =
        !q ||
        o.id.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerPhone.toLowerCase().includes(q) ||
        o.deviceModel.toLowerCase().includes(q);
      if (!matchQuery) return false;
      if (activeFilter === 'PENDING') {
        return (
          o.status === 'WAITING_APPROVAL' ||
          o.status === 'WAITING_REAPPROVAL' ||
          o.status === 'ESTIMATE_REJECTED'
        );
      }
      if (activeFilter === 'ACTIVE') {
        return (
          o.status === 'IN_PROGRESS' ||
          o.status === 'IN_PROGRESS_PARTIAL' ||
          o.status === 'COMPLETED'
        );
      }
      return true;
    });

    if (!orders.find((o) => o.id === selectedOrderId) && orders.length > 0) {
      selectedOrderId = orders[0].id;
    }
  }

  async function fetchOrders() {
    if (!currentUser) return;
    if (apiOnline) {
      const res = await fetch('./api/orders', { headers: authHeaders() });
      if (res.status === 401) {
        clearSession();
        updateShellVisibility();
        return;
      }
      const data = await res.json();
      allOrders = data.orders || [];
    } else {
      allOrders = loadLocalStore()
        .filter((o) => window.SecurityPolicy.canAccessOrder(currentUser, o))
        .map(enrichLocalOrder);
    }

    // Mijozda faqat 1 ta buyurtma bo'lsa yon ro'yxatni yashirib ekran toza qilinadi
    const sidebar = document.getElementById('ordersSidebar');
    const layout = document.getElementById('ordersLayout');
    if (currentUser.role === 'MIJOZ' && allOrders.length <= 1) {
      sidebar.hidden = true;
      layout.classList.add('single-col');
    } else {
      sidebar.hidden = false;
      layout.classList.remove('single-col');
    }

    applyClientFilter();
    renderAll();
  }

  function getSelectedOrder() {
    return (
      orders.find((o) => o.id === selectedOrderId) ||
      allOrders.find((o) => o.id === selectedOrderId) ||
      allOrders[0] ||
      null
    );
  }

  // ==================== USEFUL ANALYTICS DASHBOARD ====================
  function computeAnalytics(list) {
    const total = list.length;
    let agreedRevenue = 0;
    let pendingPipeline = 0;
    let partsTotal = 0;
    let laborTotal = 0;
    let durationSum = 0;
    let durationCount = 0;
    let approvedEstCount = 0;
    let decidedEstCount = 0;
    let phones = 0;
    let laptops = 0;

    const byStage = {
      registered: 0,
      waiting: 0,
      active: 0,
      rejected: 0,
      completed: 0
    };
    const techMap = new Map();

    for (const o of list) {
      if (o.deviceType === 'Noutbuk') laptops++;
      else phones++;

      agreedRevenue += Number(o.agreedPrice) || 0;

      if (o.status === 'REGISTERED') byStage.registered++;
      else if (o.status === 'WAITING_APPROVAL' || o.status === 'WAITING_REAPPROVAL') byStage.waiting++;
      else if (o.status === 'IN_PROGRESS' || o.status === 'IN_PROGRESS_PARTIAL') byStage.active++;
      else if (o.status === 'COMPLETED') byStage.completed++;
      else byStage.rejected++;

      const latest = o.estimates && o.estimates.length ? o.estimates[o.estimates.length - 1] : null;
      if (latest) {
        if (latest.status === 'PENDING') {
          pendingPipeline += Number(latest.totalPrice) || 0;
        }
        durationSum += Number(latest.durationHours) || 0;
        durationCount++;

        for (const item of latest.items || []) {
          const cat = String(item.category || '').toLowerCase();
          if (cat.includes('ish') || cat.includes('xizmat')) {
            laborTotal += Number(item.price) || 0;
          } else {
            partsTotal += Number(item.price) || 0;
          }
        }
      }

      for (const est of o.estimates || []) {
        if (est.status === 'APPROVED' || est.status === 'SUPERSEDED') {
          approvedEstCount++;
          decidedEstCount++;
        } else if (est.status === 'REJECTED') {
          decidedEstCount++;
        }
      }

      const tName = o.technicianName || 'Usta';
      const curT = techMap.get(tName) || { name: tName, count: 0, active: 0, revenue: 0 };
      curT.count++;
      if (o.status !== 'COMPLETED' && o.status !== 'READY_FOR_PICKUP_UNREPAIRED') curT.active++;
      curT.revenue += Number(o.agreedPrice) || 0;
      techMap.set(tName, curT);
    }

    const avgHours = durationCount ? (durationSum / durationCount).toFixed(1) : '0';
    const approvalRate = decidedEstCount ? Math.round((approvedEstCount / decidedEstCount) * 100) : 100;
    const avgTicket = total ? Math.round((agreedRevenue + pendingPipeline) / total) : 0;
    const costBase = partsTotal + laborTotal || 1;
    const partsPct = Math.round((partsTotal / costBase) * 100);
    const laborPct = 100 - partsPct;

    return {
      total,
      agreedRevenue,
      pendingPipeline,
      avgHours,
      approvalRate,
      avgTicket,
      partsTotal,
      laborTotal,
      partsPct,
      laborPct,
      phones,
      laptops,
      byStage,
      techs: Array.from(techMap.values())
    };
  }

  function renderStaffDashboard() {
    if (!currentUser || !isStaffRole(currentUser.role)) return;
    const kpiEl = document.getElementById('dashboardKpis');
    const widgetsEl = document.getElementById('dashboardWidgets');
    const countBadge = document.getElementById('staffOrderCount');
    if (countBadge) countBadge.textContent = String(allOrders.length);
    if (!kpiEl || !widgetsEl) return;

    const m = computeAnalytics(allOrders);
    const revShare = m.agreedRevenue + m.pendingPipeline > 0
      ? Math.round((m.agreedRevenue / (m.agreedRevenue + m.pendingPipeline)) * 100)
      : 0;

    kpiEl.innerHTML = `
      <div class="kpi-card">
        <div class="kpi-top">
          <div class="kpi-head-row"><span class="tf-icon-pill emerald">${ICONS.wallet}</span><span class="kpi-label">Tasdiqlangan tushum</span></div>
          <span class="status-pill st-IN_PROGRESS">${revShare}%</span>
        </div>
        <div class="kpi-value mono">${formatShortMoney(m.agreedRevenue)}</div>
        <div class="mini-bar"><div class="mini-bar-fill" style="width:${revShare}%;background:var(--emerald);"></div></div>
        <div class="kpi-foot"><span>Kutilayotgan smetalar:</span><strong class="mono">${formatShortMoney(m.pendingPipeline)}</strong></div>
      </div>

      <div class="kpi-card">
        <div class="kpi-top">
          <div class="kpi-head-row"><span class="tf-icon-pill brand">${ICONS.trending}</span><span class="kpi-label">Smeta tasdiqlanish ulushi</span></div>
          <span class="status-pill st-WAITING_APPROVAL">${m.byStage.waiting} navbat</span>
        </div>
        <div class="kpi-value jakarta">${m.approvalRate}%</div>
        <div class="mini-bar"><div class="mini-bar-fill" style="width:${m.approvalRate}%;"></div></div>
        <div class="kpi-foot"><span>O‘rtacha chek:</span><strong class="mono">${formatShortMoney(m.avgTicket)}</strong></div>
      </div>

      <div class="kpi-card">
        <div class="kpi-top">
          <div class="kpi-head-row"><span class="tf-icon-pill purple">${ICONS.clock}</span><span class="kpi-label">O‘rtacha ta’mir vaqti (SLA)</span></div>
          <span class="status-pill st-REGISTERED">${m.total} qurilma</span>
        </div>
        <div class="kpi-value jakarta">${m.avgHours} soat</div>
        <div class="mini-bar"><div class="mini-bar-fill" style="width:${Math.min(100, Number(m.avgHours) * 2)}%;background:var(--purple);"></div></div>
        <div class="kpi-foot"><span class="tf-inline-pill-icon">${ICONS.phone}<span>${m.phones} smartfon</span></span><span class="tf-inline-pill-icon">${ICONS.laptop}<span>${m.laptops} noutbuk</span></span></div>
      </div>

      <div class="kpi-card">
        <div class="kpi-top">
          <div class="kpi-head-row"><span class="tf-icon-pill amber">${ICONS.layers}</span><span class="kpi-label">Smeta tarkibi (Qism / Ish)</span></div>
          <span class="status-pill st-IN_PROGRESS">Shaffof</span>
        </div>
        <div class="kpi-value jakarta">${m.partsPct}% / ${m.laborPct}%</div>
        <div class="mini-bar"><div class="mini-bar-fill" style="width:${m.partsPct}%;background:var(--amber);"></div></div>
        <div class="kpi-foot"><span>Qism: ${formatShortMoney(m.partsTotal)}</span><span>Ish: ${formatShortMoney(m.laborTotal)}</span></div>
      </div>
    `;

    const pct = (n) => (m.total ? Math.round((n / m.total) * 100) : 0);
    const techRows = m.techs
      .map(
        (t) => `
        <div class="stat-tile">
          <div style="font-weight:700;font-size:12.8px;">${esc(t.name)}</div>
          <div class="muted-sm" style="margin-top:3px;">Faol: <strong>${t.active}</strong> / Jami: ${t.count} · <span class="mono">${formatShortMoney(t.revenue)}</span></div>
        </div>
      `
      )
      .join('');

    const urgentRows = allOrders
      .map((o) => {
        const latest = o.estimates && o.estimates.length ? o.estimates[o.estimates.length - 1] : null;
        let nextTask = 'Jarayonni kuzatish';
        let jumpTab = 'orders';
        if (o.status === 'REGISTERED') {
          nextTask = 'Smeta v1 kiritish kerak';
          jumpTab = 'technician';
        } else if (o.status === 'WAITING_APPROVAL' || o.status === 'WAITING_REAPPROVAL') {
          nextTask = `Mijoz tasdig‘i kutilmoqda (v${latest ? latest.version : 1})`;
          jumpTab = 'orders';
        } else if (o.status === 'IN_PROGRESS' || o.status === 'IN_PROGRESS_PARTIAL') {
          nextTask = 'Ta’mirni yakunlash mumkin';
          jumpTab = 'technician';
        } else if (o.status === 'ESTIMATE_REJECTED') {
          nextTask = 'Mijoz keyingi amali kutilmoqda';
          jumpTab = 'orders';
        } else if (o.status === 'COMPLETED') {
          nextTask = 'Topshirishga tayyor';
          jumpTab = 'orders';
        }
        return `
          <tr>
            <td class="mono" style="font-weight:700;color:var(--brand);">#${esc(o.id)}</td>
            <td><strong>${esc(o.deviceModel)}</strong><div class="muted-sm">${esc(o.customerName)}</div></td>
            <td><span class="status-pill st-${esc(o.status)}">${esc(o.statusLabel)}</span></td>
            <td class="mono">${latest ? formatMoney(latest.totalPrice) : '—'}</td>
            <td>${esc(nextTask)}</td>
            <td style="text-align:right;">
              <button type="button" class="btn btn-secondary btn-sm" data-action="jump-order" data-order-id="${esc(o.id)}" data-jump-tab="${jumpTab}">Ochish →</button>
            </td>
          </tr>
        `;
      })
      .join('');

    widgetsEl.innerHTML = `
      <div class="card">
        <div class="card-title jakarta">
          <span>Jarayon voronkasi</span>
          <span class="muted-sm">${m.total} ta buyurtma</span>
        </div>
        <div class="metric-list">
          <div class="metric-row">
            <div class="metric-row-head"><span>1. Diagnostika navbatida</span><span class="mono">${m.byStage.registered} ta (${pct(m.byStage.registered)}%)</span></div>
            <div class="mini-bar"><div class="mini-bar-fill" style="width:${pct(m.byStage.registered)}%;"></div></div>
          </div>
          <div class="metric-row">
            <div class="metric-row-head"><span>2. Mijoz tasdig‘ini kutmoqda</span><span class="mono">${m.byStage.waiting} ta (${pct(m.byStage.waiting)}%)</span></div>
            <div class="mini-bar"><div class="mini-bar-fill" style="width:${pct(m.byStage.waiting)}%;background:var(--amber);"></div></div>
          </div>
          <div class="metric-row">
            <div class="metric-row-head"><span>3. Ta’mirlash jarayonida</span><span class="mono">${m.byStage.active} ta (${pct(m.byStage.active)}%)</span></div>
            <div class="mini-bar"><div class="mini-bar-fill" style="width:${pct(m.byStage.active)}%;background:var(--emerald);"></div></div>
          </div>
          <div class="metric-row">
            <div class="metric-row-head"><span>4. Tayyor / Yakunlangan</span><span class="mono">${m.byStage.completed} ta (${pct(m.byStage.completed)}%)</span></div>
            <div class="mini-bar"><div class="mini-bar-fill" style="width:${pct(m.byStage.completed)}%;background:var(--purple);"></div></div>
          </div>
          <div class="metric-row">
            <div class="metric-row-head"><span>5. Rad etilgan / Voz kechilgan</span><span class="mono">${m.byStage.rejected} ta (${pct(m.byStage.rejected)}%)</span></div>
            <div class="mini-bar"><div class="mini-bar-fill" style="width:${pct(m.byStage.rejected)}%;background:var(--rose);"></div></div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-title jakarta">
          <span>Ustalar yuklamasi va xarajat nisbati</span>
          <span class="muted-sm">Jonli kesim</span>
        </div>
        <div class="muted-sm">Ehtiyot qismlar (${m.partsPct}%) vs Ish haqi (${m.laborPct}%)</div>
        <div class="stacked-bar">
          <div style="width:${m.partsPct}%;background:var(--brand);"></div>
          <div style="width:${m.laborPct}%;background:var(--emerald);"></div>
        </div>
        <div class="split-grid">${techRows}</div>
      </div>

      <div class="card dash-full">
        <div class="card-title jakarta">
          <span class="tf-title-with-icon"><span class="tf-icon-pill brand">${ICONS.zap}</span><span>Tezkor boshqaruv navbati</span></span>
          <span class="muted-sm">Har bir qurilma bo‘yicha keyingi aniq amal</span>
        </div>
        <div style="overflow-x:auto;">
          <table class="action-table">
            <thead>
              <tr><th>ID</th><th>Qurilma / Mijoz</th><th>Holat</th><th>So‘nggi smeta</th><th>Keyingi amal</th><th></th></tr>
            </thead>
            <tbody>${urgentRows}</tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderCustomerDashboard() {
    if (!currentUser || currentUser.role !== 'MIJOZ') return;
    const box = document.getElementById('customerKpis');
    if (!box) return;
    const order = getSelectedOrder();
    if (!order) {
      box.innerHTML = '';
      return;
    }

    const progressMap = {
      REGISTERED: 20,
      WAITING_APPROVAL: 40,
      WAITING_REAPPROVAL: 55,
      ESTIMATE_REJECTED: 50,
      IN_PROGRESS: 75,
      IN_PROGRESS_PARTIAL: 75,
      READY_FOR_PICKUP_UNREPAIRED: 100,
      COMPLETED: 100
    };
    const pct = progressMap[order.status] || 25;
    const latest = order.estimates && order.estimates.length ? order.estimates[order.estimates.length - 1] : null;
    const pendingDelta =
      latest && latest.status === 'PENDING' && latest.priceDelta > 0
        ? `+${formatShortMoney(latest.priceDelta)} yangi taklif`
        : 'Qo‘shimcha to‘lov yo‘q';

    box.innerHTML = `
      <div class="kpi-card">
        <div class="kpi-top">
          <div class="kpi-head-row"><span class="tf-icon-pill emerald">${ICONS.trending}</span><span class="kpi-label">Jarayon tayyorligi</span></div>
          <strong class="mono">${pct}%</strong>
        </div>
        <div class="kpi-value jakarta" style="font-size:15.5px;">${esc(order.statusLabel)}</div>
        <div class="mini-bar"><div class="mini-bar-fill" style="width:${pct}%;background:var(--emerald);"></div></div>
      </div>

      <div class="kpi-card">
        <div class="kpi-top">
          <div class="kpi-head-row"><span class="tf-icon-pill brand">${ICONS.wallet}</span><span class="kpi-label">Tasdiqlangan narx</span></div>
          <span class="muted-sm">${esc(pendingDelta)}</span>
        </div>
        <div class="kpi-value mono">${order.agreedPrice ? formatMoney(order.agreedPrice) : 'Tasdiqlanmagan'}</div>
        <div class="kpi-foot"><span>Amaldagi versiya:</span><strong>${order.agreedVersion ? 'Smeta v' + order.agreedVersion : '—'}</strong></div>
      </div>

      <div class="kpi-card">
        <div class="kpi-top">
          <div class="kpi-head-row"><span class="tf-icon-pill purple">${ICONS.clock}</span><span class="kpi-label">Taxminiy muddat</span></div>
          <span class="muted-sm">Mas’ul usta</span>
        </div>
        <div class="kpi-value jakarta">${latest ? latest.durationHours + ' soat' : 'Diagnostika'}</div>
        <div class="kpi-foot"><span>${esc(order.technicianName)}</span></div>
      </div>

      <div class="kpi-card">
        <div class="kpi-top">
          <div class="kpi-head-row"><span class="tf-icon-pill amber">${ICONS.shield}</span><span class="kpi-label">Kafolat va hujjat</span></div>
          <span class="status-pill st-IN_PROGRESS">6 oy kafolat</span>
        </div>
        <div style="margin-top:4px;">
          <button type="button" class="btn btn-secondary btn-sm" data-action="open-receipt" data-order-id="${esc(order.id)}">${ICONS.fileText}<span>Elektron kvitansiya</span></button>
        </div>
        <div class="kpi-foot"><span>BR-P11 mijoz himoyasi faol</span></div>
      </div>
    `;
  }

  // ==================== ORDERS SIDEBAR & DETAIL ====================
  function renderSidebar() {
    const listEl = document.getElementById('orderList');
    const countLabel = document.getElementById('orderCountLabel');
    if (countLabel) countLabel.textContent = `${orders.length} ta`;
    if (!listEl) return;

    if (!orders.length) {
      listEl.innerHTML = '<div class="muted-sm" style="padding:10px 2px;">Buyurtma topilmadi.</div>';
      return;
    }

    listEl.innerHTML = orders
      .map((o) => {
        const isSel = o.id === selectedOrderId ? 'selected' : '';
        const icon = o.deviceType === 'Noutbuk' ? ICONS.laptop : ICONS.phone;
        const latest = o.estimates && o.estimates.length ? o.estimates[o.estimates.length - 1] : null;
        const priceHint = latest ? formatShortMoney(latest.totalPrice) : 'Diagnostika';
        return `
          <div class="order-item ${isSel}" data-action="select-order" data-order-id="${esc(o.id)}">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
              <span class="mono" style="font-size:12px;font-weight:800;color:var(--brand);">#${esc(o.id)}</span>
              <span class="status-pill st-${esc(o.status)}">${esc(o.status === 'WAITING_REAPPROVAL' ? 'Smeta v2' : o.status === 'WAITING_APPROVAL' ? 'Smeta v1' : o.status)}</span>
            </div>
            <div class="tf-inline-pill-icon" style="font-size:13.5px;font-weight:700;margin-top:5px;">${icon}<span>${esc(o.deviceModel)}</span></div>
            <div style="display:flex;justify-content:space-between;margin-top:4px;font-size:11.5px;color:var(--muted);">
              <span>${esc(o.customerName)}</span>
              <strong class="mono" style="color:var(--ink-2);">${esc(priceHint)}</strong>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderCustomerDetail() {
    const container = document.getElementById('customerOrderDetail');
    if (!container) return;
    const order = getSelectedOrder();
    if (!order) {
      container.innerHTML = '<div class="card muted-sm">Buyurtma topilmadi.</div>';
      return;
    }

    const hasEst = order.estimates && order.estimates.length > 0;
    const latest = hasEst ? order.estimates[order.estimates.length - 1] : null;
    const isRejected = order.status === 'ESTIMATE_REJECTED';
    const icon = order.deviceType === 'Noutbuk' ? ICONS.laptop : ICONS.phone;
    const visualSrc = getServiceVisualForOrder(order);
    const isCustomer = currentUser && currentUser.role === 'MIJOZ';
    if (isCustomer) updateWorkspaceHero();

    const s1 = 'done';
    const s2 = hasEst ? 'done' : 'active';
    const s3 = isRejected
      ? 'alert'
      : latest && latest.status === 'PENDING'
      ? 'active'
      : latest && (latest.status === 'APPROVED' || order.status === 'IN_PROGRESS_PARTIAL')
      ? 'done'
      : '';
    const s4 =
      order.status === 'IN_PROGRESS' || order.status === 'IN_PROGRESS_PARTIAL'
        ? 'active'
        : order.status === 'COMPLETED'
        ? 'done'
        : '';
    const s5 = order.status === 'COMPLETED' ? 'done' : '';

    let estimatesHtml = '';
    if (!hasEst) {
      estimatesHtml = `
        <div class="sod-notice tf-inline-pill-icon">${ICONS.cpu}<span>Qurilma diagnostika navbatida. Birlamchi smeta tayyorlanmoqda.</span></div>
      `;
    } else {
      const prevTitles =
        order.estimates.length >= 2
          ? new Set(order.estimates[order.estimates.length - 2].items.map((i) => i.title))
          : new Set();

      estimatesHtml = `
        <div class="compare-grid">
          ${order.estimates
            .map((est) => {
              const isLatestPending = est.version === latest.version && est.status === 'PENDING';
              const badgeHtml =
                est.status === 'APPROVED'
                  ? `<span class="status-pill st-IN_PROGRESS tf-inline-pill-icon">${ICONS.check}<span>Tasdiqlangan</span></span>`
                  : est.status === 'REJECTED'
                  ? `<span class="status-pill st-ESTIMATE_REJECTED tf-inline-pill-icon">${ICONS.x}<span>Rad etilgan</span></span>`
                  : est.status === 'SUPERSEDED'
                  ? '<span class="status-pill st-REGISTERED">Arxiv</span>'
                  : `<span class="status-pill st-WAITING_REAPPROVAL tf-inline-pill-icon">${ICONS.zap}<span>Tasdiq kutilmoqda</span></span>`;

              const rows = est.items
                .map((item) => {
                  const isNew = est.version === latest.version && est.version > 1 && !prevTitles.has(item.title);
                  return `
                    <tr class="${isNew ? 'new-item' : ''}">
                      <td>${isNew ? '<span class="new-tag">+YANGI</span>' : ''}${esc(item.title)}</td>
                      <td class="mono" style="text-align:right;font-weight:600;">${formatMoney(item.price)}</td>
                    </tr>
                  `;
                })
                .join('');

              const deltaHtml =
                est.priceDelta > 0
                  ? `<div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap;">
                      <span class="status-pill st-WAITING_REAPPROVAL">+${formatMoney(est.priceDelta)}</span>
                      <span class="status-pill st-WAITING_REAPPROVAL">+${esc(est.durationDeltaHours)} soat</span>
                    </div>`
                  : '';

              return `
                <div class="est-box ${isLatestPending ? 'latest-pending' : ''}">
                  <div>
                    <div class="box-head">
                      <strong class="jakarta" style="font-size:15px;">Smeta v${esc(est.version)}</strong>
                      ${badgeHtml}
                    </div>
                    <div class="muted-sm">${esc(est.diagnosticNote)}</div>
                    <table class="est-table"><tbody>${rows}</tbody></table>
                  </div>
                  <div style="margin-top:10px;">
                    <div style="display:flex;justify-content:space-between;align-items:baseline;">
                      <span class="muted-sm tf-inline-pill-icon">${ICONS.clock}<span>${esc(est.durationHours)} soat</span></span>
                      <strong class="mono" style="font-size:16px;">${formatMoney(est.totalPrice)}</strong>
                    </div>
                    ${deltaHtml}
                    ${
                      est.rejectionReason
                        ? `<div style="margin-top:6px;font-size:12px;color:var(--rose);font-weight:600;">Sabab: «${esc(est.rejectionReason)}»</div>`
                        : ''
                    }
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      `;
    }

    let decisionHtml = '';
    if (latest && latest.status === 'PENDING') {
      if (isCustomer) {
        decisionHtml = `
          <div class="decision-panel">
            <strong class="jakarta tf-title-with-icon" style="font-size:14.5px;">${ICONS.scale}<span>Smeta v${esc(latest.version)} bo‘yicha qaroringiz</span></strong>
            <div class="btn-group">
              <button type="button" class="btn btn-success" data-action="approve-est" data-order-id="${esc(order.id)}" data-version="${esc(latest.version)}">
                ${ICONS.check}<span>Tasdiqlash · ${formatMoney(latest.totalPrice)}</span>
              </button>
              <button type="button" class="btn btn-secondary" style="color:var(--rose);" data-action="toggle-reject">
                ${ICONS.x}<span>Rad etish</span>
              </button>
            </div>
            <div id="rejectFormWrap" hidden style="margin-top:12px;padding-top:12px;border-top:1px dashed var(--border-strong);">
              <label class="form-label" for="rejectReasonSelect">Rad etish sababi:</label>
              <select id="rejectReasonSelect" class="form-control" style="margin-bottom:8px;">
                <option value="Qo'shimcha xarajat shaxsiy budjetimdan oshib ketdi">Qo‘shimcha xarajat budjetdan yuqori</option>
                <option value="Qo'shimcha ta'mir muddati uzoq, qurilma tezroq kerak">Muddat uzoq, qurilma tezroq kerak</option>
                <option value="Faqat dastlabki smetadagi asosiy ish bajarilsa yetarli">Faqat dastlabki smeta ishi yetarli</option>
              </select>
              <button type="button" class="btn btn-danger btn-sm" data-action="reject-est" data-order-id="${esc(order.id)}" data-version="${esc(latest.version)}">
                Rad etishni tasdiqlash →
              </button>
            </div>
          </div>
        `;
      } else {
        decisionHtml = `
          <div class="sod-notice tf-inline-pill-icon">
            ${ICONS.lock}<span><strong>Majburiyatlar taqsimoti (RBAC):</strong> Smeta v${esc(latest.version)} mijoz (<strong>${esc(order.customerName)}</strong>) hisobidan tasdiqlanishi kutilmoqda. Usta mijoz o‘rniga qaror bera olmaydi.</span>
          </div>
        `;
      }
    } else if (order.status === 'ESTIMATE_REJECTED') {
      if (isCustomer) {
        const hasPrev = order.estimates && order.estimates.some((e, idx) => idx < order.estimates.length - 1 && (e.status === 'APPROVED' || e.status === 'SUPERSEDED'));
        const prevEst = hasPrev
          ? order.estimates.slice(0, -1).reverse().find((e) => e.status === 'APPROVED' || e.status === 'SUPERSEDED')
          : null;
        decisionHtml = `
          <div class="followup-panel">
            <strong class="jakarta tf-title-with-icon" style="font-size:14.5px;color:var(--rose);">${ICONS.x}<span>Smeta rad etildi — Keyingi amalni tanlang</span></strong>
            <div class="btn-group">
              ${
                prevEst
                  ? `<button type="button" class="btn btn-primary" data-action="followup" data-order-id="${esc(order.id)}" data-followup="CONTINUE_V1">
                      1. Faqat Smeta v${esc(prevEst.version)} (${formatMoney(prevEst.totalPrice)}) bo‘yicha davom etish
                    </button>`
                  : `<button type="button" class="btn btn-primary" data-action="followup" data-order-id="${esc(order.id)}" data-followup="REQUEST_ALTERNATIVE">
                      1. Arzonroq analog qism bilan qayta smeta so‘rash
                    </button>`
              }
              <button type="button" class="btn btn-secondary" data-action="followup" data-order-id="${esc(order.id)}" data-followup="CANCEL_AND_PICKUP">
                2. Ta’mirdan voz kechish va olib ketish
              </button>
            </div>
          </div>
        `;
      } else {
        decisionHtml = `<div class="sod-notice tf-inline-pill-icon">${ICONS.clock}<span>Mijoz smetani rad etgan — mijozning keyingi amal tanlovi kutilmoqda.</span></div>`;
      }
    }

    const historyRows = (order.history || [])
      .slice()
      .reverse()
      .map(
        (h) => `
        <div class="history-entry">
          <div class="actor-avatar av-${esc(h.actor)}">${actorShort(h.actor)}</div>
          <div style="flex:1;">${esc(h.detail)}</div>
          <span class="mono muted-sm">${esc(formatTime(h.at))}</span>
        </div>
      `
      )
      .join('');

    container.innerHTML = `
      <div class="card">
        <div class="tf-order-hero">
          <div>
            <div class="order-head" style="margin-bottom:10px;">
              <div>
                <div class="mono" style="font-size:11.5px;color:var(--brand);font-weight:800;">#${esc(order.id)} · ${esc(order.serialNumber)}</div>
                <h2 class="jakarta tf-title-with-icon" style="font-size:19.5px;margin-top:4px;">${icon}<span>${esc(order.deviceModel)}</span></h2>
              </div>
              <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
                <span class="status-pill st-${esc(order.status)}">${esc(order.statusLabel)}</span>
                <button type="button" class="btn btn-secondary btn-sm" data-action="open-receipt" data-order-id="${esc(order.id)}">${ICONS.fileText}<span>Kvitansiya</span></button>
              </div>
            </div>
            <div class="order-meta-strip" style="margin-bottom:0;background:var(--surface);">
              <span><strong>Mijoz:</strong> ${esc(order.customerName)} (${esc(order.customerPhone)})</span>
              <span><strong>Shikoyat:</strong> ${esc(order.complaint)}</span>
            </div>
          </div>
          <div class="tf-order-thumb">
            <img src="${esc(visualSrc)}" alt="${esc(order.deviceModel)}" loading="lazy" />
          </div>
        </div>

        <div class="timeline-steps">
          <div class="tl-step ${s1}">1. Qabul</div>
          <div class="tl-step ${s2}">2. Smeta</div>
          <div class="tl-step ${s3}">3. Rozilik</div>
          <div class="tl-step ${s4}">4. Ta’mir</div>
          <div class="tl-step ${s5}">5. Tayyor</div>
        </div>

        ${estimatesHtml}
        ${decisionHtml}

        <details class="audit-details">
          <summary class="audit-summary">Audit tarixi (${(order.history || []).length} ta yozuv)</summary>
          <div class="history-list">${historyRows}</div>
        </details>
      </div>
    `;
  }

  // ==================== TECHNICIAN PANEL ====================
  function renderTechnicianPanel() {
    if (!currentUser || !isStaffRole(currentUser.role)) return;
    const selectEl = document.getElementById('techOrderSelect');
    if (!selectEl) return;
    selectEl.innerHTML = allOrders
      .map(
        (o) =>
          `<option value="${esc(o.id)}" ${o.id === selectedOrderId ? 'selected' : ''}>#${esc(o.id)} — ${esc(o.deviceModel)} (${esc(o.customerName)})</option>`
      )
      .join('');

    const order = getSelectedOrder();
    const summaryEl = document.getElementById('techOrderSummary');
    const miniList = document.getElementById('techCurrentEstimates');
    if (!order) return;

    const nextVer = (order.estimates ? order.estimates.length : 0) + 1;
    summaryEl.innerHTML = `Holat: <strong>${esc(order.statusLabel)}</strong> · Keyingi: <strong class="mono" style="color:var(--brand);">Smeta v${nextVer}</strong>`;

    if (miniList) {
      miniList.innerHTML = (order.estimates || []).length
        ? order.estimates
            .map(
              (e) =>
                `<div class="sec-item" style="display:flex;justify-content:space-between;">
                  <span><strong>Smeta v${esc(e.version)}</strong> · ${esc(e.status)}</span>
                  <span class="mono">${formatMoney(e.totalPrice)}</span>
                </div>`
            )
            .join('')
        : '<div class="sec-item muted-sm">Hali smeta kiritilmagan.</div>';
    }
  }

  function renderAll() {
    if (!currentUser) return;
    renderAdminPanel();
    renderStaffDashboard();
    renderCustomerDashboard();
    renderSidebar();
    renderCustomerDetail();
    renderTechnicianPanel();
  }

  // ==================== MUTATIONS (RBAC ENFORCED) ====================
  async function mutateOrder(apiPath, actionCode, localMutator) {
    if (apiOnline) {
      const res = await fetch(apiPath.url, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(apiPath.body)
      });
      const data = await res.json();
      if (!res.ok && !data.decisionRecorded) {
        showToast(data.message || 'Amal rad etildi.', true);
        await fetchOrders();
        return;
      }
      showToast(data.message, !data.accepted);
      await fetchOrders();
      return;
    }

    const rawOrders = loadLocalStore();
    const target = rawOrders.find((o) => o.id === apiPath.orderId);
    const perm = window.SecurityPolicy.authorizeAction(currentUser, actionCode, target);
    if (!perm.allowed) {
      recordLocalSecEvent(perm.code, currentUser?.login, perm.message);
      showToast(perm.message, true);
      return;
    }

    const result = localMutator(target, rawOrders);
    if (result.accepted || result.decisionRecorded) {
      saveLocalStore(rawOrders);
    } else {
      recordLocalSecEvent(result.code || 'BR_P11_BLOCK', currentUser?.login, result.message);
    }
    showToast(result.message, !result.accepted);
    await fetchOrders();
  }

  function updateLiveTotal() {
    const p1 = Number(document.getElementById('estItem1Price')?.value) || 0;
    const p2 = Number(document.getElementById('estItem2Price')?.value) || 0;
    const el = document.getElementById('liveEstimateTotal');
    if (el) el.textContent = formatMoney(p1 + p2);
  }

  function fillSampleEstimate() {
    const order = getSelectedOrder();
    const isNext = order && order.estimates && order.estimates.length >= 1;
    if (isNext) {
      document.getElementById('estDiagNote').value = 'Ichki tekshiruvda quvvat kontrolleri eskirgani aniqlandi.';
      document.getElementById('estDuration').value = '30';
      document.getElementById('estItem1Title').value = order.estimates[0].items[0].title;
      document.getElementById('estItem1Price').value = String(order.estimates[0].items[0].price);
      document.getElementById('estItem2Title').value = 'Quvvat kontrolleri almashtirish';
      document.getElementById('estItem2Price').value = '320000';
    } else {
      document.getElementById('estDiagNote').value = 'Klaviatura shleyfi oksidlangan, tozalash va almashtirish kerak.';
      document.getElementById('estDuration').value = '18';
      document.getElementById('estItem1Title').value = 'Original klaviatura shleyfi';
      document.getElementById('estItem1Price').value = '450000';
      document.getElementById('estItem2Title').value = 'Ultratovushli tozalash xizmati';
      document.getElementById('estItem2Price').value = '200000';
    }
    updateLiveTotal();
  }

  async function submitNewEstimate(event) {
    event.preventDefault();
    const orderId = document.getElementById('techOrderSelect').value;
    selectedOrderId = orderId;
    const diagnosticNote = window.SecurityPolicy.sanitizeText(document.getElementById('estDiagNote').value, 220);
    const durationHours = Number(document.getElementById('estDuration').value);
    const items = [];
    const t1 = window.SecurityPolicy.sanitizeText(document.getElementById('estItem1Title').value, 100);
    const p1 = Number(document.getElementById('estItem1Price').value);
    const t2 = window.SecurityPolicy.sanitizeText(document.getElementById('estItem2Title').value, 100);
    const p2 = Number(document.getElementById('estItem2Price').value);
    if (t1) items.push({ title: t1, category: 'Ehtiyot qism', price: p1 });
    if (t2 && p2 > 0) items.push({ title: t2, category: 'Ish haqi', price: p2 });

    await mutateOrder(
      {
        orderId,
        url: `./api/orders/${orderId}/estimates`,
        body: { diagnosticNote, durationHours, items }
      },
      'CREATE_ESTIMATE',
      (order) =>
        window.EstimatePolicy.createEstimateVersion(order, {
          diagnosticNote,
          durationHours,
          items,
          technicianName: currentUser.fullName
        })
    );
  }

  async function registerOrder(event) {
    event.preventDefault();
    const payload = {
      customerName: window.SecurityPolicy.sanitizeText(document.getElementById('recName').value, 80),
      customerPhone: window.SecurityPolicy.sanitizeText(document.getElementById('recPhone').value, 30),
      deviceType: document.getElementById('recType').value === 'Noutbuk' ? 'Noutbuk' : 'Smartfon',
      deviceModel: window.SecurityPolicy.sanitizeText(document.getElementById('recModel').value, 90),
      serialNumber: window.SecurityPolicy.sanitizeText(document.getElementById('recSerial').value, 40),
      complaint: window.SecurityPolicy.sanitizeText(document.getElementById('recComplaint').value, 240)
    };

    if (apiOnline) {
      const res = await fetch('./api/orders', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      showToast(data.message, !res.ok);
      if (res.ok && data.order) {
        selectedOrderId = data.order.id;
        event.target.reset();
        switchStaffTab('orders');
      }
      await fetchOrders();
      return;
    }

    const perm = window.SecurityPolicy.authorizeAction(currentUser, 'CREATE_ORDER');
    if (!perm.allowed) {
      showToast(perm.message, true);
      return;
    }
    if (!payload.customerName || !payload.customerPhone || !payload.deviceModel || !payload.complaint) {
      showToast('Barcha majburiy maydonlarni to‘ldiring.', true);
      return;
    }

    const raw = loadLocalStore();
    const nextNum = 101 + raw.length;
    const now = new Date().toISOString();
    const newOrder = {
      id: `ORD-${nextNum}`,
      ownerLogin: null,
      ...payload,
      serialNumber: payload.serialNumber || `SN-${nextNum}`,
      technicianName: currentUser.fullName,
      createdAt: now,
      status: 'REGISTERED',
      statusLabel: window.EstimatePolicy.ORDER_STATUS_LABELS.REGISTERED,
      agreedVersion: null,
      agreedPrice: null,
      agreedDurationHours: null,
      estimates: [],
      history: [
        {
          at: now,
          actor: 'QABUL_XODIMI',
          action: 'BUYURTMA_OCHILDI',
          detail: `Qurilma qabul qilindi: ${payload.deviceModel}. Shikoyat: ${payload.complaint}`
        }
      ]
    };
    raw.unshift(newOrder);
    saveLocalStore(raw);
    selectedOrderId = newOrder.id;
    showToast(`Buyurtma #${newOrder.id} ro‘yxatga olindi.`, false);
    event.target.reset();
    switchStaffTab('orders');
    await fetchOrders();
  }

  async function resetDemo() {
    if (apiOnline) {
      const res = await fetch('./api/reset', { method: 'POST', headers: authHeaders() });
      const data = await res.json();
      showToast(data.message, !res.ok);
    } else {
      const perm = window.SecurityPolicy.authorizeAction(currentUser, 'CREATE_ORDER');
      if (!perm.allowed) {
        showToast(perm.message, true);
        return;
      }
      saveLocalStore(window.SeedOrders.getInitialOrders());
      if (currentUser.role === 'SUPERADMIN') {
        saveLocalUsers(window.SecurityPolicy.getDefaultAccounts());
      }
      showToast('Ma’lumotlar dastlabki holatga tiklandi.', false);
    }
    selectedOrderId = 'ORD-101';
    await fetchOrders();
    if (currentUser && currentUser.role === 'SUPERADMIN') {
      await fetchAdminData();
    }
  }

  // ==================== MODALS: SECURITY, TESTS (10/10), RECEIPT ====================
  async function openSecurityModal() {
    let protections = [
      'Salted SHA-256 parol xeshlash + Constant-Time solishtirish (ochiq parol yo‘q)',
      'HMAC-SHA256 imzolangan sessiya tokeni + HttpOnly SameSite=Strict cookie',
      'RBAC + Separation of Duties (Usta va Mijoz vakolatlari qat’iy ajratilgan)',
      'IDOR himoyasi (Mijoz boshqa mijoz buyurtmasini ko‘ra olmaydi)',
      'Brute-Force qalqoni (5 xato urinish -> 60s blokirovka) + IP Rate-Limit',
      'Strict CSP (script-src \'self\') + XSS escapeHtml + Prototype Pollution filtri'
    ];
    let events = localSecurityEvents;

    if (apiOnline && currentUser) {
      try {
        const res = await fetch('./api/security/audit', { headers: authHeaders() });
        if (res.ok) {
          const data = await res.json();
          protections = data.protections || protections;
          events = data.events || events;
        }
      } catch {}
    }

    const modal = document.getElementById('appModal');
    const content = document.getElementById('appModalContent');
    content.innerHTML = `
      <div class="box-head">
        <div>
          <div class="mono" style="font-size:11px;color:var(--emerald);font-weight:800;">CYBER UNIVERSITY · KIBERXAVFSIZLIK ARXITEKTURASI</div>
          <h3 class="jakarta tf-title-with-icon" style="font-size:18px;margin-top:3px;"><span class="tf-icon-pill emerald">${ICONS.shield}</span><span>Faol Xavfsizlik Qatlamlari (6 qatlam)</span></h3>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-action="close-modal">${ICONS.x}</button>
      </div>
      <div>
        ${protections.map((p) => `<div class="test-row"><span><strong>✓ FAOL</strong> · ${esc(p)}</span></div>`).join('')}
      </div>
      <div style="margin-top:14px;">
        <strong style="font-size:13px;">Oxirgi xavfsizlik hodisalari:</strong>
        ${
          events.length
            ? events
                .slice(0, 6)
                .map(
                  (e) =>
                    `<div class="sec-item" style="display:flex;justify-content:space-between;gap:8px;">
                      <span><strong>${esc(e.type)}</strong> (${esc(e.actor)}): ${esc(e.detail)}</span>
                      <span class="mono muted-sm">${esc(formatTime(e.at))}</span>
                    </div>`
                )
                .join('')
            : '<div class="sec-item muted-sm">Sessiya davomida shubhali hodisa qayd etilmadi.</div>'
        }
      </div>
    `;
    modal.classList.add('open');
  }

  async function openTestModal() {
    const P = window.EstimatePolicy;
    const S = window.SecurityPolicy;
    const clone = () => JSON.parse(JSON.stringify(window.SeedOrders.getInitialOrders()[0]));
    const results = [];

    const runCase = async (name, fn) => {
      const t0 = performance.now();
      await fn();
      results.push({ name, ms: (performance.now() - t0).toFixed(2) });
    };

    await runCase('TEST-01 [QABUL]: Smeta v2 tasdiqlanganda IN_PROGRESS (1 650 000 so‘m)', () => {
      const o = clone();
      const r = P.evaluateCustomerDecision(o, { decision: 'APPROVE', version: 2 });
      if (!r.accepted || o.status !== 'IN_PROGRESS') throw new Error('Fail');
    });

    await runCase('TEST-02 [RAD ETISH]: Smeta v2 rad etilganda ESTIMATE_REJECTED + CONTINUE_V1', () => {
      const o = clone();
      const r = P.evaluateCustomerDecision(o, { decision: 'REJECT', version: 2, reason: 'Budjetdan yuqori' });
      if (r.code !== 'ESTIMATE_REJECTED' || !r.nextActions.length) throw new Error('Fail');
    });

    await runCase('TEST-03 [FOLLOW-UP v3+]: Oxirgi tasdiqlangan smeta versiyasi dinamik tiklanadi', () => {
      const o = clone();
      P.evaluateCustomerDecision(o, { decision: 'APPROVE', version: 2 });
      P.createEstimateVersion(o, { diagnosticNote: 'v3', durationHours: 48, items: [{ title: 'Plata', price: 2100000 }] });
      P.evaluateCustomerDecision(o, { decision: 'REJECT', version: 3, reason: 'Qimmat' });
      const f = P.applyFollowUpAction(o, 'CONTINUE_V1');
      if (!f.accepted || o.agreedVersion !== 2 || o.agreedPrice !== 1650000) throw new Error('Fail');
    });

    await runCase('TEST-04 [409 HIMOYA]: Tasdiqlanmagan smetada usta ishni davom ettira olmaydi', () => {
      const o = clone();
      const g = P.advanceRepairStatus(o, 'COMPLETED');
      if (g.accepted || g.code !== 'ERR_UNAPPROVED_ESTIMATE') throw new Error('Fail');
    });

    await runCase('TEST-05 [ESKIRGAN VERSIYA]: Smeta v2 borligida v1 ni tasdiqlash rad etiladi', () => {
      const o = clone();
      const g = P.evaluateCustomerDecision(o, { decision: 'APPROVE', version: 1 });
      if (g.accepted || g.code !== 'ERR_OUTDATED_VERSION') throw new Error('Fail');
    });

    await runCase('TEST-06 [VALIDATSIYA]: Sababsiz rad etish ERR_REASON_REQUIRED bilan to‘xtatiladi', () => {
      const o = clone();
      const g = P.evaluateCustomerDecision(o, { decision: 'REJECT', version: 2, reason: '' });
      if (g.accepted || g.code !== 'ERR_REASON_REQUIRED') throw new Error('Fail');
    });

    await runCase('SEC-01 [SHA-256 AUTH]: Salted SHA-256 xeshlash va xato parolni 401 bilan rad etish ishlaydi', async () => {
      const h1 = await S.sha256HexAsync('test_salt:sample_secret');
      const h2 = await S.sha256HexAsync('test_salt:other_secret');
      const bad = await S.verifyCredentials('unknown_user', 'wrong_pass', S.createLoginGuard(), 't');
      if (h1.length !== 64 || h1 === h2 || bad.accepted || bad.status !== 401) throw new Error('Fail');
    });

    await runCase('SEC-02 [RBAC & SoD]: Mijoz smeta tuza olmaydi, Usta mijoz o‘rniga tasdiqlay olmaydi', () => {
      const o = clone();
      const p1 = S.authorizeAction({ login: 'jasur', role: 'MIJOZ' }, 'CREATE_ESTIMATE', o);
      const p2 = S.authorizeAction({ login: 'usta', role: 'USTA' }, 'CUSTOMER_DECISION', o);
      if (p1.allowed || p2.allowed) throw new Error('Fail');
    });

    await runCase('SEC-03 [IDOR HIMOYA]: Jasur boshqa mijoz (Madina #ORD-102) buyurtmasini ko‘ra olmaydi', () => {
      const ord102 = window.SeedOrders.getInitialOrders()[1];
      const allowed = S.canAccessOrder({ login: 'jasur', role: 'MIJOZ', phone: '+998 90 123 45 67' }, ord102);
      if (allowed) throw new Error('Fail');
    });

    await runCase('SEC-04 [BRUTE-FORCE & XSS]: 5 xato parolda 429 blokirovka va XSS teglar tozalanadi', async () => {
      const g = S.createLoginGuard();
      let last;
      for (let i = 0; i < 5; i++) last = await S.verifyCredentials('usta', 'wrong', g, 'ip1');
      const clean = S.escapeHtml('<script>alert(1)</script>');
      if (last.status !== 429 || clean.includes('<script>')) throw new Error('Fail');
    });

    await runCase('SEC-05 [SUPERADMIN RBAC]: Usta /admin boshqaruviga kira olmaydi (403), SuperAdmin kira oladi', () => {
      const uDeny = S.authorizeAction({ login: 'usta', role: 'USTA' }, 'MANAGE_USERS');
      const aAllow = S.authorizeAction({ login: 'superadmin', role: 'SUPERADMIN' }, 'MANAGE_USERS');
      const aSod = S.authorizeAction({ login: 'superadmin', role: 'SUPERADMIN' }, 'CUSTOMER_DECISION', clone());
      if (uDeny.allowed || !aAllow.allowed || aSod.allowed) throw new Error('Fail');
    });

    await runCase('SEC-06 [USER MGMT]: SuperAdmin yangi hisob yaratib bloklaganda kirish 403 bilan rad etiladi', async () => {
      const users = S.getDefaultAccounts();
      const created = await S.createAccountRecord(
        { login: 'test.usta', password: 'SamplePass99', role: 'USTA', fullName: 'Sinov Usta' },
        users
      );
      if (!created.accepted) throw new Error('Fail create');
      created.account.active = false;
      users.push(created.account);
      const blocked = await S.verifyCredentials('test.usta', 'SamplePass99', S.createLoginGuard(), 't', users);
      if (blocked.accepted || blocked.code !== 'ERR_ACCOUNT_DISABLED') throw new Error('Fail disable');
    });

    const modal = document.getElementById('appModal');
    const content = document.getElementById('appModalContent');
    content.innerHTML = `
      <div class="box-head">
        <div>
          <div class="mono" style="font-size:11px;color:var(--emerald);font-weight:800;">DIK1305 · BIZNES QOIDA VA KIBERXAVFSIZLIK TESTLARI</div>
          <h3 class="jakarta tf-title-with-icon" style="font-size:18px;margin-top:3px;"><span class="tf-icon-pill emerald">${ICONS.check}</span><span>${results.length} / ${results.length} Avtomatik Test Muvaffaqiyatli</span></h3>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-action="close-modal">${ICONS.x}</button>
      </div>
      ${results
        .map(
          (r) => `
        <div class="test-row">
          <span><strong>✓ PASS</strong> · ${esc(r.name)}</span>
          <span class="mono" style="font-size:11px;color:var(--emerald);">${esc(r.ms)} ms</span>
        </div>
      `
        )
        .join('')}
    `;
    modal.classList.add('open');
  }

  function openReceiptModal(orderId) {
    const order = allOrders.find((o) => o.id === orderId) || getSelectedOrder();
    if (!order) return;
    const modal = document.getElementById('appModal');
    const content = document.getElementById('appModalContent');
    content.innerHTML = `
      <div class="box-head" style="border-bottom:1px dashed var(--border-strong);padding-bottom:10px;">
        <div>
          <div class="mono" style="font-size:11px;color:var(--brand);font-weight:800;">TECHFIX SERVIS MARKAZI · ELEKTRON KVITANSIYA</div>
          <h3 class="jakarta" style="font-size:19px;">Buyurtma #${esc(order.id)}</h3>
        </div>
        <span class="status-pill st-${esc(order.status)}">${esc(order.statusLabel)}</span>
      </div>
      <div class="split-grid" style="font-size:12.8px;">
        <div><strong>Mijoz:</strong> ${esc(order.customerName)}</div>
        <div><strong>Telefon:</strong> ${esc(order.customerPhone)}</div>
        <div><strong>Qurilma:</strong> ${esc(order.deviceModel)}</div>
        <div><strong>Seriya/IMEI:</strong> <span class="mono">${esc(order.serialNumber)}</span></div>
        <div><strong>Mas’ul usta:</strong> ${esc(order.technicianName)}</div>
        <div><strong>Kelishilgan narx:</strong> <strong class="mono">${order.agreedPrice ? formatMoney(order.agreedPrice) : 'Tasdiq kutilmoqda'}</strong></div>
      </div>
      <div class="sec-item" style="margin-top:12px;">
        <strong>Shikoyat:</strong> ${esc(order.complaint)}<br/>
        <strong>Kafolat:</strong> BR-P11 qoidasiga binoan mijoz tasdig‘isiz qo‘shimcha haq olinmaydi.
      </div>
      <div class="btn-group" style="justify-content:flex-end;">
        <button type="button" class="btn btn-primary btn-sm" data-action="print-receipt">${ICONS.printer}<span>Chop etish / PDF</span></button>
        <button type="button" class="btn btn-secondary btn-sm" data-action="close-modal">Yopish</button>
      </div>
    `;
    modal.classList.add('open');
  }

  function closeModal() {
    document.getElementById('appModal')?.classList.remove('open');
  }

  function toggleTheme() {
    const root = document.documentElement;
    const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    const btn = document.getElementById('themeToggleBtn');
    if (btn) btn.innerHTML = next === 'dark' ? ICONS.sun : ICONS.moon;
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {}
  }

  // ==================== CENTRAL EVENT DELEGATION (STRICT CSP) ====================
  function bindEvents() {
    document.addEventListener('click', async (e) => {
      const modalBackdrop = document.getElementById('appModal');
      if (e.target === modalBackdrop) {
        closeModal();
        return;
      }
      const authBackdrop = document.getElementById('authView');
      if (e.target === authBackdrop && !IS_ADMIN_ROUTE) {
        closeAuthModal();
        return;
      }

      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const act = btn.dataset.action;

      if (act === 'toggle-theme') toggleTheme();
      else if (act === 'open-auth-modal') {
        openAuthModal(null);
      } else if (act === 'open-service-auth') {
        openAuthModal({
          service: btn.dataset.service || 'Servis xizmati',
          deviceType: btn.dataset.deviceType || 'Smartfon'
        });
      } else if (act === 'pick-ws-service') {
        pendingServiceContext = {
          service: btn.dataset.service || 'Servis xizmati',
          deviceType: btn.dataset.deviceType || 'Smartfon'
        };
        applyPendingServiceToForm();
      } else if (act === 'close-auth-modal') {
        closeAuthModal();
      } else if (act === 'telegram-oauth-start') {
        startOfficialTelegramOAuth();
      } else if (act === 'switch-auth-mode') {
        switchAuthMode(btn.dataset.mode || 'login');
      } else if (act === 'show-landing') {
        viewingLandingWhileLoggedIn = true;
        updateShellVisibility();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (act === 'toggle-landing-view') {
        viewingLandingWhileLoggedIn = !viewingLandingWhileLoggedIn;
        updateShellVisibility();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (act === 'nav-link') {
        const targetId = btn.dataset.target;
        if (targetId) {
          e.preventDefault();
          if (currentUser && !viewingLandingWhileLoggedIn && !IS_ADMIN_ROUTE) {
            viewingLandingWhileLoggedIn = true;
            updateShellVisibility();
          }
          setActiveNavPill(targetId);
          document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      } else if (act === 'close-toast') hideToast();
      else if (act === 'open-security') await openSecurityModal();
      else if (act === 'open-tests') await openTestModal();
      else if (act === 'close-modal') closeModal();
      else if (act === 'print-receipt') window.print();
      else if (act === 'logout') await handleLogout();
      else if (act === 'auth-tab') setAuthRoleTab(btn.dataset.authRole);
      else if (act === 'toggle-pass') {
        const inp = document.getElementById('passwordInput');
        if (inp) inp.type = inp.type === 'password' ? 'text' : 'password';
      } else if (act === 'switch-tab') {
        switchStaffTab(btn.dataset.tab);
      } else if (act === 'set-filter') {
        activeFilter = btn.dataset.filter || 'ALL';
        document.querySelectorAll('.f-chip').forEach((c) => {
          c.classList.toggle('active', c.dataset.filter === activeFilter);
        });
        applyClientFilter();
        renderAll();
      } else if (act === 'select-order') {
        selectedOrderId = btn.dataset.orderId;
        renderAll();
      } else if (act === 'jump-order') {
        selectedOrderId = btn.dataset.orderId;
        switchStaffTab(btn.dataset.jumpTab || 'orders');
        renderAll();
      } else if (act === 'open-receipt') {
        openReceiptModal(btn.dataset.orderId);
      } else if (act === 'toggle-reject') {
        const wrap = document.getElementById('rejectFormWrap');
        if (wrap) wrap.hidden = !wrap.hidden;
      } else if (act === 'approve-est') {
        const orderId = btn.dataset.orderId;
        const version = Number(btn.dataset.version);
        await mutateOrder(
          { orderId, url: `./api/orders/${orderId}/decision`, body: { decision: 'APPROVE', version } },
          'CUSTOMER_DECISION',
          (order) => window.EstimatePolicy.evaluateCustomerDecision(order, { decision: 'APPROVE', version })
        );
      } else if (act === 'reject-est') {
        const orderId = btn.dataset.orderId;
        const version = Number(btn.dataset.version);
        const reason = document.getElementById('rejectReasonSelect')?.value || '';
        await mutateOrder(
          { orderId, url: `./api/orders/${orderId}/decision`, body: { decision: 'REJECT', version, reason } },
          'CUSTOMER_DECISION',
          (order) => window.EstimatePolicy.evaluateCustomerDecision(order, { decision: 'REJECT', version, reason })
        );
      } else if (act === 'followup') {
        const orderId = btn.dataset.orderId;
        const actionId = btn.dataset.followup;
        await mutateOrder(
          { orderId, url: `./api/orders/${orderId}/followup`, body: { actionId } },
          'CUSTOMER_FOLLOWUP',
          (order) => window.EstimatePolicy.applyFollowUpAction(order, actionId)
        );
      } else if (act === 'fill-sample') {
        fillSampleEstimate();
      } else if (act === 'tech-status') {
        const orderId = document.getElementById('techOrderSelect').value;
        const targetStatus = btn.dataset.status;
        selectedOrderId = orderId;
        await mutateOrder(
          { orderId, url: `./api/orders/${orderId}/status`, body: { targetStatus } },
          'UPDATE_STATUS',
          (order) => window.EstimatePolicy.advanceRepairStatus(order, targetStatus)
        );
      } else if (act === 'admin-toggle-user') {
        await toggleUserStatus(btn.dataset.login);
      } else if (act === 'admin-unlock') {
        await unlockBruteForceLocks();
      } else if (act === 'reset-demo') {
        await resetDemo();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        const card = e.target.closest('.tf-visual-card[data-action="open-service-auth"]');
        if (card) {
          e.preventDefault();
          openAuthModal({
            service: card.dataset.service || 'Servis xizmati',
            deviceType: card.dataset.deviceType || 'Smartfon'
          });
        }
      }
      if (e.key === 'Escape') {
        closeModal();
        closeAuthModal();
      }
    });

    document.getElementById('loginForm')?.addEventListener('submit', handleLoginSubmit);
    document.getElementById('registerForm')?.addEventListener('submit', handleRegisterSubmit);
    document.getElementById('telegramForm')?.addEventListener('submit', handleTelegramSubmit);
    document.getElementById('customerRequestForm')?.addEventListener('submit', handleCustomerRequestSubmit);
    document.getElementById('createUserForm')?.addEventListener('submit', handleCreateUser);
    document.getElementById('adminSettingsForm')?.addEventListener('submit', handleSaveSettings);
    document.getElementById('estimateForm')?.addEventListener('submit', submitNewEstimate);
    document.getElementById('receptionForm')?.addEventListener('submit', registerOrder);

    document.getElementById('techOrderSelect')?.addEventListener('change', (e) => {
      selectedOrderId = e.target.value;
      renderAll();
    });

    document.getElementById('estItem1Price')?.addEventListener('input', updateLiveTotal);
    document.getElementById('estItem2Price')?.addEventListener('input', updateLiveTotal);

    document.getElementById('searchOrderInput')?.addEventListener('input', (e) => {
      searchQuery = e.target.value;
      applyClientFilter();
      renderAll();
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    try {
      const savedTheme = localStorage.getItem(THEME_KEY);
      if (savedTheme === 'dark') {
        document.documentElement.setAttribute('data-theme', 'dark');
        const btn = document.getElementById('themeToggleBtn');
        if (btn) btn.innerHTML = ICONS.sun;
      }
    } catch {}

    bindEvents();
    configureAdminRouteUI();
    await detectBackend();
    await fetchSiteSettings();
    const tgHandled = await checkTelegramHashCallback();
    if (tgHandled) return;
    const restored = await restoreSession();
    if (restored && (!IS_ADMIN_ROUTE || currentUser.role === 'SUPERADMIN')) {
      activeStaffTab = currentUser.role === 'SUPERADMIN' ? 'admin' : currentUser.role === 'USTA' ? 'dashboard' : 'orders';
      await enterWorkspace();
    } else {
      if (restored && IS_ADMIN_ROUTE && currentUser.role !== 'SUPERADMIN') {
        currentUser = null;
        authToken = null;
      }
      updateShellVisibility();
    }
  });
})();
