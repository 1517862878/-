/* ===========================================================
   test/vault.test.js — 像素仓库

   覆盖：
     · 5 个板块定义（角色 / 武器 / 法术 / 地表 / 英雄）
     · DOM 契约（顶栏按钮、仓库弹层、存入弹层所需 id）
     · 脚本顺序（vault.js 在 boot 之前）与样式落地
     · 开合、板块切换、存入（画布 → dataURL → localStorage）
     · 改名 / 移入 / 删除 / 选图模式回传
     · 卡牌编辑的「存入仓库」接线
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

/* ---------------- A. 板块定义 ---------------- */
console.log('\n[A] 板块定义');
ok('PX.vault 存在', !!PX.vault, typeof PX.vault);
ok('恰好 5 个板块', PX.vault.CATS.length === 5, PX.vault.CATS.length);
ok('板块顺序为 角色/武器/法术/地表/英雄',
  PX.vault.CATS.map(c => c.label).join('/') === '角色/武器/法术/地表/英雄',
  PX.vault.CATS.map(c => c.label).join('/'));
ok('板块 id 唯一且带说明',
  new Set(PX.vault.CATS.map(c => c.id)).size === 5 &&
  PX.vault.CATS.every(c => c.desc && c.glyph));

/* ---------------- B. DOM 契约 ---------------- */
console.log('\n[B] DOM 契约');
const IDS = ['btn-vault', 'vault', 'vault-tabs', 'vault-grid', 'vault-empty', 'vault-stat',
  'vault-pickbar', 'vault-pick-cancel', 'vault-close', 'vault-save', 'vault-save-name',
  'vault-save-cats', 'vault-save-thumb', 'vault-save-ok', 'vault-save-cancel',
  'vault-zoom', 'vault-zoom-img', 'vault-zoom-cap', 'cstu-vault'];
const missing = IDS.filter(id => !el(id));
ok('仓库所需 id 全部存在', missing.length === 0, missing.join(','));

const srcs = [...html.matchAll(/<script\s+src="([^"]+)"><\/script>/g)].map(m => m[1]);
const iBoot = srcs.indexOf('js/boot.js');
ok('vault.js 在 boot 之前', iBoot > srcs.indexOf('js/ui/vault.js') && srcs.indexOf('js/ui/vault.js') >= 0);
ok('boot.js 仍是最后一个脚本', iBoot === srcs.length - 1, srcs[srcs.length - 1]);
ok('样式已内置（.vault 选择器存在于 css）', css('.vault-grid'));

/* ---------------- C. 开合与板块切换 ---------------- */
console.log('\n[C] 开合与板块切换');
PX.vault.init();
const root = el('vault');
ok('初始隐藏', root.hidden === true);
PX.vault.open();
ok('打开后显示', root.hidden === false);
ok('打开后锁定页面滚动', doc.body.classList.contains('vault-open'));
ok('渲染出 5 个板块标签', el('vault-tabs').querySelectorAll('[data-cat]').length === 5);

const tabs = el('vault-tabs').querySelectorAll('[data-cat]');
tabs[2].emit('click');
ok('点击板块标签切换', el('vault-tabs').querySelectorAll('.vault-tab.on')[0].getAttribute('data-cat') === 'spell');
PX.vault.close();
ok('关闭后隐藏并解锁滚动',
  root.hidden === true && !doc.body.classList.contains('vault-open'));

/* ---------------- D. 存入 ---------------- */
console.log('\n[D] 存入流程');
const canvas = doc.createElement('canvas');
canvas.width = 1000;
canvas.height = 1500;
ok('saveCanvas 能打开存入面板', PX.vault.saveCanvas(canvas, { name: '测试卡' }) === true);
ok('存入面板显示出来', el('vault-save').hidden === false);
ok('作品名已预填', el('vault-save-name').value === '测试卡', el('vault-save-name').value);
ok('存入面板渲染 5 个板块', el('vault-save-cats').querySelectorAll('[data-cat]').length === 5);

const catBtns = el('vault-save-cats').querySelectorAll('[data-cat]');
catBtns[3].emit('click');                   // 地表
ok('选中板块高亮', el('vault-save-cats').querySelectorAll('.vault-cat-btn.on')[0]
  .getAttribute('data-cat') === 'land');

el('vault-save-ok').emit('click');
ok('存入后面板关闭', el('vault-save').hidden === true);
ok('作品落到地表板块', PX.vault.count('land') === 1, PX.vault.count('land'));
const first = PX.vault.list('land')[0];
ok('作品数据结构完整（名字/图/板块/尺寸/时间）',
  !!first && first.name === '测试卡' && /^data:image\//.test(first.src) &&
  first.cat === 'land' && first.w > 0 && first.h > 0 && first.ts > 0,
  first && JSON.stringify({ n: first.name, c: first.cat, w: first.w, h: first.h }));
ok('写入 localStorage', !!store['px.vault.v1']);
ok('存入的画布已按最长边缩到 ≤900',
  Math.max(first.w, first.h) <= 900, first.w + 'x' + first.h);

