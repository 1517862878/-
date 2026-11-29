/* ===========================================================
   test/edge.test.js — 边界与异常场景
   覆盖极端参数、调色板边界、抖动强度、透明极端、ZIP 上限、文件名模板
   =========================================================== */
'use strict';

const fs = require('fs');
const vm = require('vm');
const path = require('path');
const { loadHTML } = require('./dom.shim.js');

const ROOT = path.join(__dirname, '..');
const doc = loadHTML(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'));

const errors = [];
const g = {
  console: {
    log: () => {},
    warn: () => {},
    error: (...a) => errors.push(a.join(' '))
  },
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

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✔ ' + name); }
  else { fail++; console.log('  ✘ ' + name + (extra !== undefined ? '  → ' + extra : '')); }
}

/* ---------------- A. 极端参数 ---------------- */
console.log('\n[A] 极端参数');
const r1 = PX.pipeline.computeGrid(1000, 1000, { sizeMode: 'width', width: 8, lockRatio: true });
ok('最小宽度 8', r1.width === 8, r1.width);

const r2 = PX.pipeline.computeGrid(4000, 3000, { sizeMode: 'width', width: 512, lockRatio: true });
ok('最大宽度 512', r2.width === 512, r2.width);
ok('高度按比例 384', r2.height === 384, r2.height);

const r3 = PX.pipeline.computeGrid(4000, 10, { sizeMode: 'width', width: 64, lockRatio: true });
ok('超宽图高度至少 1', r3.height >= 1, r3.height);

const r4 = PX.pipeline.computeGrid(10, 4000, { sizeMode: 'width', width: 64, lockRatio: true });
ok('超高图被 1024 上限截断', r4.height <= 1024, r4.height);
console.log('       超高图 10x4000 → 64x' + r4.height + '（上限保护）');

/* ---------------- B. 调色板边界 ---------------- */
console.log('\n[B] 调色板边界');
ok('灰阶 2 色最小', PX.palette.grayColors(2).length === 2);
ok('灰阶 64 色最大', PX.palette.grayColors(64).length === 64);
ok('请求 100 色被限制到 64', PX.palette.grayColors(100).length === 64,
  PX.palette.grayColors(100).length);
ok('不存在的调色板回退到 pico8', PX.palette.presetColors('不存在', 0).length === 16,
  PX.palette.presetColors('不存在', 0).length);
ok('预设裁剪到 1 色不崩', PX.palette.presetColors('db32', 1).length >= 1);

/* ---------------- C. 抖动强度边界 ---------------- */
console.log('\n[C] 抖动强度边界');
const W = 16, H = 16;
const src = new Uint8ClampedArray(W * H * 4);
for (let i = 0; i < W * H; i++) {
  src[i * 4] = 128; src[i * 4 + 1] = 128; src[i * 4 + 2] = 128; src[i * 4 + 3] = 255;
}
const pal = PX.palette.presetColors('bw1', 0);
const base = PX.dither.run(src, W, H, pal, { algorithm: 'none', strength: 0, alphaMode: 'keep' });

[0, 25, 50, 75, 100].forEach(s => {
  const r = PX.dither.run(src, W, H, pal, { algorithm: 'fs', strength: s / 100, alphaMode: 'keep' });
  ok('强度 ' + s + '% 正常产出', r.data.length === src.length);
});

const z = PX.dither.run(src, W, H, pal, { algorithm: 'fs', strength: 0, alphaMode: 'keep' });
let same = true;
for (let i = 0; i < src.length; i++) if (z.data[i] !== base.data[i]) { same = false; break; }
ok('强度 0% ≡ 无抖动', same);

/* ---------------- D. 透明极端 ---------------- */
console.log('\n[D] 透明极端');
const clearPx = new Uint8ClampedArray(W * H * 4);
const rc = PX.dither.run(clearPx, W, H, pal,
  { algorithm: 'fs', strength: 0.6, alphaMode: 'binary', alphaThreshold: 128 });
let allClear = true;
for (let i = 3; i < rc.data.length; i += 4) if (rc.data[i] !== 0) { allClear = false; break; }
ok('全透明图输出全透明', allClear);

const solid = new Uint8ClampedArray(W * H * 4);
for (let i = 0; i < W * H; i++) {
  solid[i * 4] = 200; solid[i * 4 + 1] = 100; solid[i * 4 + 2] = 50; solid[i * 4 + 3] = 255;
}
const rs = PX.dither.run(solid, W, H, pal,
  { algorithm: 'fs', strength: 0.6, alphaMode: 'binary', alphaThreshold: 128 });
let allOpaque = true;
for (let i = 3; i < rs.data.length; i += 4) if (rs.data[i] !== 255) { allOpaque = false; break; }
ok('全不透明图输出全不透明', allOpaque);

/* ---------------- E. ZIP 边界 ---------------- */
console.log('\n[E] ZIP 边界');
let threw = false;
try {
  PX.zip.build(Array(65535).fill(0).map((_, i) => ({
    name: 'f' + i + '.txt', data: new Uint8Array(1)
  })));
} catch (e) { threw = true; }
ok('超 65534 项抛错', threw);

const zip1 = PX.zip.build([{ name: '单个.png', data: new Uint8Array([1, 2, 3]) }]);
ok('单文件 ZIP 可构建', zip1.size > 0, zip1.size);

const zipEmpty = PX.zip.build([]);
ok('空 ZIP 可构建（22 字节 EOCD）', zipEmpty.size === 22, zipEmpty.size);

/* ---------------- F. 文件名模板 ---------------- */
console.log('\n[F] 文件名模板变量');
const fn = (tpl, c) => PX.exporter.buildName(tpl, c);

ok('{name} 变量', fn('{name}', { name: '图片A', W: 64, H: 48, n: 4, i: 1 }) === '图片A.png',
  fn('{name}', { name: '图片A', W: 64, H: 48, n: 4, i: 1 }));
ok('{W}x{H} 变量', fn('{name}_{W}x{H}', { name: 'a', W: 64, H: 48, n: 4, i: 1 }) === 'a_64x48.png',
  fn('{name}_{W}x{H}', { name: 'a', W: 64, H: 48, n: 4, i: 1 }));
ok('{n} 放大倍数', fn('{name}_{n}x', { name: 'a', W: 64, H: 48, n: 8, i: 1 }) === 'a_8x.png',
  fn('{name}_{n}x', { name: 'a', W: 64, H: 48, n: 8, i: 1 }));
ok('{i} 序号（ctx.i）', fn('{i}_{name}', { name: 'a', W: 64, H: 48, n: 8, i: 3 }) === '3_a.png',
  fn('{i}_{name}', { name: 'a', W: 64, H: 48, n: 8, i: 3 }));
ok('{i} 序号（ctx.index）', fn('{i}_{name}', { name: 'a', W: 64, H: 48, n: 8, index: 5 }) === '5_a.png',
  fn('{i}_{name}', { name: 'a', W: 64, H: 48, n: 8, index: 5 }));
ok('非法字符被清洗', !/[\\/:*?"<>|]/.test(
  fn('{name}_a:b*c?', { name: 'x', W: 1, H: 1, n: 1, i: 1 })),
  fn('{name}_a:b*c?', { name: 'x', W: 1, H: 1, n: 1, i: 1 }));
ok('模板带 .png 不产生 .png.png',
  fn('{name}.png', { name: 'a', W: 64, H: 48, n: 4, i: 1 }) === 'a.png',
  fn('{name}.png', { name: 'a', W: 64, H: 48, n: 4, i: 1 }));
ok('JPEG 格式强制 .jpg',
  fn('{name}', { name: 'a', W: 1, H: 1, n: 1, i: 1, format: 'jpeg' }) === 'a.jpg',
  fn('{name}', { name: 'a', W: 1, H: 1, n: 1, i: 1, format: 'jpeg' }));
ok('模板只有扩展名时回退到原名',
  fn('.png', { name: '原图', W: 1, H: 1, n: 1, i: 1 }) === '原图.png',
  fn('.png', { name: '原图', W: 1, H: 1, n: 1, i: 1 }));

/* ---------------- G. 运行时错误 ---------------- */
console.log('\n[G] 运行时错误');
ok('无 console.error', errors.length === 0, errors.slice(0, 3).join(' | '));

console.log('\n================================');
console.log('  通过 ' + pass + '  失败 ' + fail);
console.log('================================');
process.exit(fail ? 1 : 0);
