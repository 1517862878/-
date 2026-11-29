/* ===========================================================
   test/canvas.test.js — 用 Node 侧 Canvas 垫片验证 Canvas 相关算法
   覆盖：resample 精确面积平均（alpha 感知）、最近邻放大、
         网格线、导出尺寸上限、管线端到端
   =========================================================== */
const fs = require('fs');
const vm = require('vm');
const path = require('path');

/* ---------------- 极简 Canvas 2D 垫片 ---------------- */
function ImageDataShim(w, h, data) {
  this.width = w;
  this.height = h;
  this.data = data || new Uint8ClampedArray(w * h * 4);
}

function Ctx2D(canvas) {
  this.canvas = canvas;
  this.imageSmoothingEnabled = true;
  this.imageSmoothingQuality = 'low';
  this.fillStyle = '#000';
  this.strokeStyle = '#000';
  this.lineWidth = 1;
  this.globalAlpha = 1;
}
Ctx2D.prototype.createImageData = function (w, h) {
  return new ImageDataShim(w, h);
};
Ctx2D.prototype.getImageData = function (x, y, w, h) {
  const out = new ImageDataShim(w, h);
  const src = this.canvas._buf;
  const sw = this.canvas.width;
  for (let row = 0; row < h; row++) {
    for (let col = 0; col < w; col++) {
      const sx = x + col, sy = y + row;
      const si = (sy * sw + sx) * 4;
      const di = (row * w + col) * 4;
      out.data[di] = src[si];
      out.data[di + 1] = src[si + 1];
      out.data[di + 2] = src[si + 2];
      out.data[di + 3] = src[si + 3];
    }
  }
  return out;
};
Ctx2D.prototype.putImageData = function (img, dx, dy) {
  dx = dx | 0; dy = dy | 0;
  const sw = this.canvas.width, sh = this.canvas.height;
  const buf = this.canvas._buf;
  for (let row = 0; row < img.height; row++) {
    for (let col = 0; col < img.width; col++) {
      const px = dx + col, py = dy + row;
      if (px < 0 || py < 0 || px >= sw || py >= sh) continue;
      const si = (row * img.width + col) * 4;
      const di = (py * sw + px) * 4;
      buf[di] = img.data[si];
      buf[di + 1] = img.data[si + 1];
      buf[di + 2] = img.data[si + 2];
      buf[di + 3] = img.data[si + 3];
    }
  }
};
/* drawImage：支持 3 参（整图）与 9 参；用双线性（模拟浏览器 high 质量） */
Ctx2D.prototype.drawImage = function (src, a, b, c, d, e, f, g, h) {
  const srcW = src.width, srcH = src.height;
  const srcBuf = src._buf || (src.data ? src.data : null);
  if (!srcBuf) return;
  let sx = 0, sy = 0, sw = srcW, sh = srcH, dx = 0, dy = 0, dw = srcW, dh = srcH;
  if (arguments.length === 9) { sx = a; sy = b; sw = c; sh = d; dx = e; dy = f; dw = g; dh = h; }
  else if (arguments.length === 5) { dx = a; dy = b; dw = c; dh = d; }
  else { dx = a; dy = b; }

  const dst = this.canvas._buf, dstW = this.canvas.width;
  const smooth = this.imageSmoothingEnabled !== false;

  for (let y = 0; y < dh; y++) {
    const py = Math.round(dy + y);
    if (py < 0 || py >= this.canvas.height) continue;
    for (let x = 0; x < dw; x++) {
      const px = Math.round(dx + x);
      if (px < 0 || px >= dstW) continue;

      let r, gg, bb, aa;
      if (!smooth) {
        const ssx = Math.min(srcW - 1, Math.floor(sx + (x + 0.5) * sw / dw));
        const ssy = Math.min(srcH - 1, Math.floor(sy + (y + 0.5) * sh / dh));
        const si = (ssy * srcW + ssx) * 4;
        r = srcBuf[si]; gg = srcBuf[si + 1]; bb = srcBuf[si + 2]; aa = srcBuf[si + 3];
      } else {
        // 双线性（预乘 alpha，避免透明处发黑）
        const fx = sx + (x + 0.5) * sw / dw - 0.5;
        const fy = sy + (y + 0.5) * sh / dh - 0.5;
        const x0 = Math.max(0, Math.min(srcW - 1, Math.floor(fx)));
        const y0 = Math.max(0, Math.min(srcH - 1, Math.floor(fy)));
        const x1 = Math.min(srcW - 1, x0 + 1);
        const y1 = Math.min(srcH - 1, y0 + 1);
        const tx = Math.max(0, Math.min(1, fx - x0));
        const ty = Math.max(0, Math.min(1, fy - y0));
        const p = (xx, yy, k) => srcBuf[(yy * srcW + xx) * 4 + k];
        const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
        const a00 = p(x0, y0, 3) * w00, a10 = p(x1, y0, 3) * w10,
          a01 = p(x0, y1, 3) * w01, a11 = p(x1, y1, 3) * w11;
        aa = a00 + a10 + a01 + a11;
        const acc = k => p(x0, y0, k) * a00 + p(x1, y0, k) * a10 + p(x0, y1, k) * a01 + p(x1, y1, k) * a11;
        if (aa > 0) { r = acc(0) / aa; gg = acc(1) / aa; bb = acc(2) / aa; }
        else { r = gg = bb = 0; }
      }
      const di = (py * dstW + px) * 4;
      dst[di] = r; dst[di + 1] = gg; dst[di + 2] = bb; dst[di + 3] = aa;
    }
  }
};
Ctx2D.prototype.clearRect = function (x, y, w, h) {
  const buf = this.canvas._buf, W = this.canvas.width;
  for (let row = 0; row < h; row++) {
    for (let col = 0; col < w; col++) {
      const px = x + col, py = y + row;
      if (px < 0 || py < 0 || px >= W || py >= this.canvas.height) continue;
      const i = (py * W + px) * 4;
      buf[i] = buf[i + 1] = buf[i + 2] = buf[i + 3] = 0;
    }
  }
};
Ctx2D.prototype.fillRect = function () {};
Ctx2D.prototype.beginPath = function () {};
Ctx2D.prototype.moveTo = function () {};
Ctx2D.prototype.lineTo = function () {};
Ctx2D.prototype.stroke = function () { this._stroked = (this._stroked || 0) + 1; };
Ctx2D.prototype.arc = function () {};
Ctx2D.prototype.fill = function () {};