/* 再存一张，验证「最新在前」与计数 */
PX.vault.add('data:image/webp;base64,AAAA', { cat: 'char', name: '第二个', w: 600, h: 900 });
ok('最新作品排在最前', PX.vault.list('char')[0].name === '第二个');
ok('板块计数独立', PX.vault.count('char') === 1 && PX.vault.count('weapon') === 0);
ok('总数统计正确', PX.vault.count() === 2, PX.vault.count());

/* ---------------- E. 改名 / 移入 / 删除 ---------------- */
console.log('\n[E] 改名 / 移入 / 删除');
PX.vault.open({ cat: 'land' });
const card = el('vault-grid').querySelectorAll('.vault-item')[0];
const id = card.getAttribute('data-id');
const nameInput = card.querySelector('.vault-name');
nameInput.value = '改名后的卡';
nameInput.emit('change');
ok('改名生效并持久化',
  PX.vault.get(id).name === '改名后的卡' && JSON.parse(store['px.vault.v1']).items
    .some(x => x.id === id && x.name === '改名后的卡'));

const moveSel = card.querySelector('[data-act="move"]');
moveSel.value = 'hero';
moveSel.emit('change');
ok('移入其他板块', PX.vault.get(id).cat === 'hero', PX.vault.get(id).cat);
ok('移入后视图跳到目标板块', el('vault-tabs').querySelectorAll('.vault-tab.on')[0]
  .getAttribute('data-cat') === 'hero');

const heroCard = el('vault-grid').querySelectorAll('.vault-item')
  .find(c => c.getAttribute('data-id') === id);
heroCard.querySelector('[data-act="del"]').emit('click');
ok('删除生效', PX.vault.get(id) === null && PX.vault.count('hero') === 0);

/* ---------------- F. 选图模式 ---------------- */
console.log('\n[F] 选图模式');
PX.vault.add('data:image/webp;base64,BBBB', { cat: 'weapon', name: '剑', w: 64, h: 64 });
let picked = null;
PX.vault.open({ cat: 'weapon', pick: function (src) { picked = src; } });
ok('选图模式显示提示条', el('vault-pickbar').hidden === false);
ok('选图模式作品卡有「放入」按钮',
  el('vault-grid').querySelectorAll('[data-act="use"]').length > 0);
el('vault-grid').querySelectorAll('.vault-thumb')[0].emit('click');
ok('点作品回传图片并关闭', picked === 'data:image/webp;base64,BBBB' && root.hidden === true,
  String(picked).slice(0, 30));

/* ---------------- G. 卡牌编辑接线 ---------------- */
console.log('\n[G] 卡牌编辑接线');
ok('卡牌编辑暴露 saveToVault', typeof PX.cardStudio.saveToVault === 'function');
ok('顶栏有「存入仓库」按钮',
  (el('cstu-vault').textContent || '').indexOf('存入仓库') >= 0, el('cstu-vault').textContent);

PX.cardStudio.init();
PX.cardStudio.open();
el('toast').textContent = '';
el('cstu-vault').emit('click');
ok('「存入仓库」按钮已接线（无画布时给出提示，不抛错）',
  (el('toast').textContent || '').indexOf('不支持存入仓库') >= 0, el('toast').textContent);
ok('无画布环境安全返回 false', PX.cardStudio.saveToVault() === false);
PX.cardStudio.close();

/* 测试垫片的 canvas 能力不全，无法真正渲染属性面板，
   这里用源码契约确认插画/图标两个槽位都接了仓库取图入口 */
const studioSrc = fs.readFileSync(path.join(ROOT, 'js/ui/card-studio.js'), 'utf8');
ok('插画槽接了仓库取图（pickVault）',
  /pickImage\(function \(src\) \{ a\.src = src;[\s\S]{0,220}?pickVault\(/.test(studioSrc));
ok('图标位接了仓库取图（pickVault）',
  /pickImage\(function \(src\) \{ ic\.src = src;[\s\S]{0,220}?pickVault\(/.test(studioSrc));
ok('仓库取图按钮文案可见', studioSrc.indexOf('从仓库选图') >= 0);

/* ---------------- H. 源码约束 ---------------- */
console.log('\n[H] 源码约束');
const vaultSrc = fs.readFileSync(path.join(ROOT, 'js/ui/vault.js'), 'utf8');
ok('无外链网络请求', !/fetch\s*\(/.test(vaultSrc) && !/XMLHttpRequest/.test(vaultSrc));
ok('不上传图片（只有 localStorage）', vaultSrc.indexOf('localStorage') >= 0 && vaultSrc.indexOf('FormData') < 0);
ok('sw.js 已预缓存 vault.js',
  fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8').indexOf('./js/ui/vault.js') >= 0);

console.log('\n' + (fail ? '✘' : '✔') + ' vault.test.js: ' + pass + ' passed, ' + fail + ' failed');
if (errors.length) { console.log('console.error:\n  ' + errors.join('\n  ')); }
process.exit(fail ? 1 : 0);
