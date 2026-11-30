/* ===========================================================
   test/resolution.test.js — 可调像素分辨率

   覆盖：
     · computeGrid 三种模式 + 上限收敛（不改变宽高比）
     · 上限 maxGrid 的 512/1024/2048/4096 各档
     · 数字输入框与滑杆双向同步
     · 快速分辨率按钮
     · 超出上限时等比收敛而非压扁
     · 真实管线在 2048 网格下的可用性
   =========================================================== */
'use strict';

const fs = require('fs');
const vm = require('vm');
const path = require('path');
const { loadHTML } = require('./dom.shim.js');

const ROOT = path.join(__dirname, '..');
const doc = loadHTML(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'));

let pass = 0, fail = 0;
const errors = [];
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✔ ' + name); }
  else { fail++; console.log('  ✘ ' + name + (extra !== undefined ? '  → ' + extra : '')); }
}

const g = {
  console: { log: () => {}, warn: () => {}, error: (...a) => errors.push(a.join(' ')) },
  performance: { now: () => Number(process.hrtime.bigint() / 1000n) / 1000 },
  setTimeout, clearTimeout,
  Image: function () {},
  Blob,
  URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} },
  TextEncoder, atob, btoa,
  confirm: () => true,
  document: doc,
  addEventListener() {}
};
g.window = g; g.self = g; g.globalThis = g;

const ctx = vm.createContext(g);
g.PX = undefined;
[...fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')
  .matchAll(/<script\s+src="([^"]+)"><\/script>/g)]
  .map(m => m[1])
  .forEach(s => vm.runInContext(fs.readFileSync(path.join(ROOT, s), 'utf8'), ctx, { filename: s }));

const PX = g.PX;

/* ---------------- A. computeGrid 基础 ---------------- */
console.log('\n[A] computeGrid 三种模式');

const G = (srcW, srcH, o) => PX.pipeline.computeGrid(srcW, srcH,
  Object.assign({ sizeMode: 'width', width: 64, height: 64, lockRatio: true, maxGrid: 1024 }, o));

let r = G(800, 600, { sizeMode: 'width', width: 64 });
ok('width 模式 800x600 → 64x48', r.width === 64 && r.height === 48, r.width + 'x' + r.height);

r = G(800, 600, { sizeMode: 'width', width: 64, lockRatio: false, height: 100 });
ok('width 模式解锁比例 → 64x100', r.width === 64 && r.height === 100, r.width + 'x' + r.height);

r = G(800, 600, { sizeMode: 'fixed', width: 200, height: 150 });
ok('fixed 模式 → 200x150', r.width === 200 && r.height === 150, r.width + 'x' + r.height);

r = G(800, 600, { sizeMode: 'block', blockSize: 8 });
ok('block 模式 800/8=100', r.width === 100 && r.height === 75, r.width + 'x' + r.height);

/* ---------------- B. 上限各档 ---------------- */
console.log('\n[B] 分辨率上限 maxGrid');

[512, 1024, 2048, 4096].forEach(cap => {
  /* 请求宽度始终大于上限，才能真正触发收敛 */
  const g1 = G(4000, 3000, { sizeMode: 'width', width: 5000, maxGrid: cap });
  ok('上限 ' + cap + '：宽度收敛到 ' + cap, g1.width === cap, g1.width);
});

/* 关键：等比收敛，不能被压扁 */
const sq = G(4000, 2000, { sizeMode: 'width', width: 2000, maxGrid: 1024 });
ok('4:2 图收敛到 1024 宽', sq.width === 1024, sq.width);
ok('高度等比 1024*0.5=512', sq.height === 512, sq.height);
ok('收敛后宽高比保持 2:1',
  Math.abs(sq.width / sq.height - 2) < 0.01, sq.width + ':' + sq.height);

/* 竖图：限制的是高度 */
const tall = G(1000, 4000, { sizeMode: 'width', width: 800, maxGrid: 1024 });
ok('竖图高度不超过上限', tall.height <= 1024, tall.height);
ok('竖图宽高比保持 1:4',
  Math.abs(tall.width / tall.height - 0.25) < 0.01, tall.width + ':' + tall.height);

/* 上限之内的请求不应被改动 */
r = G(800, 600, { sizeMode: 'width', width: 300, maxGrid: 1024 });
ok('上限内不干预（300x225）', r.width === 300 && r.height === 225, r.width + 'x' + r.height);

/* ---------------- C. 边界值 ---------------- */
console.log('\n[C] 边界值');
r = G(800, 600, { sizeMode: 'width', width: 4 });
ok('最小宽度 4', r.width === 4, r.width);
r = G(800, 600, { sizeMode: 'width', width: 2048, maxGrid: 2048 });
ok('最大宽度 2048', r.width === 2048, r.width);
r = G(800, 600, { sizeMode: 'width', width: 100, maxGrid: 9999 });
ok('非法上限被限制到 4096 以内', r.width === 100, r.width);
const over = G(8000, 6000, { sizeMode: 'width', width: 9999, maxGrid: 4096 });
ok('超大幅请求收敛到 4096', over.width === 4096, over.width);

/* ---------------- D. UI：数字输入框 ---------------- */
console.log('\n[D] 数字输入框');
const numW = doc.querySelector('[data-pnum="width"]');
const numH = doc.querySelector('[data-pnum="height"]');
const rangeW = doc.querySelector('[data-p="width"]');

