/* Node 侧逻辑自测：不依赖 DOM 的纯函数模块 */
const fs = require('fs');
const vm = require('vm');
const path = require('path');

global.window = global;
global.performance = global.performance || { now: () => Date.now() };

const ROOT = path.join(__dirname, '..');
const files = [
  'js/util/crc32.js',
  'js/util/color.js',
  'js/util/format.js',
  'data/palettes.js',
  'js/core/adjust.js',
  'js/core/palette.js',
  'js/core/quantize.js',
  'js/core/dither.js',
  'js/core/zip.js',
  'js/core/pipeline.js'
];
for (const f of files) {
  vm.runInThisContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), { filename: f });
}

const PX = global.PX;
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✔ ' + name); }
  else { fail++; console.log('  ✘ ' + name + (extra ? '  → ' + extra : '')); }
}

/* ---------- 1. CRC32 ---------- */
console.log('\n[1] CRC32');
const enc = new TextEncoder();
ok('"123456789" = 0xCBF43926', PX.crc32(enc.encode('123456789')) === 0xCBF43926,
  '0x' + PX.crc32(enc.encode('123456789')).toString(16).toUpperCase());
ok('空串 = 0', PX.crc32(new Uint8Array(0)) === 0);
ok('单字节 "a" = 0xE8B7BE43', PX.crc32(enc.encode('a')) === 0xE8B7BE43,
  '0x' + PX.crc32(enc.encode('a')).toString(16));

/* ---------- 2. color ---------- */
console.log('\n[2] 颜色工具');
const lab = [0, 0, 0];
PX.color.srgbToOklab(255, 255, 255, lab);
ok('白色 OKLab L≈1', Math.abs(lab[0] - 1) < 0.01, lab[0].toFixed(4));
PX.color.srgbToOklab(0, 0, 0, lab);
ok('黑色 OKLab L≈0', Math.abs(lab[0]) < 0.001);
ok('hexToRgb(#ff8000)', JSON.stringify(PX.color.hexToRgb('#ff8000')) === '[255,128,0]');
ok('rgbToHex 往返', PX.color.rgbToHex(255, 128, 0) === '#ff8000');

/* ---------- 3. 调色板 ---------- */
console.log('\n[3] 调色板');
const gb = PX.palette.presetColors('gameboy4', 0);
ok('GameBoy 4 色', gb.length === 4);
ok('裁剪到 2 色', PX.palette.presetColors('gameboy4', 2).length === 2);
const gray = PX.palette.grayColors(5);
ok('灰阶 5 级 首黑尾白', gray.length === 5 && gray[0][0] === 0 && gray[4][0] === 255);

// 造一个双色图，看 median cut 是否提取正确
const W = 32, H = 32;
const data = new Uint8ClampedArray(W * H * 4);
for (let i = 0; i < W * H; i++) {
  const red = (i % 2 === 0);
  data[i * 4] = red ? 220 : 20;
  data[i * 4 + 1] = red ? 30 : 30;
  data[i * 4 + 2] = red ? 30 : 200;
  data[i * 4 + 3] = 255;
}
const pal2 = PX.palette.resolvePalette(data, { paletteMode: 'auto', colors: 2 }, 1);
ok('median cut 提取 2 色', pal2.length === 2, JSON.stringify(pal2));
const near = pal2.some(c => c[0] > 180) && pal2.some(c => c[2] > 150);
ok('提取结果包含红与蓝', near, JSON.stringify(pal2));

/* ---------- 4. 抖动 ---------- */
console.log('\n[4] 抖动');
const pal = PX.palette.presetColors('pico8', 0);
const opts = (o) => Object.assign({
  algorithm: 'none', strength: 0.6, serpentine: true, distance: 'weighted',
  alphaMode: 'binary', alphaThreshold: 128, bgColor: '#ffffff'
}, o);

const src = new Uint8ClampedArray(W * H * 4);
for (let i = 0; i < W * H; i++) {
  const v = Math.floor((i / (W * H)) * 255);
  src[i * 4] = v; src[i * 4 + 1] = 255 - v; src[i * 4 + 2] = v;
  src[i * 4 + 3] = 255;
}

const noDither = PX.dither.run(src, W, H, pal, opts({ algorithm: 'none' }));
const zeroFs = PX.dither.run(src, W, H, pal, opts({ algorithm: 'fs', strength: 0 }));
let same = true;
for (let i = 0; i < src.length; i++) if (noDither.data[i] !== zeroFs.data[i]) { same = false; break; }
ok('强度 0% 与「无抖动」逐像素一致', same);

const fsOut = PX.dither.run(src, W, H, pal, opts({ algorithm: 'fs', strength: 1 }));
let differs = false;
for (let i = 0; i < src.length; i++) if (noDither.data[i] !== fsOut.data[i]) { differs = true; break; }
ok('FS 抖动确实改变了结果', differs);

// 所有输出颜色必须来自调色板
function allFromPalette(out, palette) {
  for (let i = 0; i < out.length; i += 4) {
    if (out[i + 3] === 0) continue;
    let found = false;
    for (const c of palette) if (c[0] === out[i] && c[1] === out[i + 1] && c[2] === out[i + 2]) { found = true; break; }
    if (!found) return false;
  }
  return true;
}
['fs', 'atkinson', 'burkes', 'sierra', 'stucki'].forEach(a => {
  const o = PX.dither.run(src, W, H, pal, opts({ algorithm: a, strength: 0.7 }));
  ok(a + ' 输出全部来自调色板', allFromPalette(o.data, pal));
});
['bayer2', 'bayer4', 'bayer8'].forEach(a => {
  const o = PX.dither.run(src, W, H, pal, opts({ algorithm: a, strength: 0.7 }));
  ok(a + ' 输出全部来自调色板', allFromPalette(o.data, pal));
});

