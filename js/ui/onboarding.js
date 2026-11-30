/* ===========================================================
   ui/onboarding.js — 新手引导与界面模式
   - 新手模式（默认）：隐藏裁剪、图层、抖动、滤镜等进阶分组，
     只保留「选风格 → 调尺寸 → 调颜色 → 导出」的最短路径。
   - 专业模式：展开全部参数，老用户不受影响。
   - 首次运行弹出三步引导；顶栏「帮助」可随时重看。
   - 选择记忆在 localStorage，不可用时静默降级。
   =========================================================== */
(function (PX) {
  'use strict';

  var LS_WELCOME = 'px.welcome';
  var LS_MODE = 'px.mode';

  var welcomeEl = null;

  /* ---------- localStorage 安全读写 ---------- */
  function lsGet(key) {
    try {
      return window.localStorage ? window.localStorage.getItem(key) : null;
    } catch (e) { return null; }
  }
  function lsSet(key, val) {
    try {
      if (window.localStorage) window.localStorage.setItem(key, val);
    } catch (e) { /* 隐私模式等场景忽略 */ }
  }

  /* ---------- 模式切换 ---------- */
  function applyMode(mode, persist) {
    var body = document.body;
    if (!body) return;
    var pro = mode === 'pro';
    body.classList.remove('simple-mode', 'pro-mode');
    body.classList.add(pro ? 'pro-mode' : 'simple-mode');
    if (persist !== false) lsSet(LS_MODE, pro ? 'pro' : 'simple');
    syncSwitch();
  }

  function syncSwitch() {
    var sw = document.getElementById('mode-switch');
    if (!sw) return;
    var body = document.body;
    var pro = !!(body && body.classList.contains('pro-mode'));
    Array.prototype.forEach.call(sw.querySelectorAll('button[data-mode]'), function (b) {
      var on = (b.getAttribute('data-mode') === 'pro') === pro;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  /* ---------- 高级设置展开 ---------- */
  function toggleAdv(show) {
    var body = document.body;
    if (!body) return;
    if (show === undefined) show = !body.classList.contains('show-adv');
    body.classList.toggle('show-adv', !!show);
    var btn = document.getElementById('btn-adv-toggle');
    if (btn) {
      btn.setAttribute('aria-expanded', show ? 'true' : 'false');
      var lbl = document.getElementById('adv-toggle-label');
      if (lbl) lbl.textContent = show ? '收起高级设置' : '展开全部高级设置';
    }
  }

  /* ---------- 欢迎弹层 ---------- */
  function openWelcome() {
    if (!welcomeEl) return;
    welcomeEl.hidden = false;
    welcomeEl.classList.add('show');
    var closeBtn = document.getElementById('welcome-close');
    if (closeBtn && typeof closeBtn.focus === 'function') closeBtn.focus();
  }

  function closeWelcome() {
    if (!welcomeEl) return;
    welcomeEl.hidden = true;
    welcomeEl.classList.remove('show');
  }

  function init() {
    var body = document.body;
    if (!body) return;

    /* 恢复上次选择的模式，默认新手 */
    var savedMode = lsGet(LS_MODE);
    body.classList.add(savedMode === 'pro' ? 'pro-mode' : 'simple-mode');

    welcomeEl = document.getElementById('welcome');

    /* 模式开关 */
    var sw = document.getElementById('mode-switch');
    if (sw) {
      sw.addEventListener('click', function (e) {
        var b = e.target.closest('button[data-mode]');
        if (!b) return;
        var mode = b.getAttribute('data-mode');
        applyMode(mode);
        if (PX.toast) {
          PX.toast(mode === 'pro' ? '已切换到专业模式 · 全部参数已展开'
                                : '已切换到新手模式 · 只保留常用设置');
        }
      });
    }
    syncSwitch();

    /* 展开/收起高级设置 */
    var advBtn = document.getElementById('btn-adv-toggle');
    if (advBtn) advBtn.addEventListener('click', function () { toggleAdv(); });

    /* 顶栏帮助 */
    var helpBtn = document.getElementById('btn-help');
    if (helpBtn) helpBtn.addEventListener('click', openWelcome);

    /* ESC 关闭欢迎弹层 */
    if (typeof document.addEventListener === 'function') {
      document.addEventListener('keydown', function (e) {
        if (e && e.key === 'Escape' && welcomeEl && !welcomeEl.hidden) closeWelcome();
      });
    }

    /* 欢迎弹层按钮 */
    var wClose = document.getElementById('welcome-close');
    var wSkip = document.getElementById('welcome-skip');
    var wStart = document.getElementById('welcome-start');
    if (wClose) wClose.addEventListener('click', closeWelcome);
    if (wSkip) wSkip.addEventListener('click', function () {
      lsSet(LS_WELCOME, '1');
      closeWelcome();
    });
    if (wStart) wStart.addEventListener('click', function () {
      lsSet(LS_WELCOME, '1');
      closeWelcome();
      var add = document.getElementById('btn-add');
      if (add) add.click();
    });

    /* 首次运行自动引导（无 localStorage 时不弹，避免打扰） */
    if (welcomeEl && !lsGet(LS_WELCOME)) {
      if (typeof setTimeout === 'function') setTimeout(openWelcome, 600);
    } else if (welcomeEl) {
      welcomeEl.hidden = true;
    }
  }

  PX.onboarding = {
    init: init,
    openWelcome: openWelcome,
    closeWelcome: closeWelcome,
    setMode: applyMode,
    toggleAdv: toggleAdv
  };
})(window.PX = window.PX || {});
