/**
 * P11 — TechFix UX Studio (prototype.html) Controller
 * Strict CSP-compliant (zero inline script / zero inline onclick handlers)
 */
(function () {
  'use strict';

  const SCREEN_META = {
    'screen-1': { pill: 'pill-1', url: 'https://techfix.uz/cabinet/orders', tag: 'EKRAN 01' },
    'screen-2': { pill: 'pill-2', url: 'https://techfix.uz/cabinet/ORD-101/diff', tag: 'EKRAN 02' },
    'screen-3a': { pill: 'pill-3a', url: 'https://techfix.uz/cabinet/ORD-101/ok', tag: 'EKRAN 3A' },
    'screen-3b': { pill: 'pill-3b', url: 'https://techfix.uz/cabinet/ORD-101/reject', tag: 'EKRAN 3B' }
  };

  function toggleTheme() {
    const root = document.documentElement;
    const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    const btn = document.getElementById('themeBtn');
    if (btn) btn.textContent = next === 'dark' ? '☀️' : '🌙';
  }

  function goToScreen(screenId) {
    const overview = document.getElementById('overviewGrid');
    if (overview && overview.classList.contains('open')) {
      setStudioMode('desktop');
    }
    document.querySelectorAll('.screen').forEach((el) => el.classList.remove('active'));
    document.querySelectorAll('.flow-node').forEach((el) => el.classList.remove('active'));

    const target = document.getElementById(screenId);
    if (target) target.classList.add('active');

    const meta = SCREEN_META[screenId];
    if (meta) {
      const pill = document.getElementById(meta.pill);
      if (pill) pill.classList.add('active');
      const urlEl = document.getElementById('wireframeUrl');
      if (urlEl) urlEl.textContent = meta.url;
      const indEl = document.getElementById('screenIndicator');
      if (indEl) indEl.textContent = meta.tag;
    }
  }

  function toggleRejectPanel() {
    const box = document.getElementById('protoRejectBox');
    if (box) box.classList.toggle('open');
  }

  function submitRejectPrototype() {
    const checked = document.querySelector('input[name="protoReason"]:checked');
    const reason = checked ? checked.value : 'Qo‘shimcha xarajat budjetdan yuqori';
    const display = document.getElementById('protoDisplayedReason');
    if (display) display.textContent = `«${reason}»`;
    const fb = document.getElementById('nextActionFeedback');
    if (fb) fb.classList.remove('show');
    goToScreen('screen-3b');
  }

  function selectNextAction(text) {
    const fb = document.getElementById('nextActionFeedback');
    if (!fb) return;
    fb.textContent = '✓ Keyingi amal rasmiylashtirildi: ' + String(text || '');
    fb.classList.add('show');
  }

  function resetPrototype() {
    const box = document.getElementById('protoRejectBox');
    if (box) box.classList.remove('open');
    const fb = document.getElementById('nextActionFeedback');
    if (fb) fb.classList.remove('show');
    goToScreen('screen-1');
  }

  function setStudioMode(mode) {
    const stage = document.getElementById('deviceStage');
    const overview = document.getElementById('overviewGrid');
    document.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));

    if (mode === 'blueprint') {
      const btn = document.getElementById('btnModeBlueprint');
      if (btn) btn.classList.add('active');
      if (stage) stage.style.display = 'none';
      if (overview) {
        overview.innerHTML = '';
        ['screen-1', 'screen-2', 'screen-3a', 'screen-3b'].forEach((id) => {
          const orig = document.getElementById(id);
          if (!orig) return;
          const clone = orig.cloneNode(true);
          clone.classList.add('active');
          clone.removeAttribute('id');
          clone.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));

          const win = document.createElement('div');
          win.className = 'mockup-window';
          const bar = document.createElement('div');
          bar.className = 'window-bar';
          bar.innerHTML =
            '<div class="traffic-lights"><span class="tl tl-r"></span><span class="tl tl-y"></span><span class="tl tl-g"></span></div>';
          const chip = document.createElement('span');
          chip.className = 'screen-chip mono';
          chip.textContent = SCREEN_META[id].tag;
          bar.appendChild(chip);

          const content = document.createElement('div');
          content.className = 'window-content';
          content.appendChild(clone);
          win.appendChild(bar);
          win.appendChild(content);
          overview.appendChild(win);
        });
        overview.classList.add('open');
      }
      return;
    }

    if (overview) overview.classList.remove('open');
    if (stage) stage.style.display = 'block';
    document.documentElement.removeAttribute('data-fidelity');

    if (mode === 'mobile') {
      document.getElementById('btnModeMobile')?.classList.add('active');
      stage?.classList.add('mobile-frame');
    } else if (mode === 'wireframe') {
      document.getElementById('btnModeWire')?.classList.add('active');
      stage?.classList.remove('mobile-frame');
      document.documentElement.setAttribute('data-fidelity', 'wireframe');
    } else {
      document.getElementById('btnModeDesktop')?.classList.add('active');
      stage?.classList.remove('mobile-frame');
    }
  }

  document.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;

    if (action === 'set-mode') return setStudioMode(btn.dataset.mode);
    if (action === 'toggle-theme') return toggleTheme();
    if (action === 'go-screen') return goToScreen(btn.dataset.screen);
    if (action === 'reset-proto') return resetPrototype();
    if (action === 'approve-proto') return goToScreen('screen-3a');
    if (action === 'toggle-reject') return toggleRejectPanel();
    if (action === 'submit-reject') return submitRejectPrototype();
    if (action === 'select-next') return selectNextAction(btn.dataset.nextText);
  });
})();
