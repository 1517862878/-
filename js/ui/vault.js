/* js/ui/vault.js —— 像素仓库。
 *
 * 作用：把「卡牌编辑」做好的作品分板块收起来，回头还能再取出来用。
 * 板块固定 5 个：角色 / 武器 / 法术 / 地表 / 英雄。
 *
 * 存储：只写 localStorage（px.vault.v1），存的是压缩后的 WEBP dataURL
 * （最长边 ≤ 900），不落盘、不上传；清理浏览器数据会一起消失。
 *
 * 对外接口：
 *   PX.vault.open({ pick })   打开仓库；pick 为选图回调时进入「选图模式」
 *   PX.vault.close()
 *   PX.vault.saveCanvas(canvas, { name })   弹板块选择框，确认后存入
 *   PX.vault.list(cat) / count(cat) / CATS
 */
(function (PX) {
  'use strict';

  if (!PX) return;

  var LS_KEY = 'px.vault.v1';
  var MAX_SIDE = 900;      // 存入时的最长边，兼顾清晰度与本地存储容量
  var QUALITY = 0.88;

  var CATS = [
    { id: 'char', label: '角色', glyph: '☺', desc: '人物立绘 / NPC / 怪物' },
    { id: 'weapon', label: '武器', glyph: '⚔', desc: '刀剑 / 弓弩 / 法器' },
    { id: 'spell', label: '法术', glyph: '☄', desc: '技能特效 / 符咒' },
    { id: 'land', label: '地表', glyph: '▤', desc: '地块 / 场景 / 装饰' },
    { id: 'hero', label: '英雄', glyph: '★', desc: '主角 / 首领 / 稀有卡' }
  ];

  var DB = { v: 1, seq: 1, items: [] };
  var el = {};
  var curCat = CATS[0].id;
  var picker = null;        // 选图回调（非空 = 选图模式）
  var pending = null;       // 待存入的 { src, w, h }
  var saveCat = CATS[0].id;

  /* ---------------- 小工具 ---------------- */

  function byId(id) { return document.getElementById(id); }

  function catOf(id) {
    for (var i = 0; i < CATS.length; i++) if (CATS[i].id === id) return CATS[i];
    return null;
  }

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function toast(msg, kind) {
    if (PX.toast) PX.toast(msg, kind);
  }

  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  function fmtDate(ts) {
    var d = new Date(ts || Date.now());
    return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' +
      pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function kb(n) { return Math.max(1, Math.round(n)); }

  function hasLS() {
    try { return !!window.localStorage; } catch (e) { return false; }
  }

  /* ---------------- 存储 ---------------- */

  function normalize(items) {
    var out = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it || !it.src || !catOf(it.cat)) continue;
      out.push({
        id: String(it.id || ('v' + i + Date.now().toString(36))),
        cat: it.cat,
        name: String(it.name || '未命名').slice(0, 24),
        src: it.src,
        w: it.w || 0,
        h: it.h || 0,
        ts: it.ts || Date.now()
      });
    }
    return out;
  }

  function load() {
    try {
      if (!window.localStorage) return;
      var raw = window.localStorage.getItem(LS_KEY);
      if (!raw) return;
      var obj = JSON.parse(raw);
      if (!obj || !Array.isArray(obj.items)) return;
      DB.items = normalize(obj.items);
      DB.seq = obj.seq || (DB.items.length + 1);
    } catch (e) { /* 损坏数据直接忽略 */ }
  }

  /* 写盘：成功返回 true；配额满了返回 false（调用方负责回滚） */
  function persist() {
    try {
      if (!window.localStorage) return false;
      window.localStorage.setItem(LS_KEY, JSON.stringify(DB));
      return true;
    } catch (e) {
      return false;
    }
  }

  function usedBytes() {
    try { return JSON.stringify(DB).length * 2; } catch (e) { return 0; }
  }

  /* ---------------- 数据操作 ---------------- */

  function list(cat) {
    if (!cat) return DB.items.slice();
    var out = [];
    for (var i = 0; i < DB.items.length; i++) if (DB.items[i].cat === cat) out.push(DB.items[i]);
    return out;
  }

  function count(cat) {
    if (!cat) return DB.items.length;
    var n = 0;
    for (var i = 0; i < DB.items.length; i++) if (DB.items[i].cat === cat) n++;
    return n;
  }

  function get(id) {
    for (var i = 0; i < DB.items.length; i++) if (DB.items[i].id === id) return DB.items[i];
    return null;
  }

  function add(src, opts) {
    opts = opts || {};
    var cat = catOf(opts.cat) ? opts.cat : CATS[0].id;
    var name = String(opts.name || '').trim().slice(0, 24) || ('未命名 ' + DB.seq);
    var item = {
      id: 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      cat: cat,
      name: name,
      src: src,
      w: opts.w || 0,
      h: opts.h || 0,
      ts: Date.now()
    };
    DB.seq++;
    DB.items.unshift(item);
    if (!persist()) {
      var i = DB.items.indexOf(item);
      if (i >= 0) DB.items.splice(i, 1);
      return null;
    }
    return item;
  }

  function remove(id) {
    for (var i = 0; i < DB.items.length; i++) {
      if (DB.items[i].id !== id) continue;
      var item = DB.items[i];
      DB.items.splice(i, 1);
      if (!persist()) { DB.items.splice(i, 0, item); return false; }
      return true;
    }
    return false;
  }

  function rename(id, name) {
    var it = get(id);
    if (!it) return false;
    var old = it.name;
    it.name = String(name || '').trim().slice(0, 24) || old;
    if (!persist()) { it.name = old; return false; }
    return true;
  }

  function move(id, cat) {
    var it = get(id);
    if (!it || !catOf(cat) || it.cat === cat) return false;
    var old = it.cat;
    it.cat = cat;
    if (!persist()) { it.cat = old; return false; }
    return true;
  }

  /* ---------------- 画布 → 压缩 dataURL ---------------- */

  function shrinkCanvas(canvas) {
    if (!canvas || !canvas.width || !canvas.height) return null;
    var w = canvas.width, h = canvas.height;
    var s = Math.min(1, MAX_SIDE / Math.max(w, h));
    var tw = Math.max(1, Math.round(w * s));
    var th = Math.max(1, Math.round(h * s));
    var c = canvas;

    if (s < 1) {
      c = document.createElement('canvas');
      c.width = tw;
      c.height = th;
      var cx = c.getContext('2d');
      if (!cx || typeof cx.drawImage !== 'function') return null;
      cx.imageSmoothingEnabled = true;
      if ('imageSmoothingQuality' in cx) cx.imageSmoothingQuality = 'high';
      cx.drawImage(canvas, 0, 0, tw, th);
    }

    var src = '';
    try {
      if (typeof c.toDataURL === 'function') src = c.toDataURL('image/webp', QUALITY);
    } catch (e) { src = ''; }
    if (!src || src === 'data:,') {
      try {
        if (typeof c.toDataURL === 'function') src = c.toDataURL('image/png');
      } catch (e2) { src = ''; }
    }
    if (!src || src === 'data:,') return null;
    return { src: src, w: tw, h: th };
  }

  function dataURLToBlob(src) {
    try {
      var parts = String(src).split(',');
      if (parts.length < 2) return null;
      var mime = (parts[0].match(/data:([^;]+)/) || [])[1] || 'image/png';
      var bin = atob(parts[1]);
      var arr = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      return new Blob([arr], { type: mime });
    } catch (e) { return null; }
  }

  function downloadItem(item) {
    if (!item) return;
    var blob = dataURLToBlob(item.src);
    var ext = (item.src.indexOf('image/webp') >= 0) ? 'webp'
      : (item.src.indexOf('image/jpeg') >= 0 ? 'jpg' : 'png');
    var name = String(item.name || '作品').replace(/[\\/:*?"<>|]/g, '_') +
      '_' + (item.w || 0) + 'x' + (item.h || 0) + '.' + ext;
    if (blob && PX.saveBlob) { PX.saveBlob(blob, name); toast('已导出 ' + name, 'ok'); return; }
    try {
      var a = document.createElement('a');
      a.href = item.src;
      a.download = name;
      a.click();
    } catch (e) { toast('导出失败', 'err'); }
  }

  /* ---------------- 渲染 ---------------- */

  function renderTabs() {
    if (!el.tabs) return;
    var html = '';
    for (var i = 0; i < CATS.length; i++) {
      var c = CATS[i];
      html += '<button type="button" class="vault-tab' + (c.id === curCat ? ' on' : '') +
        '" data-cat="' + c.id + '" title="' + esc(c.desc) + '">' +
        '<i>' + c.glyph + '</i>' + esc(c.label) +
        '<b>' + count(c.id) + '</b></button>';
    }
    el.tabs.innerHTML = html;
  }

  function renderGrid() {
    if (!el.grid) return;
    var items = list(curCat);
    var html = '';
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var opt = '';
      for (var j = 0; j < CATS.length; j++) {
        opt += '<option value="' + CATS[j].id + '"' + (CATS[j].id === it.cat ? ' selected' : '') +
          '>' + CATS[j].label + (CATS[j].id === it.cat ? '·当前' : '') + '</option>';
      }
      html += '<article class="vault-item" data-id="' + it.id + '">' +
        '<button type="button" class="vault-thumb" data-act="' + (picker ? 'use' : 'zoom') + '">' +
        '<img src="' + it.src + '" alt="' + esc(it.name) + '" draggable="false" />' +
        '<span class="vault-del" data-act="del" title="删除">×</span>' +
        '</button>' +
        '<input class="vault-name" type="text" maxlength="24" value="' + esc(it.name) +
        '" title="点一下改名" />' +
        '<div class="vault-meta">' + (it.w || 0) + '×' + (it.h || 0) + ' · ' + fmtDate(it.ts) + '</div>' +
        '<div class="vault-ops">' +
        (picker ? '<button type="button" class="vault-op primary" data-act="use">放入</button>' : '') +
        '<button type="button" class="vault-op" data-act="download">下载</button>' +
        '<select class="vault-move" data-act="move" title="移到其他板块">' + opt + '</select>' +
        '</div>' +
        '</article>';
    }
    el.grid.innerHTML = html;
    if (el.empty) el.empty.hidden = items.length > 0;
  }

  function renderStat() {
    if (!el.stat) return;
    el.stat.textContent = '共 ' + DB.items.length + ' 件 · 本板块 ' + count(curCat) +
      ' 件 · 占用约 ' + kb(usedBytes() / 1024) + ' KB';
  }

  function render() {
    renderTabs();
    renderGrid();
    renderStat();
    if (el.pickbar) el.pickbar.hidden = !picker;
  }

  /* ---------------- 交互 ---------------- */

  function useItem(item) {
    if (!picker) { zoomItem(item); return; }
    var cb = picker;
    picker = null;
    close();
    try { cb(item.src, item); } catch (e) { /* 回调出错不影响仓库 */ }
    toast('已放入「' + (catOf(item.cat) || {}).label + '」里的作品', 'ok');
  }

  function zoomItem(item) {
    if (!el.zoom || !el.zoomImg) return;
    el.zoomImg.src = item.src;
    if (el.zoomCap) {
      el.zoomCap.textContent = item.name + ' · ' + (item.w || 0) + '×' + (item.h || 0) +
        ' · ' + (catOf(item.cat) || {}).label;
    }
    el.zoom.hidden = false;
  }

  function onGridClick(ev) {
    var t = ev.target;
    if (!t || !t.closest) return;
    var host = t.closest('.vault-item');
    if (!host) return;
    var act = t.closest('[data-act]');
    if (!act) return;
    var item = get(host.getAttribute('data-id'));
    if (!item) return;
    var a = act.getAttribute('data-act');
    if (a === 'use') useItem(item);
    else if (a === 'zoom') zoomItem(item);
    else if (a === 'download') downloadItem(item);
    else if (a === 'del') {
      if (remove(item.id)) { render(); toast('已删除「' + item.name + '」'); }
      else toast('删除失败', 'err');
    }
  }

  function onGridChange(ev) {
    var t = ev.target;
    if (!t || !t.closest) return;
    var host = t.closest('.vault-item');
    if (!host) return;
    var id = host.getAttribute('data-id');
    var item = get(id);
    if (!item) return;
    var cls = t.className || '';
    if (cls.indexOf('vault-name') >= 0) {
      if (!rename(id, t.value)) toast('改名失败', 'err');
      else renderStat();
      return;
    }
    if (t.getAttribute && t.getAttribute('data-act') === 'move') {
      if (move(id, t.value)) {
        curCat = t.value;
        render();
        toast('已移入「' + (catOf(t.value) || {}).label + '」');
      } else {
        toast('移动失败', 'err');
        render();
      }
    }
  }

  /* ---------------- 存入 ---------------- */

  function renderSaveCats() {
    if (!el.saveCats) return;
    var html = '';
    for (var i = 0; i < CATS.length; i++) {
      var c = CATS[i];
      html += '<button type="button" class="vault-cat-btn' + (c.id === saveCat ? ' on' : '') +
        '" data-cat="' + c.id + '"><b>' + c.glyph + '</b><span>' + esc(c.label) + '</span>' +
        '<i>' + count(c.id) + ' 件</i></button>';
    }
    el.saveCats.innerHTML = html;
  }

  function openSave(name, shrunk) {
    if (!el.save) { toast('像素仓库未就绪', 'err'); return; }
    pending = shrunk;
    saveCat = catOf(curCat) ? curCat : CATS[0].id;
    el.saveName.value = name || '';
    if (el.saveThumb) el.saveThumb.src = shrunk.src;
    renderSaveCats();
    el.save.hidden = false;
    if (typeof setTimeout === 'function' && el.saveName.focus) {
      setTimeout(function () { try { el.saveName.focus(); } catch (e) {} }, 0);
    }
  }

  function closeSave() {
    pending = null;
    if (el.save) el.save.hidden = true;
  }

  function confirmSave() {
    if (!pending) return;
    var name = (el.saveName && el.saveName.value || '').trim();
    var item = add(pending.src, { cat: saveCat, name: name, w: pending.w, h: pending.h });
    if (!item) {
      toast(hasLS() ? '仓库已满：本地存储约 5MB，先删掉一些作品再存'
        : '这个环境禁用了本地存储，无法存入仓库', 'err');
      return;
    }
    pending = null;
    el.save.hidden = true;
    curCat = item.cat;
    if (!el.root.hidden) render();
    toast('已存入「' + catOf(item.cat).label + '」· 该板块共 ' + count(item.cat) + ' 件', 'ok');
  }

  /* 供卡牌编辑等模块调用：把整张画布压缩后弹板块选择框 */
  function saveCanvas(canvas, opts) {
    opts = opts || {};
    var shrunk = shrinkCanvas(canvas);
    if (!shrunk) { toast('当前环境不支持存入仓库', 'err'); return false; }
    openSave(opts.name || '', shrunk);
    return true;
  }

  /* ---------------- 开合 ---------------- */

  function open(opts) {
    if (!el.root) return;
    opts = opts || {};
    picker = typeof opts.pick === 'function' ? opts.pick : null;
    if (opts.cat && catOf(opts.cat)) curCat = opts.cat;
    /* 当前板块空着就跳到第一个有内容的板块，避免一进来就看到空白 */
    if (!count(curCat)) {
      for (var i = 0; i < CATS.length; i++) {
        if (count(CATS[i].id)) { curCat = CATS[i].id; break; }
      }
    }
    el.root.hidden = false;
    if (document.body && document.body.classList) document.body.classList.add('vault-open');
    render();
  }

  function close() {
    picker = null;
    if (el.zoom) el.zoom.hidden = true;
    closeSave();
    if (!el.root) return;
    el.root.hidden = true;
    if (document.body && document.body.classList) document.body.classList.remove('vault-open');
  }

  function isOpen() { return !!el.root && !el.root.hidden; }

  /* ---------------- 初始化 ---------------- */

  function init() {
    el.root = byId('vault');
    if (!el.root) return;

    el.tabs = byId('vault-tabs');
    el.grid = byId('vault-grid');
    el.empty = byId('vault-empty');
    el.stat = byId('vault-stat');
    el.pickbar = byId('vault-pickbar');
    el.save = byId('vault-save');
    el.saveName = byId('vault-save-name');
    el.saveCats = byId('vault-save-cats');
    el.saveThumb = byId('vault-save-thumb');
    el.zoom = byId('vault-zoom');
    el.zoomImg = byId('vault-zoom-img');
    el.zoomCap = byId('vault-zoom-cap');

    var btn = byId('btn-vault');
    if (btn) btn.addEventListener('click', function () { open(); });
    var x = byId('vault-close');
    if (x) x.addEventListener('click', close);
    var pc = byId('vault-pick-cancel');
    if (pc) pc.addEventListener('click', close);
    var sc = byId('vault-save-cancel');
    if (sc) sc.addEventListener('click', closeSave);
    var so = byId('vault-save-ok');
    if (so) so.addEventListener('click', confirmSave);

    if (el.root) el.root.addEventListener('click', function (ev) {
      if (ev.target === el.root) close();
    });
    if (el.save) el.save.addEventListener('click', function (ev) {
      if (ev.target === el.save) closeSave();
    });
    if (el.tabs) el.tabs.addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('[data-cat]') : null;
      if (!b) return;
      var id = b.getAttribute('data-cat');
      if (!catOf(id)) return;
      curCat = id;
      render();
    });
    if (el.saveCats) el.saveCats.addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('[data-cat]') : null;
      if (!b) return;
      var id = b.getAttribute('data-cat');
      if (!catOf(id)) return;
      saveCat = id;
      renderSaveCats();
    });
    if (el.grid) {
      el.grid.addEventListener('click', onGridClick);
      el.grid.addEventListener('change', onGridChange);
    }
    if (el.zoom) el.zoom.addEventListener('click', function () { el.zoom.hidden = true; });

    if (document && document.addEventListener) {
      document.addEventListener('keydown', function (ev) {
        if (!ev || ev.key !== 'Escape') return;
        if (el.zoom && !el.zoom.hidden) { el.zoom.hidden = true; return; }
        if (el.save && !el.save.hidden) { closeSave(); return; }
        if (el.root && !el.root.hidden) close();
      });
    }

    load();
    render();
  }

  PX.vault = {
    init: init,
    open: open,
    close: close,
    isOpen: isOpen,
    CATS: CATS,
    list: list,
    count: count,
    get: get,
    add: add,
    remove: remove,
    rename: rename,
    move: move,
    saveCanvas: saveCanvas,
    dataURLToBlob: dataURLToBlob
  };
})(window.PX = window.PX || {});
