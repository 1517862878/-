/* js/ui/card-studio.js —— 卡牌编辑工作台。
 *
 * 作用：内置的江湖卡框当画布，把「插画开口 / 两个文字槽 / 三个图标位」
 * 变成可编辑槽位 —— 贴图、写字、改颜色，最后导出 PNG。
 *
 * 依赖：PX.CARDS / PX.CARD_DESIGN / PX.cardArt（data/cards.js、data/card-art.js）
 *
 * 设计要点
 *  - 所有绘制走 canvas，测试环境的 2D 垫片缺方法，统一由 canDraw() 拦截；
 *  - 状态可存 localStorage（测试环境没有，读写全部 try/catch）；
 *  - 图片一律缩到 1400px 内再存 dataURL，避免撑爆本地存储。
 */
(function (PX) {
  'use strict';

  if (!PX || !PX.CARDS || !PX.CARD_DESIGN) return;

  var D = PX.CARD_DESIGN;
  var FONT = '"Pixel12", "Microsoft YaHei", system-ui, sans-serif';
  var LS_KEY = 'px.card.v1';

  var STORE = { card: PX.CARDS[0].id, byCard: {} };
  var el = {};
  var sel = null;            // { kind:'slot'|'region', id }
  var imgs = {};             // src -> HTMLImageElement
  var regionMode = false;
  var drag = null;
  var pending = false;

  /* ---------------- 小工具 ---------------- */

  function byId(id) { return document.getElementById(id); }

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  /* 用 setTimeout 而不是 rAF：headless / 后台标签页里 rAF 可能不触发，
     会让 pending 卡住不再重画（真机上 0ms 定时器的开销可以忽略）。 */
  function raf(fn) {
    if (typeof setTimeout === 'function') setTimeout(fn, 0);
  }

  /* 测试环境的 canvas 垫片只有少部分方法，缺一个就整体不画 */
  function canDraw(ctx) {
    return !!ctx && typeof ctx.save === 'function' && typeof ctx.restore === 'function' &&
      typeof ctx.clip === 'function' && typeof ctx.fillText === 'function' &&
      typeof ctx.measureText === 'function';
  }

  function cardOf(id) {
    for (var i = 0; i < PX.CARDS.length; i++) if (PX.CARDS[i].id === id) return PX.CARDS[i];
    return PX.CARDS[0];
  }

  /* 严格查找：找不到返回 undefined（用于外部传入的 id） */
  function findCard(id) {
    for (var i = 0; i < PX.CARDS.length; i++) if (PX.CARDS[i].id === id) return PX.CARDS[i];
    return null;
  }

  function slotOf(card, id) {
    if (!card) return null;
    for (var i = 0; i < card.slots.length; i++) if (card.slots[i].id === id) return card.slots[i];
    return null;
  }

  function blankCard(card) {
    var st = { art: null, texts: {}, icons: {}, regions: [] };
    for (var i = 0; i < card.slots.length; i++) {
      var s = card.slots[i];
      if (s.type === 'text') {
        st.texts[s.id] = {
          text: '', size: s.size, color: s.color, align: s.align,
          lh: s.lh, outline: false
        };
      } else if (s.type === 'icon') {
        st.icons[s.id] = { src: '', glyph: '', color: '#f6ecd8', size: 0, scale: 1, dx: 0, dy: 0, rot: 0, mode: 'glyph', num: 0 };
      }
    }
    st.art = { src: '', fit: 'cover', scale: 1, dx: 0, dy: 0, rot: 0, adj: { b: 0, c: 0, s: 100, h: 0 } };
    return st;
  }

  function stateOf(id) {
    var card = cardOf(id);
    var st = STORE.byCard[id];
    if (!st) { st = STORE.byCard[id] = blankCard(card); return st; }
    var base = blankCard(card);
    if (!st.art) st.art = base.art;
    if (!st.texts) st.texts = base.texts;
    if (!st.icons) st.icons = base.icons;
    if (!st.regions) st.regions = [];
    for (var k in base.texts) if (!st.texts[k]) st.texts[k] = base.texts[k];
    for (var j in base.icons) if (!st.icons[j]) st.icons[j] = base.icons[j];
    if (!st.art.adj) st.art.adj = { b: 0, c: 0, s: 100, h: 0 };
    return st;
  }

  function curCard() { return cardOf(STORE.card); }
  function curState() { return stateOf(STORE.card); }

  function toast(msg) {
    if (PX.toast) PX.toast(msg);
  }

  /* ---------------- 本地存储 ---------------- */

  function save() {
    try {
      if (!window.localStorage) return;
      window.localStorage.setItem(LS_KEY, JSON.stringify(STORE));
    } catch (e) { /* 空间不足或隐私模式，静默 */ }
  }

  function load() {
    try {
      if (!window.localStorage) return;
      var raw = window.localStorage.getItem(LS_KEY);
      if (!raw) return;
      var obj = JSON.parse(raw);
      if (!obj || !obj.byCard) return;
      STORE.card = obj.card || STORE.card;
      STORE.byCard = obj.byCard;
      if (!STORE.byCard[STORE.card]) STORE.byCard[STORE.card] = blankCard(curCard());
    } catch (e) { /* 损坏数据直接忽略 */ }
  }

  /* ---------------- 图片缓存 ---------------- */

  function imgOf(src) {
    if (!src) return null;
    var img = imgs[src];
    if (img) return img;
    if (typeof Image !== 'function') return null;
    img = new Image();
    img.onload = function () { schedule(); };
    img.src = src;
    imgs[src] = img;
    return img;
  }

  function ready(img) { return !!(img && img.complete && img.naturalWidth); }

  /* ---------------- 形状 ---------------- */

  function shapePath(ctx, shape, r) {
    var x = r[0], y = r[1], w = r[2], h = r[3];
    var cx = x + w / 2, cy = y + h / 2;
    ctx.beginPath();
    if (shape === 'circle') {
      if (typeof ctx.ellipse === 'function') ctx.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2, false);
      else ctx.arc(cx, cy, Math.min(w, h) / 2, 0, Math.PI * 2);
    } else if (shape === 'hex') {
      var pts = [[0.22, 0], [0.78, 0], [1, 0.42], [0.63, 1], [0.37, 1], [0, 0.42]];
      for (var i = 0; i < pts.length; i++) {
        var px = x + pts[i][0] * w, py = y + pts[i][1] * h;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
    } else {
      var ry = Math.min(h * 0.5, w * 0.5);
      ctx.moveTo(x, y + h);
      ctx.lineTo(x, y + ry);
      if (typeof ctx.ellipse === 'function') ctx.ellipse(cx, y + ry, w / 2, ry, 0, Math.PI, Math.PI * 2, false);
      else ctx.arc(cx, y + ry, Math.min(w / 2, ry), Math.PI, 0, false);
      ctx.lineTo(x + w, y + h);
      ctx.closePath();
    }
  }

  function inRect(r, px, py) {
    return px >= r[0] && px <= r[0] + r[2] && py >= r[1] && py <= r[1] + r[3];
  }

  /* ---------------- 颜色调整 ---------------- */

  function adjFilter(adj) {
    if (!adj) return '';
    var b = 100 + (adj.b || 0), c = 100 + (adj.c || 0);
    var s = adj.s == null ? 100 : adj.s, h = adj.h || 0;
    if (b === 100 && c === 100 && s === 100 && h === 0) return '';
    return 'brightness(' + b + '%) contrast(' + c + '%) saturate(' + s + '%) hue-rotate(' + h + 'deg)';
  }

  function withFilter(ctx, adj, fn) {
    var f = adjFilter(adj);
    if (f && !('filter' in ctx)) f = '';
    var old = ctx.filter;
    if (f) ctx.filter = f;
    fn();
    if (f) ctx.filter = old || 'none';
  }

  /* ---------------- 绘制 ---------------- */

  /* 插画自适应镜框：cover 到窗口（含拖拽偏移后再画），
     下方控件可选 contain/stretch；形状为拱/圆/六角时窗口即镜框。 */
  function drawFitted(ctx, img, r, st) {
    var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    if (!iw || !ih) return;
    var bx = r[2], by = r[3];
    var s = 1;
    if (st.fit === 'contain') s = Math.min(bx / iw, by / ih);
    else if (st.fit === 'stretch') s = 1;
    else s = Math.max(bx / iw, by / ih);
    s *= (st.scale || 1);
    var w = st.fit === 'stretch' ? bx * (st.scale || 1) : iw * s;
    var h = st.fit === 'stretch' ? by * (st.scale || 1) : ih * s;
    var cx = r[0] + bx / 2 + (st.dx || 0);
    var cy = r[1] + by / 2 + (st.dy || 0);
    ctx.save();
    ctx.translate(cx, cy);
    if (st.rot) ctx.rotate(st.rot * Math.PI / 180);
    withFilter(ctx, st.adj, function () {
      ctx.drawImage(img, -w / 2, -h / 2, w, h);
    });
    ctx.restore();
  }

  function drawPlaceholder(ctx, slot, r, label) {
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = 'rgba(10,12,18,0.42)';
    ctx.fillRect(r[0], r[1], r[2], r[3]);
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = 'rgba(230,236,248,0.9)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = Math.round(clamp(Math.min(r[2], r[3]) * 0.075, 12, 34)) + 'px ' + FONT;
    ctx.fillText(label || '点这里选图', r[0] + r[2] / 2, r[1] + r[3] / 2);
    ctx.restore();
  }

  function drawArt(ctx, slot, st) {
    var r = slot.rect;
    ctx.save();
    shapePath(ctx, slot.shape, r);
    ctx.clip();
    var img = imgOf(st.src);
    if (ready(img)) drawFitted(ctx, img, r, st);
    else {
      ctx.fillStyle = 'rgba(9,11,16,0.55)';
      ctx.fillRect(r[0], r[1], r[2], r[3]);
      drawPlaceholder(ctx, slot, r, '＋ 点这里放插画');
    }
    ctx.restore();
  }

  function wrapLines(ctx, text, maxW, nowrap) {
    var lines = [];
    var paras = String(text).split('\n');
    for (var p = 0; p < paras.length; p++) {
      var para = paras[p];
      if (nowrap) { lines.push(para); continue; }
      var cur = '';
      for (var i = 0; i < para.length; i++) {
        var t = cur + para.charAt(i);
        if (cur && ctx.measureText(t).width > maxW) { lines.push(cur); cur = para.charAt(i); }
        else cur = t;
      }
      lines.push(cur);
    }
    return lines;
  }

  function drawText(ctx, slot, st) {
    var r = slot.rect;
    var size = st.size || slot.size || 28;
    var txt = st.text == null ? '' : String(st.text);
    ctx.save();
    ctx.beginPath();
    ctx.rect(r[0], r[1], r[2], r[3]);
    ctx.clip();
    ctx.font = size + 'px ' + FONT;
    ctx.textBaseline = 'middle';
    ctx.textAlign = st.align === 'left' ? 'left' : 'center';
    var tx = st.align === 'left' ? r[0] + 8 : r[0] + r[2] / 2;
    if (!txt) {
      ctx.globalAlpha = 0.3;
      ctx.fillStyle = st.color || '#2f2438';
      ctx.fillText(slot.hint || slot.label, tx, r[1] + r[3] / 2);
      ctx.restore();
      return;
    }
    var lh = size * (st.lh || 1.4);
    var lines = wrapLines(ctx, txt, r[2] - 10, !!slot.nowrap);
    var total = lines.length * lh;
    var start = r[1] + (r[3] - total) / 2 + lh / 2;
    ctx.fillStyle = st.color || '#2f2438';
    if (st.outline) {
      ctx.strokeStyle = st.outlineColor || 'rgba(255,255,255,0.92)';
      ctx.lineWidth = Math.max(2, size * 0.12);
      ctx.lineJoin = 'round';
    }
    for (var i = 0; i < lines.length; i++) {
      var y = start + i * lh;
      if (st.outline && typeof ctx.strokeText === 'function') ctx.strokeText(lines[i], tx, y);
      ctx.fillText(lines[i], tx, y);
    }
    ctx.restore();
  }

  /* 图标位渲染优先级：贴图 > 数值（创意字形）> 符号 */
  function drawIcon(ctx, slot, st) {
    var r = slot.rect;
    ctx.save();
    shapePath(ctx, slot.shape || 'circle', r);
    ctx.clip();
    var img = imgOf(st.src);
    if (ready(img)) {
      drawFitted(ctx, img, r, { fit: 'contain', scale: st.scale, dx: st.dx, dy: st.dy, rot: st.rot, adj: null });
    } else if (st.mode === 'num') {
      drawNumBadge(ctx, r, st);
    } else if (st.glyph) {
      var size = st.size || Math.round(Math.min(r[2], r[3]) * 0.64);
      ctx.fillStyle = st.color || '#f6ecd8';
      ctx.font = size + 'px ' + FONT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(st.glyph, r[0] + r[2] / 2 + (st.dx || 0), r[1] + r[3] / 2 + (st.dy || 0));
    }
    ctx.restore();
  }

  /* 数值创意外观：描暗底 + 亮色数字 + 描边/投影，字号跟随窗口 */
  function drawNumBadge(ctx, r, st) {
    var n = st.num == null ? 0 : Math.round(st.num);
    var s = st.size || Math.round(Math.min(r[2], r[3]) * 0.66);
    var cx = r[0] + r[2] / 2 + (st.dx || 0);
    var cy = r[1] + r[3] / 2 + (st.dy || 0);
    var txt = (n >= 0 ? '+' : '') + n;
    ctx.save();
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // 暗色圆底，让数字在任何底图上都清晰
    ctx.fillStyle = 'rgba(9,11,16,0.72)';
    ctx.beginPath();
    ctx.ellipse(cx, cy, r[2] * 0.34, r[3] * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '700 ' + s + 'px ' + FONT;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(9,11,16,0.9)';
    ctx.lineWidth = Math.max(2, s * 0.08);
    ctx.strokeText(txt, cx, cy);
    ctx.fillStyle = st.color || '#f6ecd8';
    ctx.fillText(txt, cx, cy);
    ctx.restore();
  }

  function drawRegions(ctx, st) {
    if (!st.regions || !st.regions.length) return;
    var art = PX.cardArt && PX.cardArt[curCard().art];
    var img = imgOf(art);
    if (!ready(img)) return;
    for (var i = 0; i < st.regions.length; i++) {
      var g = st.regions[i];
      var r = g.rect;
      ctx.save();
      ctx.beginPath();
      ctx.rect(r[0], r[1], r[2], r[3]);
      ctx.clip();
      withFilter(ctx, g.adj, function () { ctx.drawImage(img, 0, 0, D.w, D.h); });
      ctx.restore();
    }
  }

  function drawBase(ctx) {
    var card = curCard(), st = curState();
    ctx.clearRect(0, 0, D.w, D.h);
    var art = PX.cardArt && PX.cardArt[card.art];
    var img = imgOf(art);
    if (ready(img)) ctx.drawImage(img, 0, 0, D.w, D.h);
    else { ctx.fillStyle = '#161a22'; ctx.fillRect(0, 0, D.w, D.h); }
    drawRegions(ctx, st);
    for (var i = 0; i < card.slots.length; i++) {
      var s = card.slots[i];
      if (s.type === 'art') drawArt(ctx, s, st.art);
    }
    for (var j = 0; j < card.slots.length; j++) {
      var s2 = card.slots[j];
      if (s2.type === 'icon') drawIcon(ctx, s2, st.icons[s2.id]);
      else if (s2.type === 'text') drawText(ctx, s2, st.texts[s2.id]);
    }
  }

  function isSel(kind, id) { return !!sel && sel.kind === kind && sel.id === id; }

  function drawOverlay(ctx) {
    var card = curCard(), st = curState();
    ctx.clearRect(0, 0, D.w, D.h);
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.2;
    for (var i = 0; i < card.slots.length; i++) {
      var s = card.slots[i], r = s.rect;
      var on = isSel('slot', s.id);
      ctx.strokeStyle = on ? 'rgba(78,214,158,0.95)' : 'rgba(150,200,255,0.35)';
      ctx.strokeRect(r[0], r[1], r[2], r[3]);
      if (on) {
        ctx.save();
        if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(78,214,158,0.95)';
        ctx.lineWidth = 2;
        ctx.strokeRect(r[0] - 2, r[1] - 2, r[2] + 4, r[3] + 4);
        ctx.restore();
      }
    }
    ctx.strokeStyle = 'rgba(255,190,90,0.8)';
    for (var k = 0; k < st.regions.length; k++) {
      var rr = st.regions[k].rect;
      ctx.strokeRect(rr[0], rr[1], rr[2], rr[3]);
    }
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
    if (regionMode && drag && drag.rect) {
      ctx.strokeStyle = 'rgba(255,190,90,1)';
      ctx.lineWidth = 2;
      ctx.strokeRect(drag.rect[0], drag.rect[1], drag.rect[2], drag.rect[3]);
    }
  }

  function schedule() {
    if (pending) return;
    pending = true;
    raf(function () { pending = false; redraw(); });
  }

  function redraw() {
    if (!el.base || !el.over) return;
    try {
      var b = el.base.getContext('2d');
      if (canDraw(b)) drawBase(b);
      var o = el.over.getContext('2d');
      if (canDraw(o)) drawOverlay(o);
    } catch (e) { PX.__cstuErr = (e && e.stack) || String(e); }
  }

  /* ---------------- 槽位列表 ---------------- */

  function slotIcon(type) {
    return type === 'art' ? '▣' : (type === 'text' ? 'T' : '◉');
  }

  function renderSlotList() {
    if (!el.slots) return;
    var card = curCard(), st = curState();
    el.slots.innerHTML = '';
    var i, s;
    for (i = 0; i < card.slots.length; i++) {
      s = card.slots[i];
      var b = document.createElement('button');
      b.className = 'cstu-slot' + (isSel('slot', s.id) ? ' on' : '');
      b.setAttribute('type', 'button');
      b.setAttribute('data-slot', s.id);
      var state = s.type === 'text' ? (st.texts[s.id] || {}).text
        : (s.type === 'art' ? (st.art.src ? '已放入图片' : '空')
          : ((st.icons[s.id] || {}).src || (st.icons[s.id] || {}).glyph ? '已设置' : '空'));
      b.innerHTML = '<b>' + slotIcon(s.type) + '</b><span>' + esc(s.label) + '</span><i>' +
        esc(state ? String(state).slice(0, 6) : '空') + '</i>';
      b.addEventListener('click', function (ev) {
        select('slot', ev.currentTarget.getAttribute('data-slot'));
      });
      el.slots.appendChild(b);
    }
    for (i = 0; i < st.regions.length; i++) {
      (function (g, idx) {
        var b2 = document.createElement('button');
        b2.className = 'cstu-slot' + (isSel('region', g.id) ? ' on' : '');
        b2.setAttribute('type', 'button');
        b2.setAttribute('data-region', g.id);
        b2.innerHTML = '<b>▨</b><span>调色区域 ' + (idx + 1) + '</span><i>' +
          Math.round(g.rect[2]) + '×' + Math.round(g.rect[3]) + '</i>';
        b2.addEventListener('click', function () { select('region', g.id); });
        el.slots.appendChild(b2);
      })(st.regions[i], i);
    }
  }

  /* ---------------- 属性面板 ---------------- */

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function mk(tag, cls, txt) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt != null) n.textContent = txt;
    return n;
  }

  function field(label, node) {
    var w = mk('div', 'cstu-field');
    var l = mk('label', null, label);
    w.appendChild(l);
    w.appendChild(node);
    return w;
  }

  function rangeRow(label, value, min, max, step, fmt, onInput) {
    var wrap = mk('div', 'cstu-range');
    var lab = mk('div', 'cstu-range-top');
    lab.appendChild(mk('span', null, label));
    var v = mk('b', null, fmt ? fmt(value) : String(value));
    lab.appendChild(v);
    var inp = document.createElement('input');
    inp.type = 'range';
    inp.min = String(min);
    inp.max = String(max);
    inp.step = String(step);
    inp.value = String(value);
    inp.addEventListener('input', function () {
      var n = parseFloat(inp.value);
      v.textContent = fmt ? fmt(n) : String(n);
      onInput(n);
    });
    wrap.appendChild(lab);
    wrap.appendChild(inp);
    return wrap;
  }

  function selectRow(label, options, value, onChange) {
    var s = document.createElement('select');
    for (var i = 0; i < options.length; i++) {
      var o = document.createElement('option');
      o.value = options[i][0];
      o.textContent = options[i][1];
      if (options[i][0] === value) o.selected = true;
      s.appendChild(o);
    }
    s.addEventListener('change', function () { onChange(s.value); });
    return field(label, s);
  }

  function colorRow(label, value, onChange) {
    var inp = document.createElement('input');
    inp.type = 'color';
    inp.value = value || '#000000';
    inp.addEventListener('input', function () { onChange(inp.value); });
    return field(label, inp);
  }

  function textRow(label, value, onChange, placeholder) {
    var inp = document.createElement('input');
    inp.type = 'text';
    inp.value = value == null ? '' : value;
    if (placeholder) inp.placeholder = placeholder;
    inp.addEventListener('input', function () { onChange(inp.value); });
    return field(label, inp);
  }

  function areaRow(label, value, onChange, placeholder) {
    var inp = document.createElement('textarea');
    inp.rows = 4;
    inp.value = value == null ? '' : value;
    if (placeholder) inp.placeholder = placeholder;
    inp.addEventListener('input', function () { onChange(inp.value); });
    return field(label, inp);
  }

  function pickImage(onPick) {
    var b = mk('button', 'btn tiny wide', '选择图片…');
    b.setAttribute('type', 'button');
    b.addEventListener('click', function () {
      if (el.file) el.file.value = '';
      pickCb = onPick;
      if (el.file) el.file.click();
    });
    return b;
  }

  var pickCb = null;

  /* 从像素仓库挑一张已存作品，替代本地文件 */
  function pickVault(onPick) {
    var b = mk('button', 'btn tiny wide ghost cstu-vault-btn', '从仓库选图…');
    b.setAttribute('type', 'button');
    b.addEventListener('click', function () {
      if (!PX.vault) { toast('像素仓库未就绪'); return; }
      PX.vault.open({
        pick: function (src) {
          onPick(src);
          renderProps();
        }
      });
    });
    return b;
  }

  function renderProps() {
    if (!el.props) return;
    el.props.innerHTML = '';
    var card = curCard(), st = curState();

    var head = mk('div', 'cstu-props-head');
    head.appendChild(mk('h3', null, card.name + ' 卡'));
    head.appendChild(mk('p', 'cstu-tip', (card.desc || '') + '。拖动画面里的图可挪位置，滚轮可缩放。'));
    el.props.appendChild(head);

    if (!sel) {
      el.props.appendChild(mk('p', 'cstu-tip', '点左侧槽位或画布上的区域，开始编辑。'));
      var all = mk('button', 'btn tiny wide', '＋ 框选一块区域改颜色');
      all.setAttribute('type', 'button');
      all.addEventListener('click', beginRegion);
      el.props.appendChild(all);
      return;
    }

    if (sel.kind === 'region') {
      var g = null;
      for (var i = 0; i < st.regions.length; i++) if (st.regions[i].id === sel.id) g = st.regions[i];
      if (!g) { sel = null; renderProps(); return; }
      el.props.appendChild(mk('h4', 'cstu-sub', '调色区域'));
      el.props.appendChild(rangeRow('亮度', g.adj.b, -50, 50, 1, pct, function (v) { g.adj.b = v; touch(); }));
      el.props.appendChild(rangeRow('对比度', g.adj.c, -50, 50, 1, pct, function (v) { g.adj.c = v; touch(); }));
      el.props.appendChild(rangeRow('饱和度', g.adj.s, 0, 200, 1, pct, function (v) { g.adj.s = v; touch(); }));
      el.props.appendChild(rangeRow('色相', g.adj.h, -180, 180, 1, deg, function (v) { g.adj.h = v; touch(); }));
      var del = mk('button', 'btn tiny wide danger', '删除这块区域');
      del.setAttribute('type', 'button');
      del.addEventListener('click', function () {
        st.regions = st.regions.filter(function (x) { return x.id !== g.id; });
        sel = null; touch(); renderSlotList(); renderProps();
      });
      el.props.appendChild(del);
      return;
    }

    var slot = slotOf(card, sel.id);
    if (!slot) { sel = null; renderProps(); return; }

    if (slot.type === 'art') {
      var a = st.art;
      el.props.appendChild(mk('h4', 'cstu-sub', '插画开口'));
      el.props.appendChild(pickImage(function (src) { a.src = src; a.scale = 1; a.dx = 0; a.dy = 0; a.rot = 0; touch(); }));
      el.props.appendChild(pickVault(function (src) { a.src = src; a.scale = 1; a.dx = 0; a.dy = 0; a.rot = 0; touch(); }));
      el.props.appendChild(selectRow('适配方式', [['cover', '填满（可能裁切）'], ['contain', '完整显示'], ['stretch', '拉伸变形']], a.fit, function (v) { a.fit = v; touch(); }));
      el.props.appendChild(rangeRow('缩放', a.scale, 0.2, 3, 0.01, function (v) { return Math.round(v * 100) + '%'; }, function (v) { a.scale = v; touch(); }));
      el.props.appendChild(rangeRow('左右', a.dx, -200, 200, 1, px, function (v) { a.dx = v; touch(); }));
      el.props.appendChild(rangeRow('上下', a.dy, -200, 200, 1, px, function (v) { a.dy = v; touch(); }));
      el.props.appendChild(rangeRow('旋转', a.rot, -180, 180, 1, deg, function (v) { a.rot = v; touch(); }));
      el.props.appendChild(mk('h4', 'cstu-sub', '颜色调整'));
      el.props.appendChild(rangeRow('亮度', a.adj.b, -50, 50, 1, pct, function (v) { a.adj.b = v; touch(); }));
      el.props.appendChild(rangeRow('对比度', a.adj.c, -50, 50, 1, pct, function (v) { a.adj.c = v; touch(); }));
      el.props.appendChild(rangeRow('饱和度', a.adj.s, 0, 200, 1, pct, function (v) { a.adj.s = v; touch(); }));
      el.props.appendChild(rangeRow('色相', a.adj.h, -180, 180, 1, deg, function (v) { a.adj.h = v; touch(); }));
      return;
    }

    if (slot.type === 'text') {
      var t = st.texts[slot.id];
      el.props.appendChild(mk('h4', 'cstu-sub', slot.label));
      el.props.appendChild(areaRow('文字内容', t.text, function (v) { t.text = v; touch(); }, slot.hint));
      el.props.appendChild(rangeRow('字号', t.size, 10, 72, 1, px, function (v) { t.size = v; touch(); }));
      el.props.appendChild(rangeRow('行距', t.lh, 0.9, 2.2, 0.05, function (v) { return v.toFixed(2); }, function (v) { t.lh = v; touch(); }));
      el.props.appendChild(colorRow('颜色', t.color, function (v) { t.color = v; touch(); }));
      el.props.appendChild(selectRow('对齐', [['center', '居中'], ['left', '左对齐']], t.align, function (v) { t.align = v; touch(); }));
      var oc = mk('label', 'chk');
      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !!t.outline;
      cb.addEventListener('change', function () { t.outline = cb.checked; touch(); });
      oc.appendChild(cb);
      oc.appendChild(mk('span', null, '加白色描边（深色背景更清楚）'));
      el.props.appendChild(oc);
      return;
    }

    if (slot.type === 'icon') {
      var ic = st.icons[slot.id];
      el.props.appendChild(mk('h4', 'cstu-sub', slot.label));
      el.props.appendChild(pickImage(function (src) { ic.src = src; ic.glyph = ''; ic.mode = 'glyph'; touch(); }));

      /* 模式切换：贴图 / 符号 / 数值 */
      el.props.appendChild(field('显示方式', (function () {
        var seg = mk('div', 'seg cstu-seg');
        [['glyph', '符号'], ['num', '数值']].forEach(function (it) {
          var b = mk('button', (ic.mode === it[0] ? ' on' : ''), it[1]);
          b.setAttribute('type', 'button');
          b.setAttribute('data-icmode', it[0]);
          b.addEventListener('click', function () {
            ic.mode = it[0];
            if (it[0] === 'num') { ic.src = ''; ic.glyph = ''; }
            touch(); renderProps();
          });
          seg.appendChild(b);
        });
        return seg;
      })()));
      el.props.appendChild(pickVault(function (src) { ic.src = src; ic.glyph = ''; ic.mode = 'glyph'; touch(); }));

      if (ic.mode === 'num') {
        el.props.appendChild(field('数值（-100 ~ +100 整数）', (function () {
          var inp = document.createElement('input');
          inp.type = 'number';
          inp.min = '-100';
          inp.max = '100';
          inp.step = '1';
          inp.value = String(ic.num == null ? 0 : ic.num);
          inp.className = 'cstu-num';
          inp.addEventListener('input', function () {
            var n = Math.round(Number(inp.value));
            if (isNaN(n)) return;
            ic.num = clamp(n, -100, 100);
            inp.value = String(ic.num);
            touch();
          });
          return inp;
        })()));
        el.props.appendChild(mk('p', 'cstu-tip', '只接受 -100 到 +100 的整数，超出自动截断；正数自动带 + 号。'));
      } else {
        el.props.appendChild(textRow('或填一个符号', ic.glyph, (function (v) { ic.glyph = v.slice(0, 2); ic.mode = 'glyph'; touch(); }), '剑 / ⚔ / 火'));
        var chips = mk('div', 'cstu-chips');
        for (var gi = 0; gi < PX.CARD_GLYPHS.length; gi++) {
          var grp = PX.CARD_GLYPHS[gi];
          for (var ii = 0; ii < grp.items.length; ii++) {
            (function (ch) {
              var c2 = mk('button', 'cstu-chip', ch);
              c2.setAttribute('type', 'button');
              c2.addEventListener('click', function () { ic.glyph = ch; ic.src = ''; ic.mode = 'glyph'; touch(); renderProps(); });
              chips.appendChild(c2);
            })(grp.items[ii]);
          }
        }
        el.props.appendChild(chips);
      }

      el.props.appendChild(colorRow('图标颜色', ic.color, function (v) { ic.color = v; touch(); }));
      el.props.appendChild(rangeRow('大小', ic.size || 60, 10, 200, 1, px, function (v) { ic.size = v; touch(); }));
      el.props.appendChild(rangeRow('左右', ic.dx, -80, 80, 1, px, function (v) { ic.dx = v; touch(); }));
      el.props.appendChild(rangeRow('上下', ic.dy, -80, 80, 1, px, function (v) { ic.dy = v; touch(); }));
      el.props.appendChild(rangeRow('旋转', ic.rot, -180, 180, 1, deg, function (v) { ic.rot = v; touch(); }));
      var cl = mk('button', 'btn tiny wide ghost', '清空这个图标位');
      cl.setAttribute('type', 'button');
      cl.addEventListener('click', function () { ic.src = ''; ic.glyph = ''; ic.mode = 'glyph'; ic.num = 0; touch(); renderProps(); });
      el.props.appendChild(cl);
    }
  }

  function pct(v) { return Math.round(v) + '%'; }
  function deg(v) { return Math.round(v) + '°'; }
  function px(v) { return Math.round(v) + 'px'; }

  /* 数值改了：存盘 + 重画 + 刷新槽位摘要 */
  function touch() {
    save();
    schedule();
    renderSlotList();
  }

  /* ---------------- 交互 ---------------- */

  function select(kind, id) {
    sel = { kind: kind, id: id };
    renderSlotList();
    renderProps();
    schedule();
  }

  function toLocal(ev) {
    var rect = el.over.getBoundingClientRect ? el.over.getBoundingClientRect() : { left: 0, top: 0, width: D.w, height: D.h };
    var sx = rect.width ? D.w / rect.width : 1;
    var sy = rect.height ? D.h / rect.height : 1;
    return { x: (ev.clientX - rect.left) * sx, y: (ev.clientY - rect.top) * sy };
  }

  function hitSlot(x, y) {
    var card = curCard();
    for (var i = card.slots.length - 1; i >= 0; i--) {
      if (inRect(card.slots[i].rect, x, y)) return card.slots[i];
    }
    return null;
  }

  function beginRegion() {
    regionMode = true;
    toast('在卡牌上按住拖出一个矩形');
  }

  function onDown(ev) {
    if (!el.over) return;
    var p = toLocal(ev);
    if (regionMode) {
      drag = { kind: 'region', sx: p.x, sy: p.y, rect: [p.x, p.y, 0, 0] };
      return;
    }
    var slot = hitSlot(p.x, p.y);
    if (!slot) { sel = null; renderSlotList(); renderProps(); schedule(); return; }
    select('slot', slot.id);
    if (slot.type === 'art' || slot.type === 'icon') {
      var st = curState();
      var o = slot.type === 'art' ? st.art : st.icons[slot.id];
      drag = { kind: 'move', slot: slot, o: o, sx: p.x, sy: p.y, ox: o.dx || 0, oy: o.dy || 0 };
    }
  }

  function onMove(ev) {
    if (!drag) return;
    var p = toLocal(ev);
    if (drag.kind === 'region') {
      drag.rect = [
        Math.min(drag.sx, p.x), Math.min(drag.sy, p.y),
        Math.abs(p.x - drag.sx), Math.abs(p.y - drag.sy)
      ];
    } else if (drag.kind === 'move') {
      drag.o.dx = drag.ox + (p.x - drag.sx);
      drag.o.dy = drag.oy + (p.y - drag.sy);
    }
    schedule();
  }

  function onUp() {
    if (!drag) return;
    if (drag.kind === 'region') {
      regionMode = false;
      var r = drag.rect;
      if (r && r[2] > 8 && r[3] > 8) {
        var st = curState();
        var g = { id: 'r' + Date.now().toString(36), rect: r, adj: { b: 0, c: 0, s: 100, h: 0 } };
        st.regions.push(g);
        select('region', g.id);
        renderSlotList();
        renderProps();
      }
    }
    drag = null;
    save();
    schedule();
  }

  function onWheel(ev) {
    if (!sel || sel.kind !== 'slot') return;
    var slot = slotOf(curCard(), sel.id);
    if (!slot || (slot.type !== 'art' && slot.type !== 'icon')) return;
    if (typeof ev.preventDefault === 'function') ev.preventDefault();
    var st = curState();
    var o = slot.type === 'art' ? st.art : st.icons[slot.id];
    var d = ev.deltaY > 0 ? -0.05 : 0.05;
    o.scale = clamp((o.scale || 1) + d, 0.2, 4);
    touch();
  }

  /* ---------------- 导入图片 ---------------- */

  function shrinkDataURL(img, maxSide, cb) {
    try {
      var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
      var s = Math.min(1, maxSide / Math.max(w, h));
      var c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * s));
      c.height = Math.max(1, Math.round(h * s));
      var cx = c.getContext('2d');
      if (cx && typeof cx.drawImage === 'function' && canDraw(cx)) cx.drawImage(img, 0, 0, c.width, c.height);
      var out = c.toDataURL ? c.toDataURL('image/webp', 0.92) : img.src;
      cb(out === 'data:,' ? img.src : out);
    } catch (e) {
      cb(img.src);
    }
  }

  function onFile(ev) {
    var f = ev && ev.target && ev.target.files && ev.target.files[0];
    if (!f || !pickCb) return;
    var cb = pickCb;
    pickCb = null;
    try {
      var fr = new FileReader();
      fr.onload = function () {
        var img = new Image();
        img.onload = function () { shrinkDataURL(img, 1400, function (src) { cb(src); }); };
        img.onerror = function () { toast('这张图片读不出来'); };
        img.src = String(fr.result);
      };
      fr.onerror = function () { toast('读取文件失败'); };
      fr.readAsDataURL(f);
    } catch (e) { toast('读取文件失败'); }
  }

  /* ---------------- 导出 ---------------- */

  /* 把当前卡牌合成到一张新画布，返回 {canvas, scale} 供导出与测试复用 */
  function compose(scale) {
    scale = scale || D.exportScale || 2;
    var c = document.createElement('canvas');
    c.width = Math.round(D.w * scale);
    c.height = Math.round(D.h * scale);
    var ctx = c.getContext('2d');
    if (!canDraw(ctx)) return null;
    ctx.save();
    ctx.scale(scale, scale);
    drawBase(ctx);
    ctx.restore();
    return { canvas: c, scale: scale };
  }

  function renderToDataURL(scale) {
    var out = compose(scale);
    if (!out || !out.canvas.toDataURL) return '';
    return out.canvas.toDataURL('image/png');
  }

  function exportPNG() {
    var out = compose();
    if (!out) { toast('当前环境不支持导出'); return; }
    var c = out.canvas;
    try {
      if (c.toBlob) {
        c.toBlob(function (b) {
          if (b && PX.saveBlob) PX.saveBlob(b, '卡牌_' + curCard().id + '_' + Date.now() + '.png');
          else toast('导出失败');
        }, 'image/png');
      } else { toast('导出失败'); }
    } catch (e) { toast('导出失败：' + e.message); }
  }

  /* ---------------- 存入像素仓库 ---------------- */

  function stamp() {
    var d = new Date();
    function p2(n) { return n < 10 ? '0' + n : String(n); }
    return p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + ' ' +
      p2(d.getHours()) + ':' + p2(d.getMinutes());
  }

  /* 把当前卡牌合成一张图，交给像素仓库去选板块 */
  function saveToVault() {
    if (!PX.vault) { toast('像素仓库未就绪'); return false; }
    var out = compose();
    if (!out || !out.canvas) { toast('当前环境不支持存入仓库', 'err'); return false; }
    return PX.vault.saveCanvas(out.canvas, {
      name: curCard().name + ' · ' + stamp()
    });
  }

  /* ---------------- 卡框切换 ---------------- */

  /* 切到另一张卡框；无效 id 静默忽略 */
  function setCard(id) {
    var card = findCard(id);
    if (!card) return false;
    STORE.card = card.id;
    sel = null;
    stateOf(card.id);
    save();
    if (!el.cards && !el.slots) return true;
    renderTabs(); renderSlotList(); renderProps(); schedule();
    return true;
  }

  function renderTabs() {
    if (!el.cards) return;
    el.cards.innerHTML = '';
    for (var i = 0; i < PX.CARDS.length; i++) {
      (function (card) {
        var b = mk('button', 'cstu-tab' + (card.id === STORE.card ? ' on' : ''), card.name);
        b.setAttribute('type', 'button');
        b.title = card.desc;
        b.addEventListener('click', function () { setCard(card.id); });
        el.cards.appendChild(b);
      })(PX.CARDS[i]);
    }
  }

  function resetCard() {
    STORE.byCard[STORE.card] = blankCard(curCard());
    sel = null;
    save();
    renderSlotList(); renderProps(); schedule();
    toast('已重置这张卡');
  }

  /* ---------------- 开关 ---------------- */

  function open() {
    if (!el.root) return;
    el.root.hidden = false;
    if (document.body && document.body.classList) document.body.classList.add('cstu-open');
    sel = null;
    renderTabs(); renderSlotList(); renderProps(); schedule();
  }

  function close() {
    if (!el.root) return;
    el.root.hidden = true;
    if (document.body && document.body.classList) document.body.classList.remove('cstu-open');
  }

  function init() {
    el.root = byId('card-studio');
    if (!el.root) return;

    el.base = byId('cstu-base');
    el.over = byId('cstu-over');
    el.slots = byId('cstu-slots');
    el.props = byId('cstu-props');
    el.cards = byId('cstu-cards');
    el.file = byId('cstu-file');

    var btn = byId('btn-card');
    if (btn) btn.addEventListener('click', open);
    var x = byId('cstu-close');
    if (x) x.addEventListener('click', close);
    var rs = byId('cstu-reset');
    if (rs) rs.addEventListener('click', resetCard);
    var ex = byId('cstu-export');
    if (ex) ex.addEventListener('click', exportPNG);
    var sv = byId('cstu-vault');
    if (sv) sv.addEventListener('click', saveToVault);
    var imp = byId('cstu-region');
    if (imp) imp.addEventListener('click', function () { beginRegion(); });

    if (el.file) el.file.addEventListener('change', onFile);
    if (el.root) el.root.addEventListener('click', function (ev) {
      if (ev.target === el.root) close();
    });
    if (el.over) {
      el.over.addEventListener('pointerdown', onDown);
      el.over.addEventListener('pointermove', onMove);
      el.over.addEventListener('pointerup', onUp);
      el.over.addEventListener('pointercancel', onUp);
      el.over.addEventListener('wheel', onWheel, { passive: false });
    }
    if (document && document.addEventListener) {
      document.addEventListener('keydown', function (ev) {
        if (ev && ev.key === 'Escape' && el.root && !el.root.hidden) {
          if (regionMode) { regionMode = false; drag = null; schedule(); }
          else close();
        }
      });
    }

    load();
    stateOf(STORE.card);
    if (document && document.fonts && document.fonts.ready && document.fonts.ready.then) {
      try { document.fonts.ready.then(function () { schedule(); }); } catch (e) { /* ignore */ }
    }
    schedule();
  }

  PX.cardStudio = {
    init: init,
    open: open,
    close: close,
    select: select,
    setCard: setCard,
    exportPNG: exportPNG,
    saveToVault: saveToVault,
    compose: compose,
    renderToDataURL: renderToDataURL,
    getState: function () { return curState(); },
    getStore: function () { return STORE; }
  };
})(window.PX = window.PX || {});