function CanvasShim(w, h) {
  this.width = w || 0;
  this.height = h || 0;
  this._buf = new Uint8ClampedArray(Math.max(1, w * h * 4));
  this._ctx = null;
}
Object.defineProperty(CanvasShim.prototype, 'width', {
  get() { return this._w; },
  set(v) {
    this._w = v | 0;
    if (this._h !== undefined) this._buf = new Uint8ClampedArray(Math.max(1, this._w * this._h * 4));
  }
});
Object.defineProperty(CanvasShim.prototype, 'height', {
  get() { return this._h; },
  set(v) {
    this._h = v | 0;
    if (this._w !== undefined) this._buf = new Uint8ClampedArray(Math.max(1, this._w * this._h * 4));
  }
});
CanvasShim.prototype.getContext = function () {
  if (!this._ctx) this._ctx = new Ctx2D(this);
  return this._ctx;
};
CanvasShim.prototype.toBlob = function (cb) {
  // 产生一个假的 PNG blob（足够验证调用链）
  cb(new Blob([new Uint8Array(64)], { type: 'image/png' }));
};
CanvasShim.prototype.toDataURL = function () { return 'data:image/png;base64,AAAA'; };

/* ---------------- 全局环境 ---------------- */
global.window = global;
global.performance = { now: () => Number(process.hrtime.bigint() / 1000n) / 1000 };
global.document = {
  createElement(tag) {
    if (tag === 'canvas') return new CanvasShim();
    return { style: {}, appendChild() {}, addEventListener() {} };
  },
  createElementNS(ns, tag) { return this.createElement(tag); },
  body: { appendChild() {}, removeChild() {} }
};
global.Image = function () {};
global.createImageBitmap = null;

