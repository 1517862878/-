/* ===========================================================
   ui/announce.js — 更新公告弹窗

   行为：
     · 首次运行 / 版本升级后自动弹出一次
     · 用 localStorage 记录已读版本；不可用时（隐私模式）每次启动都提示，
       但不会重复弹同一个版本 —— 用内存标志兜底
     · 顶栏「更新」按钮可随时手动打开
   =========================================================== */
(function (PX) {
  'use strict';

  var STORAGE_KEY = 'pixelizer.announceSeen';
  var overlay = null;
  var manualOpen = false;

  /* ---------- 已读记录（localStorage 可能不可用） ---------- */
  function readSeen() {
    try {
      return localStorage.getItem(STORAGE_KEY) || '';
    } catch (e) {
      return memorySeen;
    }
  }

  function writeSeen(v) {
    memorySeen = v;
    try {
      localStorage.setItem(STORAGE_KEY, v);
    } catch (e) { /* 隐私模式下忽略 */ }
  }

  var memorySeen = '';

  /* ---------- 构建弹窗 DOM ---------- */
  function build() {
    overlay = document.createElement('div');
    overlay.className = 'announce-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.innerHTML =
      '<div class="announce-card" role="document">' +
      '  <div class="announce-head">' +
      '    <span class="announce-badge" id="an-badge"></span>' +
      '    <h3 id="an-title">更新公告</h3>' +
      '    <button class="announce-x" id="an-close" title="关闭">×</button>' +
      '  </div>' +
      '  <div class="announce-body" id="an-body"></div>' +
      '  <div class="announce-foot">' +
      '    <label class="chk mini"><input type="checkbox" id="an-dont" /> 不再自动提示此版本</label>' +
      '    <div class="announce-actions">' +
      '      <button class="btn tiny" id="an-check">检查更新</button>' +
      '      <button class="btn tiny" id="an-later">稍后</button>' +
      '      <button class="btn tiny primary" id="an-ok">知道了</button>' +
      '    </div>' +
      '  </div>' +
      '</div>';

    document.body.appendChild(overlay);

    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) close();
    });
    overlay.querySelector('#an-close').addEventListener('click', close);
    overlay.querySelector('#an-later').addEventListener('click', close);
    overlay.querySelector('#an-ok').addEventListener('click', function () {
      var dont = overlay.querySelector('#an-dont');
      if (dont && dont.checked) writeSeen(shownVersion);
      close();
    });

    /* 检查更新：桌面版可自动更新，网页版只提示刷新 */
    overlay.querySelector('#an-check').addEventListener('click', function () {
      if (PX.updaterUI) {
        PX.updaterUI.check(true);
      } else {
        PX.toast('刷新页面即可载入新版本');
      }
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && isOpen()) close();
    });
  }

  var shownVersion = '';

  /* ---------- 渲染内容 ---------- */
  function renderList(releases) {
    var types = PX.ITEM_TYPES || {};
    var html = '';

    for (var i = 0; i < releases.length; i++) {
      var r = releases[i];
      if (i > 0) {
        html += '<div class="an-sep"><span>更早版本</span></div>';
      }
      html += '<div class="an-section">';
      html += '<div class="an-ver">' +
        '<b>v' + esc(r.version) + '</b>' +
        '<span class="an-date">' + esc(r.date) + '</span>' +
        '<span class="an-tagline">' + esc(r.title || '') + '</span>' +
        '</div>';

      /* 按类型分组显示 */
      var groups = { new: [], improve: [], fix: [], break: [] };
      for (var j = 0; j < r.items.length; j++) {
        var it = r.items[j];
        (groups[it.type] || groups.new).push(it.text);
      }

      ['new', 'improve', 'fix', 'break'].forEach(function (k) {
        if (!groups[k].length) return;
        var meta = types[k] || { label: k, cls: '' };
        html += '<div class="an-group">';
        html += '<div class="an-glabel ' + meta.cls + '">' + meta.label + '</div>';
        html += '<ul class="an-list">';
        groups[k].forEach(function (t) {
          html += '<li>' + t + '</li>';   /* text 允许内联 <b> */
        });
        html += '</ul></div>';
      });

      html += '</div>';
    }
    return html;
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* ---------- 更新方式提示 ---------- */
  function renderHowto(releases) {
    var latest = releases[0];
    if (!latest) return '';
    if (latest.update) {
      return '<div class="an-howto"><b>如何更新</b><p>' + latest.update + '</p></div>';
    }
    return '<div class="an-howto">' +
      '<b>如何更新</b>' +
      '<p>解压新的发行包覆盖旧文件即可，你的参数预设不受影响。' +
      '也可以继续使用网页版单文件，' +
      '<a href="https://github.com/1517862878/-/releases/latest" target="_blank" ' +
      'rel="noopener" class="an-link">前往下载最新版</a>。</p></div>';
  }

  /* ---------- 打开 / 关闭 ---------- */
  function open(releases) {
    if (!overlay) build();
    releases = releases || PX.getReleasesSince('') || [];

    if (!releases.length) {
      /* 没有记录也要给个反馈，避免点了没反应 */
      overlay.querySelector('#an-badge').textContent = 'v' + PX.APP_VERSION;
      overlay.querySelector('#an-title').textContent = '更新公告';
      overlay.querySelector('#an-body').innerHTML =
        '<div class="an-section"><p class="an-empty">暂无更新记录。</p></div>';
    } else {
      var latest = releases[0];
      shownVersion = latest.version;
      overlay.querySelector('#an-badge').textContent = 'v' + latest.version;
      overlay.querySelector('#an-title').textContent = latest.title || '更新公告';
      overlay.querySelector('#an-body').innerHTML =
        renderHowto(releases) + renderList(releases);
    }

    var dont = overlay.querySelector('#an-dont');
    if (dont) dont.checked = false;

    overlay.classList.add('show');
    setTimeout(function () { overlay.classList.add('in'); }, 10);
    var ok = overlay.querySelector('#an-ok');
    if (ok) ok.focus();
  }

  function close() {
    if (!overlay) return;
    overlay.classList.remove('in');
    setTimeout(function () { overlay.classList.remove('show'); }, 160);
    /* 手动关掉也视为已读，避免每次切换都弹 */
    if (shownVersion && !manualOpen) writeSeen(shownVersion);
    manualOpen = false;
  }

  function isOpen() {
    return overlay && overlay.classList.contains('show');
  }

  /** 顶栏按钮：手动查看 */
  function openManual() {
    manualOpen = true;
    open(PX.getReleasesSince(''));
  }

  /**
   * 启动时检查：有新版本才自动弹
   */
  function checkOnBoot() {
    var latest = PX.getRelease();
    if (!latest) return;
    var seen = readSeen();
    if (seen && PX.compareVersion(seen, latest.version) >= 0) return;
    /* 延迟一点，避免和首屏渲染抢资源 */
    setTimeout(function () {
      manualOpen = false;
      open([latest]);
    }, 600);
  }

  /** 顶栏按钮：只更新提示文案，不再显示红点（用户要求公告不要出现红点） */
  function updateBadge() {
    var btn = document.getElementById('btn-announce');
    if (!btn) return;
    var latest = PX.getRelease();
    var seen = readSeen();
    var hasNew = latest && (!seen || PX.compareVersion(seen, latest.version) < 0);
    /* 红点已按需求取消：无论是否有未读更新，都不加 has-new */
    btn.classList.remove('has-new');
    var tip = hasNew
      ? '有新版本 v' + latest.version + ' 更新公告'
      : '更新公告（当前 v' + PX.APP_VERSION + '）';
    /* 同时设 property 与 attribute：attribute 便于无头环境与截图校验 */
    btn.title = tip;
    btn.setAttribute('title', tip);
  }

  PX.announce = {
    init: function () {
      var btn = document.getElementById('btn-announce');
      if (btn) {
        btn.textContent = 'v' + PX.APP_VERSION;
        btn.addEventListener('click', openManual);
      }
      updateBadge();
      checkOnBoot();
    },
    open: openManual,
    close: close,
    updateBadge: updateBadge,
    _writeSeen: writeSeen
  };
})(window.PX = window.PX || {});