/* 透明：抖动误差不跨透明边界 */
const tsrc = new Uint8ClampedArray(W * H * 4);
for (let i = 0; i < W * H; i++) {
  const x = i % W;
  tsrc[i * 4] = 128; tsrc[i * 4 + 1] = 128; tsrc[i * 4 + 2] = 128;
  tsrc[i * 4 + 3] = x < W / 2 ? 255 : 0;   // 左半不透明
}
const tOut = PX.dither.run(tsrc, W, H, pal, opts({ algorithm: 'fs', strength: 1 }));
let transparentClean = true;
for (let i = 0; i < W * H; i++) {
  const x = i % W;
  if (x >= W / 2 && tOut.data[i * 4 + 3] !== 0) { transparentClean = false; break; }
}
ok('右半透明区保持完全透明', transparentClean);

/* 二值模式：输出 alpha 只有 0/255 */
const binOut = PX.dither.run(tsrc, W, H, pal, opts({ algorithm: 'none', alphaMode: 'binary', alphaThreshold: 128 }));
let binaryAlpha = true;
for (let i = 0; i < W * H; i++) {
  const a = binOut.data[i * 4 + 3];
  if (a !== 0 && a !== 255) { binaryAlpha = false; break; }
}
ok('二值模式 alpha 仅 0/255', binaryAlpha);

/* ---------- 5. 色彩调整 ---------- */
console.log('\n[5] 色彩调整');
const idData = new Uint8ClampedArray([10, 200, 30, 255, 0, 0, 0, 0]);
PX.applyAdjust(idData, { brightness: 0, contrast: 0, saturation: 100, hue: 0, gamma: 1, invert: false });
ok('恒等参数不改变像素', idData[0] === 10 && idData[1] === 200 && idData[2] === 30);

const invData = new Uint8ClampedArray([10, 200, 30, 255]);
PX.applyAdjust(invData, { brightness: 0, contrast: 0, saturation: 100, hue: 0, gamma: 1, invert: true });
ok('反相正确', invData[0] === 245 && invData[1] === 55 && invData[2] === 225,
  [invData[0], invData[1], invData[2]].join(','));

const grayData = new Uint8ClampedArray([255, 0, 0, 255]);
PX.applyAdjust(grayData, { brightness: 0, contrast: 0, saturation: 0, hue: 0, gamma: 1, invert: false });
ok('饱和度为 0 → 变灰 (b≈g≈r)', Math.abs(grayData[0] - grayData[1]) <= 1 && Math.abs(grayData[1] - grayData[2]) <= 1,
  [grayData[0], grayData[1], grayData[2]].join(','));

/* ---------- 6. ZIP ---------- */
console.log('\n[6] ZIP');
const payload1 = enc.encode('hello pixelizer');
const payload2 = enc.encode('中文内容测试 ✓');
const blob = PX.zip.build([
  { name: 'a.txt', data: payload1 },
  { name: '像素图_测试.png', data: payload2 }
], () => {});
// Node 的 Blob 支持 arrayBuffer
blob.arrayBuffer().then(async (ab) => {
  const buf = Buffer.from(ab);
  fs.writeFileSync(path.join(__dirname, 'out.zip'), buf);
  ok('ZIP 含 EOCD 签名', buf.includes(Buffer.from([0x50, 0x4b, 0x05, 0x06])));
  ok('ZIP 含 2 个中央目录项', countSig(buf, [0x50, 0x4b, 0x01, 0x02]) === 2,
    String(countSig(buf, [0x50, 0x4b, 0x01, 0x02])));
  ok('ZIP 含 2 个本地头', countSig(buf, [0x50, 0x4b, 0x03, 0x04]) === 2);
  // UTF-8 flag
  const flag = buf.readUInt16LE(6);
  ok('UTF-8 标志位 0x0800 已设置', (flag & 0x0800) !== 0, '0x' + flag.toString(16));

  /* ---------- 7. 文件名与去重 ---------- */
  console.log('\n[7] 文件名');
  ok('清洗非法字符', PX.fmt.safeName('a<b>c:d?.png') === 'a_b_c_d_', PX.fmt.safeName('a<b>c:d?.png'));
  ok('保留名加下划线', PX.fmt.safeName('CON.png') === '_CON', PX.fmt.safeName('CON.png'));
  const used = {};
  const n1 = PX.fmt.uniqueName('x.png', used);
  const n2 = PX.fmt.uniqueName('x.png', used);
  const n3 = PX.fmt.uniqueName('x.png', used);
  ok('重名自动加序号', n1 === 'x.png' && n2 === 'x-2.png' && n3 === 'x-3.png', [n1, n2, n3].join(' | '));

  /* ---------- 8. 模板 ---------- */
  console.log('\n[8] 文件名模板');
  const nm = PX.exporterBuild ? null : null;
  ok('formatBytes', PX.fmt.formatBytes(2048) === '2.0 KB', PX.fmt.formatBytes(2048));

  console.log('\n================================');
  console.log(`  通过 ${pass}  失败 ${fail}`);
  console.log('================================');
  process.exit(fail ? 1 : 0);
});

function countSig(buf, bytes) {
  let n = 0;
  outer:
  for (let i = 0; i <= buf.length - bytes.length; i++) {
    for (let j = 0; j < bytes.length; j++) if (buf[i + j] !== bytes[j]) continue outer;
    n++;
  }
  return n;
}