const ROOT = path.join(__dirname, '..');
[
  'js/util/crc32.js', 'js/util/color.js', 'js/util/format.js', 'js/util/debounce.js',
  'data/palettes.js',
  'js/io/decode.js',
  'js/core/resample.js', 'js/core/adjust.js', 'js/core/palette.js',
  'js/core/quantize.js', 'js/core/dither.js', 'js/core/pipeline.js',
  'js/core/upscale.js', 'js/core/exporter.js', 'js/core/zip.js',
  'js/queue/queue.js'
].forEach(f => vm.runInThisContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), { filename: f }));

const PX = global.PX;
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✔ ' + name); }
  else { fail++; console.log('  ✘ ' + name + (extra !== undefined ? '  → ' + extra : '')); }
}

/* 构造一张源图 */
function makeSource(w, h, fn) {
  const c = new CanvasShim(w, h);
  const data = c._buf;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = fn(x, y, w, h);
      const i = (y * w + x) * 4;
      data[i] = p[0]; data[i + 1] = p[1]; data[i + 2] = p[2]; data[i + 3] = p[3];
    }
  }
  return c;
}

/* ---------- 1. 精确面积平均：纯色保持 ---------- */
console.log('\n[1] resample 面积平均');
const solid = makeSource(400, 300, () => [200, 100, 50, 255]);
const r1 = PX.resample(solid, 40, 30, 'area');
ok('尺寸正确 40x30', r1.width === 40 && r1.height === 30);
let solidOk = true;
for (let i = 0; i < r1.data.length; i += 4) {
  if (Math.abs(r1.data[i] - 200) > 2 || Math.abs(r1.data[i + 1] - 100) > 2 ||
    Math.abs(r1.data[i + 2] - 50) > 2 || r1.data[i + 3] !== 255) { solidOk = false; break; }
}
ok('纯色图缩小时颜色完全保持', solidOk,
  `[${r1.data[0]},${r1.data[1]},${r1.data[2]},${r1.data[3]}]`);

/* ---------- 2. 透明区保持透明 ---------- */
const half = makeSource(200, 200, (x) => x < 100 ? [255, 0, 0, 255] : [0, 0, 0, 0]);
const r2 = PX.resample(half, 20, 20, 'area');
let leftRed = true, rightClear = true;
for (let y = 0; y < 20; y++) {
  for (let x = 0; x < 10; x++) {
    const i = (y * 20 + x) * 4;
    if (r2.data[i + 3] !== 255 || r2.data[i] < 250) leftRed = false;
  }
  for (let x = 10; x < 20; x++) {
    const i = (y * 20 + x) * 4;
    if (r2.data[i + 3] !== 0) rightClear = false;
  }
}
ok('左半红色不透明', leftRed);
ok('右半完全透明', rightClear);

