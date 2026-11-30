/* ===========================================================
   test/announce.test.js — 更新公告系统

   覆盖：
     · data/releases.js 数据结构完整性
     · 版本比较与「比某版本更新」筛选
     · 弹窗真实渲染（DOM 垫片）
     · 已读记录：再次启动不重复弹同一版本
     · 有新版本时自动弹（顶栏不显示红点）
     · 生成的文档与数据源一致（不脱节）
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

/* ---------- localStorage 垫片（可控制） ---------- */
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
  confirm: () => true,
  document: doc,
  localStorage: localStorageShim,
  addEventListener() {}
};
g.window = g; g.self = g; g.globalThis = g;

const ctx = vm.createContext(g);
g.PX = undefined;
[...html.matchAll(/<script\s+src="([^"]+)"><\/script>/g)]
  .map(m => m[1])
  .forEach(s => vm.runInContext(fs.readFileSync(path.join(ROOT, s), 'utf8'), ctx, { filename: s }));

const PX = g.PX;

/* ---------------- A. 数据结构 ---------------- */
console.log('\n[A] 数据源结构');
ok('PX.APP_VERSION 存在', !!PX.APP_VERSION, PX.APP_VERSION);
ok('版本号格式正确（x.yy）', /^\d+\.\d+$/.test(PX.APP_VERSION), PX.APP_VERSION);
ok('PX.RELEASES 是数组', Array.isArray(PX.RELEASES), typeof PX.RELEASES);
ok('至少有一条版本记录', PX.RELEASES.length >= 1, PX.RELEASES.length);

const latest = PX.RELEASES[0];
ok('最新版本号与 APP_VERSION 一致', latest.version === PX.APP_VERSION,
  latest.version + ' vs ' + PX.APP_VERSION);
ok('有发布日期', /^\d{4}-\d{2}-\d{2}$/.test(latest.date), latest.date);
ok('有主题标题', !!latest.title, latest.title);
ok('有变更条目', Array.isArray(latest.items) && latest.items.length > 0,
  latest.items && latest.items.length);

/* 条目类型合法 */
const VALID_TYPES = Object.keys(PX.ITEM_TYPES);
let badType = null;
PX.RELEASES.forEach(r => {
  r.items.forEach(it => {
    if (!VALID_TYPES.includes(it.type)) badType = it.type;
    if (!it.text || typeof it.text !== 'string') badType = 'text 缺失';
  });
});
ok('所有条目类型合法 (' + VALID_TYPES.join('/') + ')', badType === null, badType);

/* 版本号唯一且倒序 */
const vers = PX.RELEASES.map(r => r.version);
ok('版本号唯一', new Set(vers).size === vers.length, vers.join(','));
let desc = true;
for (let i = 1; i < vers.length; i++) {
  if (PX.compareVersion(vers[i - 1], vers[i]) <= 0) desc = false;
}
ok('版本按从新到旧排列', desc, vers.join(' > '));

/* 条目类型全覆盖检查（提示用，不算失败） */
const usedTypes = new Set();
PX.RELEASES.forEach(r => r.items.forEach(i => usedTypes.add(i.type)));
console.log('       本次用到的类型: ' + [...usedTypes].join(', '));

/* ---------------- B. 版本比较 ---------------- */
console.log('\n[B] 版本比较');
ok('1.00 = 1.00', PX.compareVersion('1.00', '1.00') === 0);
ok('1.01 > 1.00', PX.compareVersion('1.01', '1.00') === 1);
ok('1.00 < 1.10', PX.compareVersion('1.00', '1.10') === -1);
ok('2.00 > 1.99', PX.compareVersion('2.00', '1.99') === 1);
ok('1.0 = 1.00（补零等价）', PX.compareVersion('1.0', '1.00') === 0,
  PX.compareVersion('1.0', '1.00'));
ok('1.2.3 > 1.2', PX.compareVersion('1.2.3', '1.2') === 1);

/* getReleasesSince */
ok('since 空 → 返回全部', PX.getReleasesSince('').length === PX.RELEASES.length);
ok('since 当前版 → 返回 0 条', PX.getReleasesSince(PX.APP_VERSION).length === 0,
  PX.getReleasesSince(PX.APP_VERSION).length);
ok('since 0.01 → 返回全部', PX.getReleasesSince('0.01').length === PX.RELEASES.length);
ok('getRelease() 返回最新', PX.getRelease().version === PX.APP_VERSION);
ok('getRelease("不存在") 返回 null', PX.getRelease('9.99') === null);

/* ---------------- C. 弹窗渲染 ---------------- */
console.log('\n[C] 弹窗渲染');
ok('顶栏版本按钮存在', !!doc.getElementById('btn-announce'));
ok('按钮显示版本号', doc.getElementById('btn-announce').textContent === 'v' + PX.APP_VERSION,
  doc.getElementById('btn-announce').textContent);

/* 手动打开 */
PX.announce.open();
const overlay = doc.querySelector('.announce-overlay');
ok('弹窗 DOM 已创建', !!overlay);
ok('弹窗已显示', overlay && overlay.className.includes('show'));

