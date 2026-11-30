/* ===========================================================
   test/contract.bitmap.test.js — 图像源契约测试
   针对真实崩溃回归：
   "Failed to execute 'drawImage': The provided value is not of type
    (HTMLCanvasElement or HTMLImageElement or ImageBitmap ...)"

   根因：decode() 返回 { bitmap, width, height, close } 包装对象，
        而 boot.js 把整个包装对象赋给了 item.bitmap。
   教训：此前的测试自己造假 bitmap，绕过了真实 decode 路径，
        所以没能发现。本套件坚持走真实解码链路。
   =========================================================== */
'use strict';

const fs = require('fs');
const vm = require('vm');
const path = require('path');
const { loadHTML } = require('./dom.shim.js');

const ROOT = path.join(__dirname, '..');
const doc = loadHTML(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'));

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✔ ' + name); }
  else { fail++; console.log('  ✘ ' + name + (extra !== undefined ? '  → ' + extra : '')); }
}

const errors = [];
const g = {
  console: { log: () => {}, warn: () => {}, error: (...a) => errors.push(a.join(' ')) },
  performance: { now: () => Number(process.hrtime.bigint() / 1000n) / 1000 },
  setTimeout, clearTimeout,
  Image: function () { this.style = {}; },
  Blob,
  URL: { createObjectURL: () => 'blob:mock', revokeObjectURL() {} },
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

/* ---------------------------------------------------------------
   判定「能不能当 drawImage 的源」：模拟浏览器类型检查
   真实浏览器只接受 ImageBitmap / HTMLCanvasElement / HTMLImageElement
   / HTMLVideoElement / OffscreenCanvas / SVGImageElement / VideoFrame。
   普通对象（含 { bitmap, width } 这种包装体）会被拒绝。
   --------------------------------------------------------------- */
function isDrawableSource(v) {
  if (!v || typeof v !== 'object') return false;
  if (typeof ImageBitmap !== 'undefined' && v instanceof ImageBitmap) return true;
  // 我们的 canvas 垫片：有 getContext 且有宽高
  if (typeof v.getContext === 'function' &&
    typeof v.width === 'number' && typeof v.height === 'number') return true;
  // 真实 HTMLCanvasElement
  if (v.nodeType === 1 && String(v.tagName).toUpperCase() === 'CANVAS') return true;
  // ImageBitmap 哨兵：我们注入的假 bitmap 会带 __isBitmap 标记
  if (v.__isBitmap === true) return true;
  return false;
}

/* ---------------- 1. decode 返回结构 ---------------- */
console.log('\n[1] decode 返回结构契约');

/* 造一个可控的「假 ImageBitmap」：带 drawImage 需要的宽高 */
function makeFakeBitmap(w, h) {
  const bmp = { width: w, height: h, __isBitmap: true, closed: false };
  bmp.close = function () { bmp.closed = true; };
  return bmp;
}

/* 拦截 createImageBitmap，返回可控对象 */
let lastCreatedBitmap = null;
g.createImageBitmap = function (blob) {
  lastCreatedBitmap = makeFakeBitmap(320, 240);
  return Promise.resolve(lastCreatedBitmap);
};
g.Image = function () { this.style = {}; };
g.createImageBitmap = g.createImageBitmap.bind(g);
ctx.createImageBitmap = g.createImageBitmap;

const fakeFile = { name: 'a.png', size: 100, type: 'image/png' };

/* ---------------- 2. 走真实 addFiles 链路 ---------------- */
console.log('\n[2] 走真实 addFiles 链路');
PX.app.addFiles([fakeFile]);

setTimeout(() => {
  const item = PX.Queue.all()[0];

  ok('队列中有 1 项', PX.Queue.count() === 1, PX.Queue.count());
  ok('item 存在', !!item);

  if (item) {
    ok('item.bitmap 是 drawImage 可接受的源', isDrawableSource(item.bitmap),
      '实际类型: ' + (item.bitmap && item.bitmap.constructor
        ? item.bitmap.constructor.name
        : typeof item.bitmap) +
      ' keys=' + (item.bitmap && typeof item.bitmap === 'object'
        ? Object.keys(item.bitmap).join(',') : 'n/a'));

    ok('item.bitmap 不是 {bitmap,...} 包装对象',
      !(item.bitmap && item.bitmap.bitmap !== undefined),
      '发现包装对象嵌套');

    ok('item.bitmap.width 是数字',
      item.bitmap && typeof item.bitmap.width === 'number', item.bitmap && item.bitmap.width);
    ok('item.bitmap.height 是数字',
      item.bitmap && typeof item.bitmap.height === 'number', item.bitmap && item.bitmap.height);

    ok('item.close 被保留（用于内存释放）', typeof item.close === 'function',
      typeof item.close);

    ok('item.srcW/srcH 正确', item.srcW === 320 && item.srcH === 240,
      item.srcW + 'x' + item.srcH);
  }

  /* ---------------- 3. pipeline 能真正跑 ---------------- */
  console.log('\n[3] pipeline 使用真实 bitmap');
  if (item && item.bitmap) {
    /* 让垫片 canvas 的 drawImage 做类型检查，模拟浏览器行为 */
    let drawErr = null;
    try {
      const params = Object.assign({}, PX.params.DEFAULTS, {
        width: 16, paletteMode: 'preset', paletteName: 'bw1', dither: 'none'
      });
      const grid = PX.pipeline.run(item, params, false);
      ok('pipeline.run 不抛错', !!grid && grid.width === 16, grid && grid.width);
    } catch (e) {
      drawErr = e;
      ok('pipeline.run 不抛错', false, e.message);
    }

    /* 直接对 bitmap 调 drawImage，验证可作为源 */
    try {
      const cv = doc.createElement('canvas');
      cv.width = 10; cv.height = 10;
      cv.getContext('2d').drawImage(item.bitmap, 0, 0, 10, 10);
      ok('drawImage(bitmap) 可执行', true);
    } catch (e) {
      ok('drawImage(bitmap) 可执行', false, e.message);
    }
  }

  /* ---------------- 4. 内存释放 ---------------- */
  console.log('\n[4] 内存释放');
  if (item) {
    const bmpRef = item.bitmap;
    PX.Queue.remove(item.id);
    ok('移除后 bitmap 被 close', bmpRef && bmpRef.closed === true,
      bmpRef && bmpRef.closed);
    ok('队列已空', PX.Queue.count() === 0, PX.Queue.count());
  }

  /* ---------------- 5. 多张图 ---------------- */
  console.log('\n[5] 多张图批量导入');
  let n = 0;
  ctx.createImageBitmap = g.createImageBitmap = function () {
    n++;
    return Promise.resolve(makeFakeBitmap(100 + n, 80 + n));
  };
  PX.app.addFiles([
    { name: 'b.png', size: 1, type: 'image/png' },
    { name: 'c.png', size: 2, type: 'image/png' },
    { name: 'd.png', size: 3, type: 'image/png' }
  ]);

  setTimeout(() => {
    const all = PX.Queue.all();
    ok('导入 3 张', all.length === 3, all.length);
    let allValid = true;
    all.forEach(it => { if (!isDrawableSource(it.bitmap)) allValid = false; });
    ok('全部 bitmap 都是合法图像源', allValid);
    let sizesOk = true;
    all.forEach(it => {
      if (typeof it.srcW !== 'number' || it.srcW <= 0) sizesOk = false;
    });
    ok('全部 srcW 有效', sizesOk);

    console.log('\n[6] 运行时错误');
    ok('无 console.error', errors.length === 0, errors.slice(0, 2).join(' | '));

    console.log('\n================================');
    console.log('  通过 ' + pass + '  失败 ' + fail);
    console.log('================================');
    process.exit(fail ? 1 : 0);
  }, 300);
}, 300);

process.on('uncaughtException', (e) => {
  console.log('未捕获异常: ' + e.stack);
  process.exit(1);
});