/* ---------- 3. 半透明边缘不产生黑边（核心回归） ---------- */
// 模拟抗锯齿边缘：左侧红色不透明 → 中间半透明 → 右侧全透明
const aa = makeSource(100, 100, (x) => {
  if (x < 48) return [255, 0, 0, 255];
  if (x < 52) return [255, 0, 0, 128];  // 半透明边缘
  return [0, 0, 0, 0];
});
const r3 = PX.resample(aa, 10, 10, 'area');
// 找到 alpha 介于 0..255 之间的过渡列，检查其 RGB 是否仍是纯红（不是暗红/黑）
let noDarkFringe = true, worstLum = 999, partialCols = 0;
for (let y = 0; y < 10; y++) {
  for (let x = 0; x < 10; x++) {
    const i = (y * 10 + x) * 4;
    const a = r3.data[i + 3];
    if (a > 0 && a < 255) {
      partialCols++;
      const lum = r3.data[i] * 0.3 + r3.data[i + 1] * 0.6 + r3.data[i + 2] * 0.1;
      if (lum < worstLum) worstLum = lum;
      if (r3.data[i + 1] > 6 || r3.data[i + 2] > 6) noDarkFringe = false;
    }
  }
}
ok('存在半透明过渡像素', partialCols > 0, partialCols);
ok('半透明过渡像素保持纯红（无黑边）', noDarkFringe && worstLum > 60,
  'worstLum=' + (worstLum === 999 ? 'n/a' : worstLum.toFixed(1)));

/* 对照：如果直接对未预乘 RGB 求平均（错误做法），会出现暗色 */
function naiveAverage(src, sw, sh, dw, dh) {
  const out = new Uint8ClampedArray(dw * dh * 4);
  const kx = sw / dw, ky = sh / dh;
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let yy = Math.floor(y * ky); yy < Math.floor((y + 1) * ky); yy++) {
        for (let xx = Math.floor(x * kx); xx < Math.floor((x + 1) * kx); xx++) {
          const i = (yy * sw + xx) * 4;
          r += src[i]; g += src[i + 1]; b += src[i + 2]; a += src[i + 3]; n++;
        }
      }
      const o = (y * dw + x) * 4;
      if (n) { out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = a / n; }
    }
  }
  return out;
}
const naive = naiveAverage(aa._buf, 100, 100, 10, 10);
let naiveDark = 0;
for (let i = 0; i < naive.length; i += 4) {
  if (naive[i + 3] > 0 && naive[i + 3] < 255) {
    const lum = naive[i] * 0.3 + naive[i + 1] * 0.6 + naive[i + 2] * 0.1;
    if (lum < 60) naiveDark++;
  }
}
ok('对照组（朴素平均）确实会产生暗像素，证明本实现修复有效', naiveDark > 0,
  naiveDark + ' 个暗像素');

/* ---------- 4. 减半/双线性模式 ---------- */
const grad = makeSource(400, 400, (x, y) => [x * 255 / 399, y * 255 / 399, 128, 255]);
['area', 'halve', 'bilinear'].forEach(mode => {
  const r = PX.resample(grad, 20, 20, mode);
  ok('取样核 ' + mode + ' 尺寸正确', r.width === 20 && r.height === 20);
  // 左上接近黑，右下接近 (255,255,128)
  const tl = r.data[0], cy = r.data[(19 * 20 + 19) * 4 + 1];
  ok('取样核 ' + mode + ' 方向正确（左上暗、右下亮）', tl < 40 && cy > 210,
    'tl=' + tl + ' br=' + cy);
});

/* ---------- 5. 最近邻放大 ---------- */
console.log('\n[5] 最近邻放大');
const grid = {
  width: 4, height: 4,
  data: new Uint8ClampedArray(4 * 4 * 4)
};
for (let i = 0; i < 16; i++) {
  grid.data[i * 4] = i * 16;
  grid.data[i * 4 + 1] = 255 - i * 16;
  grid.data[i * 4 + 2] = 128;
  grid.data[i * 4 + 3] = 255;
}
const up = PX.upscale(grid, 5, {});
ok('4x4 * 5 = 20x20', up.width === 20 && up.height === 20, up.width + 'x' + up.height);

