/* ===========================================================
   test/card.test.js — 卡牌编辑功能

   覆盖：
     · 卡牌模板数据完整性（三张卡、六个槽位、坐标在画布内）
     · 内置卡框素材已打包为 data URI，且能对上模板
     · 工作台 DOM 契约（所需 id 全部存在于 index.html）
     · 脚本加载顺序（数据在 boot 之前）
     · 工作台开合、切卡、状态模型自愈
     · 源码约束（无外链、无 fetch、无 module）
   =========================================================== */
'use strict';

const fs = require('fs');
const vm = require('vm');
const path = require('path');
const { loadHTML } = require('./dom.shim.js');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const doc = loadHTML(html);

let pass = 0, fail = 0;
const errors = [];
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✔ ' + name); }
  else { fail++; console.log('  ✘ ' + name + (extra !== undefined ? '  → ' + extra : '')); }
}

/* ---------- localStorage 垫片 ---------- */
const store = {};
const localStorageShim = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
  clear: () => { Object.keys(store).forEach(k => delete store[k]); }
};

const g = {
  console: { log: () => {}, warn: () => {}, error: (...a) => errors.push(a.join(' ')) },
  performance: { now: () => Number(process.hrtime.bigint() / 1000n) / 1000 },
  setTimeout, clearTimeout, setInterval, clearInterval,
  Image: function () {},
  Blob,
  URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} },
  TextEncoder, atob, btoa,
  document: doc,
  localStorage: localStorageShim,
  addEventListener() {}
};
g.window = g; g.self = g; g.globalThis = g;

const ctx = vm.createContext(g);
[...html.matchAll(/<script\s+src="([^"]+)"><\/script>/g)]
  .map(m => m[1])
  .forEach(s => vm.runInContext(fs.readFileSync(path.join(ROOT, s), 'utf8'), ctx, { filename: s }));

const PX = g.PX;

function el(id) { return doc.getElementById(id); }
function css(sel) { return fs.readFileSync(path.join(ROOT, 'css/app.css'), 'utf8').indexOf(sel) >= 0; }

/* ---------------- A. 模板数据 ---------------- */
console.log('\n[A] 卡牌模板数据');
ok('PX.CARD_DESIGN 存在', !!PX.CARD_DESIGN, typeof PX.CARD_DESIGN);
ok('设计画布 627x940', PX.CARD_DESIGN && PX.CARD_DESIGN.w === 627 && PX.CARD_DESIGN.h === 940,
  PX.CARD_DESIGN && (PX.CARD_DESIGN.w + 'x' + PX.CARD_DESIGN.h));
ok('PX.CARDS 是数组', Array.isArray(PX.CARDS), typeof PX.CARDS);
ok('内置四张卡框', PX.CARDS.length === 4, PX.CARDS.length);

const NEED_IDS = ['art', 'body', 'name', 'i1', 'i2', 'i3'];
const SHAPES = { a: 'arch', c: 'circle', d: 'hex', e: 'arch' };
let tplBad = null;
PX.CARDS.forEach(function (card) {
  if (tplBad) return;
  if (!card.id || !card.name) { tplBad = '缺 id/name'; return; }
  if (!card.art) { tplBad = card.id + ' 缺 art 键'; return; }
  if (!card.slots || card.slots.length !== 6) { tplBad = card.id + ' 槽位数=' + (card.slots && card.slots.length); return; }
  const ids = card.slots.map(function (s) { return s.id; });
  NEED_IDS.forEach(function (n) { if (ids.indexOf(n) < 0) tplBad = card.id + ' 缺槽位 ' + n; });
  card.slots.forEach(function (s) {
    const r = s.rect;
    if (!r || r.length !== 4) { tplBad = card.id + '/' + s.id + ' rect 非法'; return; }
    if (r[2] <= 0 || r[3] <= 0) tplBad = card.id + '/' + s.id + ' 尺寸为 0';
    if (r[0] < 0 || r[1] < 0 || r[0] + r[2] > PX.CARD_DESIGN.w || r[1] + r[3] > PX.CARD_DESIGN.h) {
      tplBad = card.id + '/' + s.id + ' 超出画布';
    }
    if (s.type === 'art' && s.shape !== SHAPES[card.id]) tplBad = card.id + ' 开口形状不符';
    if (s.type === 'text' && (!s.size || !s.color)) tplBad = card.id + '/' + s.id + ' 缺字号或颜色';
  });
});
ok('模板结构完整（四卡 × 六槽，坐标在画布内）', !tplBad, tplBad);