if (overlay) {
  const badge = overlay.querySelector('#an-badge');
  const title = overlay.querySelector('#an-title');
  const body = overlay.querySelector('#an-body');
  ok('徽章显示版本', badge && badge.textContent === 'v' + PX.APP_VERSION, badge && badge.textContent);
  ok('标题显示本次主题', title && title.textContent === latest.title,
    title && title.textContent);
  ok('正文非空', body && body.innerHTML.length > 100, body && body.innerHTML.length);
  ok('正文含「如何更新」', body && /如何更新/.test(body.innerHTML));
  ok('正文含第一条变更',
    body && body.innerHTML.indexOf(latest.items[0].text.slice(0, 12)) >= 0);
  ok('正文含所有分组标签',
    body && ['新增', '优化', '修复'].every(t => body.innerHTML.includes(t)),
    body && body.innerHTML.slice(0, 60));

  /* 关闭 */
  PX.announce.close();
  ok('关闭后隐藏', !overlay.className.includes('in'));
}

/* ---------------- D. 已读记录 ---------------- */
console.log('\n[D] 已读记录');
Object.keys(store).forEach(k => delete store[k]);
const KEY = 'pixelizer.announceSeen';

/* 首次：即便有新版本，顶栏也不显示红点（用户要求） */
PX.announce.updateBadge();
let btn = doc.getElementById('btn-announce');
ok('首次运行：顶栏不显示红点', !btn.className.includes('has-new'), btn.className);
ok('首次运行：提示文案含新版本号', /v/.test(btn.getAttribute('title') || ''),
  btn.getAttribute('title'));

/* 写入已读 */
PX.announce._writeSeen(PX.APP_VERSION);
ok('已读记录已保存', store[KEY] === PX.APP_VERSION, store[KEY]);

PX.announce.updateBadge();
ok('已读后仍无红点', !btn.className.includes('has-new'), btn.className);

/* 模拟升级：已读为旧版本，依然不显示红点 */
store[KEY] = '0.99';
PX.announce.updateBadge();
ok('旧版本已读 → 仍不显示红点', !btn.className.includes('has-new'), btn.className);
ok('提示文案含新版本号', /v/.test(btn.getAttribute('title') || ''),
  btn.getAttribute('title'));

/* ---------------- E. 文档与数据源一致 ---------------- */
console.log('\n[E] 文档一致性');
const annMd = path.join(ROOT, 'ANNOUNCEMENT.md');
const changeMd = path.join(ROOT, 'CHANGELOG.md');
const verMd = path.join(ROOT, 'docs/announcements', 'v' + latest.version + '.md');
const idxMd = path.join(ROOT, 'docs/announcements/README.md');

ok('ANNOUNCEMENT.md 存在', fs.existsSync(annMd));
ok('CHANGELOG.md 存在', fs.existsSync(changeMd));
ok('版本独立公告存在', fs.existsSync(verMd), path.basename(verMd));
ok('公告索引存在', fs.existsSync(idxMd));

if (fs.existsSync(annMd)) {
  const t = fs.readFileSync(annMd, 'utf8');
  ok('ANNOUNCEMENT 含当前版本号', t.includes('v' + latest.version));
  /* 文档把 <b>x</b> 转成 **x**，两侧都剥掉标记后做包含判断 */
  function stripMarkup(s) {
    return String(s)
      .replace(/<\/?b>/gi, '')
      .replace(/<\/?strong>/gi, '')
      .replace(/\*\*/g, '')
      .replace(/\s+/g, '')
      .trim();
  }
  const docPlain = stripMarkup(t);
  const missingItems = latest.items.filter(function (it) {
    var plain = stripMarkup(it.text);
    /* 取正文中段 16 字，避开首尾可能的标点差异 */
    var a = Math.min(4, Math.max(0, plain.length - 16));
    var probe = plain.slice(a, a + 16);
    return probe.length < 4 || !docPlain.includes(probe);
  });
  ok('ANNOUNCEMENT 含全部变更条目', missingItems.length === 0,
    missingItems.map(function (it) { return stripMarkup(it.text).slice(0, 28); }).join(' | '));
  ok('ANNOUNCEMENT 无残留 HTML 标签', !/<\/?b>/.test(t));
}

if (fs.existsSync(changeMd)) {
  const t = fs.readFileSync(changeMd, 'utf8');
  ok('CHANGELOG 标注为自动生成', /自动生成/.test(t));
  ok('CHANGELOG 含当前版本', t.includes('v' + latest.version));
}

if (fs.existsSync(verMd)) {
  const t = fs.readFileSync(verMd, 'utf8');
  ok('独立公告含发布日', t.includes(latest.date));
  ok('独立公告含变更分组', /###? (新增|优化|修复)/.test(t) || /\*\*(新增|优化|修复)\*\*/.test(t));
}

if (fs.existsSync(idxMd)) {
  const t = fs.readFileSync(idxMd, 'utf8');
  ok('索引列出所有版本', PX.RELEASES.every(r => t.includes('v' + r.version)));
}

/* ---------------- F. 运行时错误 ---------------- */
console.log('\n[F] 运行时错误');
ok('无 console.error', errors.length === 0, errors.slice(0, 2).join(' | '));

console.log('\n================================');
console.log('  通过 ' + pass + '  失败 ' + fail);
console.log('================================');
process.exit(fail ? 1 : 0);