const uctx = up.canvas.getContext('2d');
const uid = uctx.getImageData(0, 0, 20, 20);
let blockUniform = true;
for (let by = 0; by < 4 && blockUniform; by++) {
  for (let bx = 0; bx < 4 && blockUniform; bx++) {
    const gi = (by * 4 + bx) * 4;
    const ref = [grid.data[gi], grid.data[gi + 1], grid.data[gi + 2]];
    for (let dy = 0; dy < 5 && blockUniform; dy++) {
      for (let dx = 0; dx < 5 && blockUniform; dx++) {
        const oi = (((by * 5 + dy) * 20) + (bx * 5 + dx)) * 4;
        if (uid.data[oi] !== ref[0] || uid.data[oi + 1] !== ref[1] || uid.data[oi + 2] !== ref[2]) {
          blockUniform = false;
        }
      }
    }
  }
}
ok('放大后每个 5x5 块颜色完全一致（最近邻）', blockUniform);

/* ---------- 6. 画布上限收敛 ---------- */
console.log('\n[6] 画布上限');
const c1 = PX.clampScale(1024, 1024, 32);
ok('1024*32 超限被收敛', c1.clamped && 1024 * c1.scale <= 16384, 'scale=' + c1.scale);
const c2 = PX.clampScale(64, 64, 8);
ok('64*8 不触发限制', !c2.clamped && c2.scale === 8);
const c3 = PX.clampScale(1000, 1000, 20);
ok('1000*20 被限制到 <=16', c3.scale <= 16 && 1000 * c3.scale <= 16384, c3.scale);
ok('总像素不超过 2^28', (function () {
  for (let n = 1; n <= 32; n++) {
    const r = PX.clampScale(512, 512, n);
    if (512 * r.scale * 512 * r.scale > 268435456) return false;
  }
  return true;
})());

/* ---------- 7. 网格线绘制 ---------- */
const upG = PX.upscale(grid, 10, { gridLines: true, gridColor: '#ff0000', gridAlpha: 1 });
ok('网格线模式执行 stroke', upG.canvas.getContext('2d')._stroked > 0);
const upNoG = PX.upscale(grid, 2, { gridLines: true });
ok('放大倍数 <3 时不画网格线', !upNoG.canvas.getContext('2d')._stroked);

/* ---------- 8. 端到端：管线 + 导出 ---------- */
console.log('\n[7] 端到端管线');
const src = makeSource(640, 480, (x, y, w, h) => [
  Math.round(255 * x / w), Math.round(255 * y / h), 90, 255
]);
const item = { id: 't1', rev: 1, srcW: 640, srcH: 480, bitmap: src, name: 'test.png' };
const params = {
  sizeMode: 'width', width: 64, height: 64, blockSize: 16, lockRatio: true, sample: 'area',
  brightness: 0, contrast: 0, saturation: 100, hue: 0, gamma: 1, invert: false,
  paletteMode: 'auto', colors: 8, paletteName: 'pico8', presetLimit: 0, distance: 'weighted',
  dither: 'fs', ditherAmount: 60, serpentine: true,
  alphaMode: 'binary', alphaThreshold: 128, bgColor: '#ffffff',
  scale: 4, format: 'png', jpegQuality: 90, nameTpl: '{name}_{W}x{H}', concurrency: 2
};
const res = PX.pipeline.run(item, params, false);
ok('端到端网格 64x48', res.width === 64 && res.height === 48, res.width + 'x' + res.height);
ok('端到端输出长度正确', res.data.length === 64 * 48 * 4);
ok('自动调色板 <= 8 色', res.colorCount <= 8, res.colorCount);

return PX.exporter.exportItem(res, params, 'test', 1).then(r => {
  ok('导出文件名正确', r.filename === 'test_64x48.png', r.filename);
  ok('导出尺寸 64*4 x 48*4', r.width === 256 && r.height === 192, r.width + 'x' + r.height);
  ok('导出 scale = 4', r.scale === 4);

  console.log('\n================================');
  console.log('  通过 ' + pass + '  失败 ' + fail);
  console.log('================================');
  process.exit(fail ? 1 : 0);
}).catch(e => {
  console.log('导出异常: ' + e.stack);
  process.exit(1);
});