ok('槽位含插画开口', PX.CARDS.every(function (c) {
  return c.slots.some(function (s) { return s.type === 'art'; });
}));
ok('槽位含两个文字槽', PX.CARDS.every(function (c) {
  return c.slots.filter(function (s) { return s.type === 'text'; }).length === 2;
}));
ok('槽位含三个图标位', PX.CARDS.every(function (c) {
  return c.slots.filter(function (s) { return s.type === 'icon'; }).length === 3;
}));

/* ---------------- B. 素材 ---------------- */
console.log('\n[B] 内置卡框素材');
ok('PX.cardArt 存在', !!PX.cardArt, typeof PX.cardArt);
let artBad = null;
PX.CARDS.forEach(function (c) {
  const d = PX.cardArt && PX.cardArt[c.art];
  if (typeof d !== 'string') artBad = c.art + ' 缺素材';
  else if (d.indexOf('data:image/webp;base64,') !== 0) artBad = c.art + ' 不是内嵌 WEBP';
  else if (d.length < 50000) artBad = c.art + ' 体积过小（可能打包失败）';
});
ok('四张卡框均已内嵌（data URI）', !artBad, artBad);

/* ---------------- C. 符号库 ---------------- */
console.log('\n[C] 内置符号');
ok('PX.CARD_GLYPHS 存在', !!PX.CARD_GLYPHS, typeof PX.CARD_GLYPHS);
let glyphBad = null;
const groups = PX.CARD_GLYPHS;
if (!Array.isArray(groups) || groups.length < 2) glyphBad = '分组不足';
else groups.forEach(function (grp) {
  if (!grp || !grp.group) glyphBad = '分组缺名称';
  if (!Array.isArray(grp.items) || !grp.items.length) glyphBad = (grp && grp.group) + ' 为空';
  else grp.items.forEach(function (ch) {
    if (typeof ch !== 'string' || ch.length < 1) glyphBad = grp.group + ' 含非法字符';
  });
});
ok('符号库非空且分组完整', !glyphBad, glyphBad);

/* ---------------- D. DOM 契约 ---------------- */
console.log('\n[D] 工作台 DOM 契约');
ok('顶栏有「卡牌编辑」按钮', !!el('btn-card'));
const CIDS = ['card-studio', 'cstu-title', 'cstu-cards', 'cstu-region', 'cstu-reset', 'cstu-export',
  'cstu-close', 'cstu-slots', 'cstu-stage', 'cstu-base', 'cstu-over', 'cstu-props', 'cstu-file'];
const missing = CIDS.filter(function (id) { return !el(id); });
ok('工作台所需 id 全部存在', missing.length === 0, missing.join(','));

/* 脚本顺序：数据在 boot 之前 */
const srcs = [...html.matchAll(/<script\s+src="([^"]+)"><\/script>/g)].map(function (m) { return m[1]; });
const iBoot = srcs.indexOf('js/boot.js');
ok('boot.js 仍是最后一个脚本', iBoot === srcs.length - 1, srcs[srcs.length - 1]);
ok('cards.js 在 boot 之前', iBoot > srcs.indexOf('data/cards.js') && srcs.indexOf('data/cards.js') >= 0);
ok('card-art.js 在 boot 之前', iBoot > srcs.indexOf('data/card-art.js') && srcs.indexOf('data/card-art.js') >= 0);
ok('card-studio.js 在 boot 之前', iBoot > srcs.indexOf('js/ui/card-studio.js'));