ok('宽度数字框存在', !!numW);
ok('高度数字框存在', !!numH);
ok('宽度滑杆存在', !!rangeW);
ok('滑杆上限已提升到 2048', rangeW && rangeW.getAttribute('max') === '2048',
  rangeW && rangeW.getAttribute('max'));
ok('滑杆下限为 4', rangeW && rangeW.getAttribute('min') === '4',
  rangeW && rangeW.getAttribute('min'));

/* 数字框 → 参数 */
if (numW) {
  numW.value = '320';
  numW.emit('change');
  ok('数字框输入 320 生效', PX.params.get().width === 320, PX.params.get().width);
  ok('滑杆同步到 320', rangeW.value == 320, rangeW.value);

  /* 超范围钳制 */
  numW.value = '99999';
  numW.emit('change');
  ok('超上限被钳制到 2048', PX.params.get().width === 2048, PX.params.get().width);

  numW.value = '1';
  numW.emit('change');
  ok('超下限被钳制到 4', PX.params.get().width === 4, PX.params.get().width);

  numW.value = '';
  numW.emit('change');
  ok('空值被还原', PX.params.get().width === 4, PX.params.get().width);
}

/* 滑杆 → 数字框 */
if (rangeW && numW) {
  rangeW.value = '256';
  rangeW.emit('input');
  ok('滑杆改到 256 生效', PX.params.get().width === 256, PX.params.get().width);
  ok('数字框同步到 256', numW.value == 256, numW.value);
}

/* ---------------- E. 快速分辨率按钮 ---------------- */
console.log('\n[E] 快速分辨率按钮');
const chips = doc.querySelectorAll('[data-res]');
ok('快速按钮已渲染（12 个）', chips.length === 12, chips.length);
const labels = chips.map(c => c.getAttribute('data-res'));
ok('包含常用档位 16/64/128/256/512/1024',
  ['16', '64', '128', '256', '512', '1024'].every(x => labels.includes(x)),
  labels.join(','));

/* 点击 512 */
const chip512 = chips.find(c => c.getAttribute('data-res') === '512');
if (chip512) {
  PX.params.set({ sizeMode: 'width', width: 64, maxGrid: 512 });
  chip512.emit('click', { target: chip512 });
  ok('点击 512 后宽度=512', PX.params.get().width === 512, PX.params.get().width);
}

/* 点击超过当前上限的档位应自动提升上限 */
PX.params.set({ width: 64, maxGrid: 512 });
const chip1024 = doc.querySelector('[data-res="1024"]');
ok('存在 1024 按钮', !!chip1024);
if (chip1024) {
  chip1024.emit('click', { target: chip1024 });
  ok('点 1024 时上限自动提升到 1024',
    PX.params.get().width === 1024 && PX.params.get().maxGrid == 1024,
    PX.params.get().width + ' / 上限 ' + PX.params.get().maxGrid);
  /* 实际网格也应达到 1024 */
  const gg = PX.pipeline.computeGrid(2000, 1000, PX.params.get());
  ok('computeGrid 实际输出 1024 宽', gg.width === 1024, gg.width);
}

/* ---------------- F. maxGrid 选择器 ---------------- */
console.log('\n[F] 上限选择器');
const maxSel = doc.querySelector('[data-p="maxGrid"]');
ok('上限选择器存在', !!maxSel);
if (maxSel) {
  const opts = [...maxSel.querySelectorAll('option')].map(o => o.getAttribute('value'));
  ok('选项为 512/1024/2048/4096',
    opts.join(',') === '512,1024,2048,4096', opts.join(','));
  ok('默认值为 1024', PX.params.DEFAULTS.maxGrid === 1024, PX.params.DEFAULTS.maxGrid);
}

/* ---------------- G. 真实管线在 2048 网格 ---------------- */
console.log('\n[G] 真实管线 2048 网格');
const W = 2048, H = 1536;
const src = new Uint8ClampedArray(W * H * 4);
for (let i = 0; i < W * H; i++) {
  src[i * 4] = (i * 7) & 255;
  src[i * 4 + 1] = (i * 13) & 255;
  src[i * 4 + 2] = (i * 29) & 255;
  src[i * 4 + 3] = 255;
}
const pal = PX.palette.presetColors('pico8', 0);
const t0 = performance.now();
const out = PX.dither.run(src, W, H, pal, {
  algorithm: 'fs', strength: 0.6, serpentine: true,
  distance: 'weighted', alphaMode: 'keep', alphaThreshold: 128, bgColor: '#fff'
});
const dt = performance.now() - t0;
ok('2048x1536 抖动可完成', out.data.length === W * H * 4);
ok('2048 网格抖动耗时 < 3000ms', dt < 3000, dt.toFixed(0) + 'ms');
console.log('       （2048x1536 = ' + (W * H / 1e6).toFixed(1) + 'M 像素，' + dt.toFixed(0) + 'ms）');

/* 大网格自动调色板 */
const t1 = performance.now();
const palOut = PX.palette.resolvePalette(src, { paletteMode: 'auto', colors: 16 }, 1);
const dt1 = performance.now() - t1;
ok('大网格自动提取调色板可用', palOut.length > 0 && palOut.length <= 16, palOut.length);
ok('提取耗时 < 3000ms', dt1 < 3000, dt1.toFixed(0) + 'ms');

/* ---------------- H. 运行时错误 ---------------- */
console.log('\n[H] 运行时错误');
ok('无 console.error', errors.length === 0, errors.slice(0, 2).join(' | '));

console.log('\n================================');
console.log('  通过 ' + pass + '  失败 ' + fail);
console.log('================================');
process.exit(fail ? 1 : 0);
