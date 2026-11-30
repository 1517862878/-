/* ===========================================================
   js/ui/updater-ui.js — 渲染进程的更新交互

   有刷屏风险的地方都做了防护：
     · 网页版没有 PixelizerBridge → 静默降级，不报错
     · 下载中禁用按钮，避免重复触发
     · 进度通过 IPC 回传，UI 实时更新
   =========================================================== */
(function (PX) {
  'use strict';

  var bridge = (typeof window !== 'undefined' && window.PixelizerBridge) || null;
  var busy = false;
  var lastCheck = 0;

  /** 是否运行在桌面版 */
  function isDesktop() {
    return !!(bridge && bridge.isDesktop);
  }

  /** 检查更新；manual=true 时无论有无更新都给反馈 */
  function check(manual) {
    if (!isDesktop()) {
      if (manual) {
        PX.toast('网页版无需检查更新，刷新页面即可载入新版本', 'err');
      }
      return Promise.resolve(null);
    }
    if (busy) return Promise.resolve(null);

    busy = true;
    if (manual) PX.toast('正在检查更新…');

    return bridge.checkUpdate({ current: PX.APP_VERSION }).then(function (info) {
      busy = false;
      lastCheck = Date.now();

      if (!info || !info.ok) {
        if (manual) PX.toast('检查失败：' + (info && info.error || '网络异常'), 'err');
        return null;
      }

      if (!info.hasUpdate) {
        if (manual) PX.toast('已是最新版本 v' + info.current, 'ok');
        return info;
      }

      /* 有新版本 */
      if (info.manualOnly) {
        /* 没有增量包，只能引导用户手动下载 */
        showManual(info);
        return info;
      }

      showUpdateDialog(info);
      return info;
    }).catch(function (e) {
      busy = false;
      if (manual) PX.toast('检查失败：' + (e && e.message ? e.message : e), 'err');
      return null;
    });
  }

  /** 没有增量包时的提示 */
  function showManual(info) {
    var ov = buildOverlay(
      'v' + info.latest + ' 可用',
      '<div class="an-howto">' +
      '<b>这个版本需要手动下载</b>' +
      '<p>未找到增量更新包。请前往 Release 页面下载完整安装包。</p>' +
      '</div>' +
      '<p class="an-empty">当前版本 v' + info.current + '，最新版本 v' + info.latest + '。</p>',
      [
        { label: '前往下载', cls: 'primary', onClick: function () {
          if (bridge && bridge.openExternal) bridge.openExternal(info.page);
          closeOverlay(ov);
        } },
        { label: '稍后', onClick: function () { closeOverlay(ov); } }
      ]
    );
  }

  /** 有增量包：展示更新详情 + 一键更新 */
  function showUpdateDialog(info) {
    var sizeText = info.asset && info.asset.size
      ? (info.asset.size < 1048576
        ? Math.round(info.asset.size / 1024) + ' KB'
        : (info.asset.size / 1048576).toFixed(1) + ' MB')
      : '未知大小';

    var body =
      '<div class="an-howto">' +
      '<b>可以直接在软件内更新</b>' +
      '<p>只下载应用代码（' + sizeText + '），不动主程序，' +
      '下载后自动校验并替换，完成即重启。</p>' +
      '</div>' +
      '<div class="upd-ver">' +
      '<span class="upd-from">v' + esc(info.current) + '</span>' +
      '<span class="upd-arrow">→</span>' +
      '<span class="upd-to">v' + esc(info.latest) + '</span>' +
      '</div>' +
      '<div class="upd-progress" id="upd-progress" hidden>' +
      '<div class="upd-bar"><i id="upd-bar"></i></div>' +
      '<div class="upd-status" id="upd-status">准备中…</div>' +
      '</div>' +
      '<div id="upd-note"></div>';

    var ov = buildOverlay(
      '发现新版本 v' + info.latest,
      body,
      [
        { label: '立即更新', cls: 'primary', id: 'upd-go', onClick: function () {
          doUpdate(info, ov);
        } },
        { label: '稍后', id: 'upd-cancel', onClick: function () { closeOverlay(ov); } }
      ]
    );

    /* 订阅进度 */
    if (bridge && bridge.onProgress) {
      var off = bridge.onProgress(function (p) {
        updateProgress(ov, p);
      });
      ov._offProgress = off;
    }
  }

  /** 执行更新 */
  function doUpdate(info, ov) {
    if (busy) return;
    busy = true;

    var goBtn = ov.querySelector('#upd-go');
    var cancelBtn = ov.querySelector('#upd-cancel');
    if (goBtn) { goBtn.disabled = true; goBtn.textContent = '更新中…'; }
    if (cancelBtn) cancelBtn.disabled = true;

    var prog = ov.querySelector('#upd-progress');
    if (prog) prog.hidden = false;

    bridge.applyUpdate(info).then(function (res) {
      busy = false;

      if (!res || !res.ok) {
        showError(ov, (res && res.error) || '更新失败');
        if (goBtn) { goBtn.disabled = false; goBtn.textContent = '重试'; }
        if (cancelBtn) cancelBtn.disabled = false;
        return;
      }

      /* 成功：提示重启 */
      var status = ov.querySelector('#upd-status');
      if (status) status.textContent = '更新完成，正在重启…';
      var bar = ov.querySelector('#upd-bar');
      if (bar) bar.style.width = '100%';

      setTimeout(function () {
        bridge.relaunch();
      }, 800);

    }).catch(function (e) {
      busy = false;
      showError(ov, (e && e.message) || String(e));
      if (goBtn) { goBtn.disabled = false; goBtn.textContent = '重试'; }
      if (cancelBtn) cancelBtn.disabled = false;
    });
  }

  function updateProgress(ov, p) {
    var bar = ov.querySelector('#upd-bar');
    var status = ov.querySelector('#upd-status');
    if (!bar || !status) return;

    if (p.phase === 'download') {
      bar.style.width = (p.percent || 0) + '%';
      var speed = p.speed ? ' · ' + (p.speed / 1024).toFixed(0) + ' KB/s' : '';
      status.textContent = '下载中 ' + (p.percent || 0) + '%' + speed;
    } else if (p.phase === 'verify') {
      bar.style.width = '100%';
      status.textContent = p.percent >= 100 ? '校验通过' : '正在校验文件完整性…';
    } else if (p.phase === 'extract') {
      status.textContent = '正在解压…';
    } else if (p.phase === 'install') {
      status.textContent = '正在替换文件…';
    } else if (p.phase === 'done') {
      bar.style.width = '100%';
      status.textContent = '更新完成';
    }
  }

  function showError(ov, msg) {
    var note = ov.querySelector('#upd-note');
    if (!note) return;
    note.innerHTML = '<div class="upd-error">' + esc(msg).replace(/\n/g, '<br>') + '</div>';
  }

  /* ---------------- 通用弹窗（复用公告样式） ---------------- */

  function buildOverlay(title, bodyHtml, buttons) {
    var ov = document.createElement('div');
    ov.className = 'announce-overlay show';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');

    var btnsHtml = (buttons || []).map(function (b, i) {
      return '<button class="btn tiny' + (b.cls ? ' ' + b.cls : '') +
        '" data-b="' + i + '">' + esc(b.label) + '</button>';
    }).join('');

    ov.innerHTML =
      '<div class="announce-card">' +
      '  <div class="announce-head">' +
      '    <h3>' + esc(title) + '</h3>' +
      '    <button class="announce-x" data-close="1" title="关闭">×</button>' +
      '  </div>' +
      '  <div class="announce-body">' + bodyHtml + '</div>' +
      '  <div class="announce-foot">' +
      '    <span class="hint tiny">更新不影响你的参数预设</span>' +
      '    <div class="announce-actions">' + btnsHtml + '</div>' +
      '  </div>' +
      '</div>';

    document.body.appendChild(ov);
    setTimeout(function () { ov.classList.add('in'); }, 10);

    /* 给按钮挂 id（供 doUpdate 使用） */
    (buttons || []).forEach(function (b, i) {
      var el = ov.querySelector('[data-b="' + i + '"]');
      if (!el) return;
      if (b.id) el.id = b.id;
      el.addEventListener('click', function () {
        if (b.onClick) b.onClick();
      });
    });

    ov.querySelector('[data-close]').addEventListener('click', function () {
      closeOverlay(ov);
    });
    ov.addEventListener('click', function (e) {
      if (e.target === ov) closeOverlay(ov);
    });

    return ov;
  }

  function closeOverlay(ov) {
    if (!ov) return;
    if (ov._offProgress) { try { ov._offProgress(); } catch (e) {} }
    ov.classList.remove('in');
    setTimeout(function () {
      if (ov.parentNode) ov.parentNode.removeChild(ov);
    }, 160);
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  PX.updaterUI = {
    isDesktop: isDesktop,
    check: check,
    _busy: function () { return busy; }
  };
})(window.PX = window.PX || {});