/* ---------------- E. 工作台行为 ---------------- */
console.log('\n[E] 工作台行为');
ok('PX.cardStudio 方法齐全',
  PX.cardStudio && ['init', 'open', 'close', 'select', 'setCard', 'exportPNG', 'compose', 'renderToDataURL', 'getState', 'getStore']
    .every(function (k) { return typeof PX.cardStudio[k] === 'function'; }));

const studio = el('card-studio');
PX.cardStudio.init();
ok('初始化后默认隐藏', studio.hidden === true);

PX.cardStudio.open();
ok('打开后显示', studio.hidden === false);
ok('打开后锁定页面滚动（body.cstu-open）',
  doc.body.classList.contains('cstu-open'));

const st0 = PX.cardStudio.getStore();
ok('默认选中第一张卡', st0.card === 'a', st0.card);

PX.cardStudio.setCard('c');
ok('切换卡生效', PX.cardStudio.getStore().card === 'c', PX.cardStudio.getStore().card);
PX.cardStudio.setCard('zzz');
ok('无效卡 id 不改变选中', PX.cardStudio.getStore().card === 'c', PX.cardStudio.getStore().card);

const s = PX.cardStudio.getState();
ok('状态含插画/文字/图标/区域',
  !!s.art && !!s.texts && !!s.texts.body && !!s.icons && !!s.icons.i1 && Array.isArray(s.regions));
ok('文字槽结构完整（内容/字号/颜色）',
  typeof s.texts.body.text === 'string' && s.texts.body.size > 0 && !!s.texts.body.color,
  JSON.stringify(s.texts.body));
ok('图标位结构完整（图/符号/色/变换）',
  typeof s.icons.i1.glyph === 'string' && !!s.icons.i1.color &&
  typeof s.icons.i1.scale === 'number', JSON.stringify(s.icons.i1));
ok('图标位支持数值模式（mode/num 字段）',
  (s.icons.i1.mode === 'glyph' || s.icons.i1.mode === 'num') &&
  typeof s.icons.i1.num === 'number', JSON.stringify(s.icons.i1));

/* 自愈：破坏状态后仍可读取 */
const st = PX.cardStudio.getStore();
if (st.byCard && st.byCard.c) { delete st.byCard.c.icons; delete st.byCard.c.texts; }
const healed = PX.cardStudio.getState();
ok('状态缺字段可自愈', !!healed.icons && !!healed.icons.i1 && !!healed.texts.body);

PX.cardStudio.close();
ok('关闭后隐藏', studio.hidden === true);
ok('关闭后恢复滚动', !doc.body.classList.contains('cstu-open'));

/* 持久化（有 localStorage 时） */
ok('状态写入 localStorage', !!store['px.card.v1'], Object.keys(store).join(','));
let persisted = null;
try { persisted = JSON.parse(store['px.card.v1']); } catch (e) { persisted = null; }
ok('持久化内容可解析且含选中卡', !!persisted && persisted.card === 'c', persisted && persisted.card);

/* ---------------- F. 源码约束 ---------------- */
console.log('\n[F] 源码约束');
const jsFiles = srcs.filter(function (f) { return /\.js$/.test(f); });
let srcBad = null;
jsFiles.forEach(function (f) {
  const code = fs.readFileSync(path.join(ROOT, f), 'utf8');
  if (/fetch\s*\(/.test(code)) srcBad = f + ' 含 fetch(';
  if (/XMLHttpRequest/.test(code)) srcBad = f + ' 含 XMLHttpRequest';
});
ok('无网络请求', !srcBad, srcBad);
ok('无 type="module"', html.indexOf('type="module"') < 0);
ok('样式已内置（.cstu 选择器存在于 css）', css('.cstu'));

/* ---------------- 汇总 ---------------- */
console.log('\n' + (fail ? '✘' : '✔') + ' card.test.js: ' + pass + ' passed, ' + fail + ' failed');
if (errors.length) { console.log('console.error:\n  ' + errors.join('\n  ')); }
process.exit(fail ? 1 : 0);
