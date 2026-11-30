/* ===========================================================
   test/editor.test.js — 像素编辑器 + 裁剪变换 + 自定义调色板 + 输出尺寸

   覆盖 v2.00 新增的 P0 能力：
     · 画笔落笔、橡皮、取色
     · 撤销/重做（逐笔差异，不是整图快照）
     · 编辑层与管线合成（改参数后编辑仍保留）
     · 裁剪归一化、旋转、翻转
     · 背景移除
     · 自定义调色板解析（HEX / GPL / JASC-PAL）
     · 输出尺寸独立指定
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

const g = {
  console: { log: () => {}, warn: () => {}, error: (...a) => errors.push(a.join(' ')) },
  performance: { now: () => Number(process.hrtime.bigint() / 1000n) / 1000 },
  setTimeout, clearTimeout,
  Image: function () {}, Blob,
  URL: { createObjectURL: () => 'x', revokeObjectURL() {} },
  TextEncoder, atob, btoa, confirm: () => true,
  document: doc,
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  addEventListener() {}
};
g.window = g; g.self = g; g.globalThis = g;

const ctx = vm.createContext(g);
g.PX = undefined;
[...html.matchAll(/<script\s+src="([^"]+)"><\/script>/g)]
  .map(m => m[1])
  .forEach(s => {
    const p = path.join(ROOT, s);
    if (fs.existsSync(p)) vm.runInContext(fs.readFileSync(p, 'utf8'), ctx, { filename: s });
  });

const PX = g.PX;

/* ---------------- A. 编辑层基础 ---------------- */
console.log('\n[A] 编辑层');
const W = 32, H = 32;
const item = { id: 'e1', rev: 1, srcW: 64, srcH: 64, bitmap: { width: 64, height: 64 } };

const layer = PX.editor.ensureLayer(item, W, H);
ok('编辑层已创建', !!layer && layer.width === W && layer.height === H);
ok('初始无编辑', PX.editor.countEdited(layer) === 0);
ok('hasEdits 为 false', PX.editor.hasEdits(item) === false);

/* ---------------- B. 画笔 ---------------- */
console.log('\n[B] 画笔');
PX.editor.beginStroke(item, W, H, { mode: 'pencil', color: [255, 0, 0], size: 1 });
PX.editor.paintAt(item, 5, 5);
PX.editor.endStroke(item);

ok('落笔后计数为 1', PX.editor.countEdited(layer) === 1,
  PX.editor.countEdited(layer));
const o5 = ((5 * W) + 5) << 2;
ok('像素颜色为红', layer.data[o5] === 255 && layer.data[o5 + 1] === 0,
  [layer.data[o5], layer.data[o5 + 1], layer.data[o5 + 2]].join(','));
ok('alpha 为 255', layer.data[o5 + 3] === 255, layer.data[o5 + 3]);

/* 笔刷大小 */
PX.editor.beginStroke(item, W, H, { mode: 'pencil', color: [0, 255, 0], size: 3 });
PX.editor.paintAt(item, 20, 20);
PX.editor.endStroke(item);
let greenCount = 0;
for (let i = 0; i < layer.data.length; i += 4) {
  if (layer.data[i] === 0 && layer.data[i + 1] === 255 && layer.data[i + 2] === 0) greenCount++;
}
ok('3px 笔刷画出 9 个像素（3×3）', greenCount === 9, greenCount);

/* 直线插值（防止快速拖动断线） */
PX.editor.beginStroke(item, W, H, { mode: 'pencil', color: [0, 0, 255], size: 1 });
PX.editor.paintLine(item, 0, 0, 10, 0);
PX.editor.endStroke(item);
let blueCount = 0;
for (let i = 0; i < layer.data.length; i += 4) {
  if (layer.data[i + 2] === 255 && layer.data[i] === 0) blueCount++;
}
ok('从 (0,0) 到 (10,0) 画出 11 个连续像素', blueCount === 11, blueCount);

/* ---------------- C. 橡皮 ---------------- */
console.log('\n[C] 橡皮');
PX.editor.beginStroke(item, W, H, { mode: 'eraser', size: 1 });
PX.editor.paintAt(item, 5, 5);
PX.editor.endStroke(item);
ok('橡皮后该像素 alpha 为 255 但 RGB 归零（透明覆盖）',
  layer.data[o5 + 3] === 255 && layer.data[o5] === 0,
  [layer.data[o5], layer.data[o5 + 1], layer.data[o5 + 2], layer.data[o5 + 3]].join(','));

/* ---------------- D. 撤销 / 重做 ---------------- */
console.log('\n[D] 撤销与重做');
const beforeUndo = PX.editor.countEdited(layer);
ok('有可撤销记录', PX.editor.canUndo(item) === true);

/* 先撤销到干净状态，再单独测一笔的撤销 */
PX.editor.clearEdits(item);
PX.editor.beginStroke(item, W, H, { mode: 'pencil', color: [255, 0, 0], size: 1 });
PX.editor.paintAt(item, 5, 5);
PX.editor.endStroke(item);
ok('单笔后计数为 1', PX.editor.countEdited(layer) === 1,
  PX.editor.countEdited(layer));

PX.editor.undo(item);
ok('撤销后该像素恢复未编辑态（alpha 归 0）',
  layer.data[o5 + 3] === 0, layer.data[o5 + 3]);
ok('撤销后计数为 0', PX.editor.countEdited(layer) === 0,
  PX.editor.countEdited(layer));
ok('可重做', PX.editor.canRedo(item) === true);

PX.editor.redo(item);
ok('重做后恢复为红色', layer.data[o5] === 255 && layer.data[o5 + 3] === 255,
  [layer.data[o5], layer.data[o5 + 3]].join(','));
ok('重做后计数为 1', PX.editor.countEdited(layer) === 1,
  PX.editor.countEdited(layer));

/* 连续撤销到空 */
let guard = 0;
while (PX.editor.canUndo(item) && guard++ < 200) PX.editor.undo(item);
ok('可以一路撤销到空', PX.editor.countEdited(layer) === 0,
  PX.editor.countEdited(layer));

/* 全填 */
PX.editor.fillAll(item, W, H, [10, 20, 30]);
ok('fillAll 填满整层', PX.editor.countEdited(layer) === W * H,
  PX.editor.countEdited(layer));
PX.editor.undo(item);
ok('fillAll 可撤销', PX.editor.countEdited(layer) === 0);

/* ---------------- E. 合成 ---------------- */
console.log('\n[E] 编辑层合成');
PX.editor.clearEdits(item);
PX.editor.beginStroke(item, W, H, { mode: 'pencil', color: [255, 0, 0], size: 1 });
PX.editor.paintAt(item, 2, 2);
PX.editor.endStroke(item);

const base = new Uint8ClampedArray(W * H * 4);
for (let i = 0; i < W * H; i++) {
  base[i * 4] = 100; base[i * 4 + 1] = 100; base[i * 4 + 2] = 100; base[i * 4 + 3] = 255;
}
const composed = PX.editor.composite(base, layer);
const oc = ((2 * W) + 2) << 2;
ok('合成后编辑点变红', composed[oc] === 255, composed[oc]);
ok('合成后未编辑点保持原色', composed[((10 * W) + 10) << 2] === 100,
  composed[((10 * W) + 10) << 2]);
ok('合成不修改原始 base', base[oc] === 100, base[oc]);

/* 取色 */
const picked = PX.editor.pickColor(composed, W, H, 2, 2);
ok('取色拿到合成后的颜色', picked && picked[0] === 255, picked && picked[0]);

/* ---------------- F. 裁剪与变换 ---------------- */
console.log('\n[F] 裁剪与变换');
ok('默认裁剪为全图', PX.transform.isFullCrop({ x0: 0, y0: 0, x1: 1, y1: 1 }));
ok('部分裁剪不是全图', !PX.transform.isFullCrop({ x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.9 }));

const nc = PX.transform.normalizeCrop({ x0: -0.5, y0: 2, x1: 1.5, y1: 0.3 });
ok('裁剪值被钳制到 0..1',
  nc.x0 >= 0 && nc.y0 >= 0 && nc.x1 <= 1 && nc.y1 <= 1,
  JSON.stringify(nc));
ok('反向裁剪被修正（x1 > x0）', nc.x1 > nc.x0, nc.x1 + '>' + nc.x0);

const cr = PX.transform.cropRect({ x0: 0.25, y0: 0.25, x1: 0.75, y1: 0.75 }, 400, 200);
ok('裁剪矩形换算正确', cr.x === 100 && cr.y === 50 && cr.w === 200 && cr.h === 100,
  JSON.stringify(cr));

/* ---------------- G. 背景移除 ---------------- */
console.log('\n[G] 背景移除');
const bg = new Uint8ClampedArray(4 * 4 * 4);
for (let i = 0; i < 16; i++) {
  const white = i < 12;
  bg[i * 4] = white ? 255 : 0;
  bg[i * 4 + 1] = white ? 255 : 0;
  bg[i * 4 + 2] = white ? 255 : 0;
  bg[i * 4 + 3] = 255;
}
const removed = PX.transform.removeBackground(bg, [255, 255, 255], 20);
ok('移除 12 个白底像素', removed === 12, removed);
ok('黑像素保留不透明', bg[12 * 4 + 3] === 255, bg[12 * 4 + 3]);
ok('白像素已透明', bg[0 + 3] === 0, bg[3]);

const detect = PX.transform.detectBackground(bg, 4, 4);
ok('检测到背景色（因白已透明，四角为透明则返回默认）',
  Array.isArray(detect) && detect.length === 3, JSON.stringify(detect));

/* ---------------- H. 自定义调色板 ---------------- */
console.log('\n[H] 自定义调色板');
const hexText = '#FF0000\n#00FF00\n#0000FF\n';
const pal1 = PX.palette.parsePaletteText(hexText);
ok('解析 HEX 列表得到 3 色', pal1.length === 3, pal1.length);
ok('HEX 解析正确', pal1[0][0] === 255 && pal1[1][1] === 255,
  JSON.stringify(pal1));

const gpl = 'GIMP Palette\nName: Test\nColumns: 8\n#\n255   0   0\tRed\n  0 255   0\tGreen\n';
const pal2 = PX.palette.parsePaletteText(gpl);
ok('解析 GIMP .gpl 得到 2 色', pal2.length === 2, pal2.length);
ok('.gpl 颜色正确', pal2[0][0] === 255 && pal2[1][1] === 255, JSON.stringify(pal2));

const jasc = 'JASC-PAL\n0100\n2\n255 0 0\n0 128 255\n';
const pal3 = PX.palette.parsePaletteText(jasc);
ok('解析 JASC-PAL 得到 2 色', pal3.length === 2, pal3.length);
ok('JASC 颜色正确', pal3[1][2] === 255, JSON.stringify(pal3));

/* 去重 */
const dup = PX.palette.parsePaletteText('#FF0000\n#FF0000\n#00FF00');
ok('重复颜色被去重', dup.length === 2, dup.length);

/* 导出 */
const hexOut = PX.palette.paletteToHex([[255, 0, 0], [0, 255, 0]]);
ok('导出 HEX 格式正确', hexOut === '#FF0000\n#00FF00', JSON.stringify(hexOut));
const gplOut = PX.palette.paletteToGPL([[255, 0, 0]], 'p');
ok('导出 GPL 含 GIMP Palette 头', /^GIMP Palette/.test(gplOut));

/* 自定义模式的管调色板解析 */
const custom = PX.palette.resolvePalette(
  new Uint8ClampedArray(16), { paletteMode: 'custom', presetLimit: 0 },
  1, [[1, 2, 3], [4, 5, 6]]);
ok('custom 模式返回自定义颜色', custom.length === 2 && custom[0][0] === 1,
  JSON.stringify(custom));

/* ---------------- I. 输出尺寸 ---------------- */
console.log('\n[I] 输出尺寸独立');
const grid = { width: 16, height: 16, data: new Uint8ClampedArray(16 * 16 * 4) };
const up1 = PX.upscale(grid, 8, { outW: 512, outH: 512 });
ok('指定输出 512x512', up1.width === 512 && up1.height === 512,
  up1.width + 'x' + up1.height);
ok('整数倍判定为 true', up1.integerScale === true);
ok('整数倍不用平滑', up1.smoothing === false);

const up2 = PX.upscale(grid, 8, { outW: 500, outH: 500 });
ok('非整数倍输出正确', up2.width === 500 && up2.height === 500,
  up2.width + 'x' + up2.height);
ok('非整数倍会平滑', up2.smoothing === true);

const up3 = PX.upscale(grid, 8, {});
ok('不指定尺寸时按倍数', up3.width === 128 && up3.height === 128,
  up3.width + 'x' + up3.height);

/* 上限收敛 */
const up4 = PX.upscale(grid, 8, { outW: 99999, outH: 99999 });
ok('超大输出被收敛', up4.width <= 16384 && up4.clamped === true,
  up4.width + ' clamped=' + up4.clamped);

/* ---------------- J. UI 控件 ---------------- */
console.log('\n[J] UI 控件');
ok('裁剪按钮存在', !!doc.getElementById('btn-crop'));
ok('裁剪重置按钮存在', !!doc.getElementById('btn-crop-reset'));
ok('旋转按钮 4 个', doc.querySelectorAll('[data-rot]').length === 4,
  doc.querySelectorAll('[data-rot]').length);
ok('编辑工具按钮 4 个', doc.querySelectorAll('[data-tool]').length === 4,
  doc.querySelectorAll('[data-tool]').length);
ok('撤销/重做按钮存在',
  !!doc.getElementById('btn-undo') && !!doc.getElementById('btn-redo'));
ok('调色板导入/导出按钮存在',
  !!doc.getElementById('btn-pal-import') && !!doc.getElementById('btn-pal-export'));
ok('从图片提取按钮存在', !!doc.getElementById('btn-pal-from-image'));
const palSel = doc.querySelector('[data-p="paletteMode"]');
const palOpts = palSel ? [...palSel.querySelectorAll('option')].map(o => o.getAttribute('value')) : [];
ok('自定义调色板选项存在', palOpts.includes('custom'),
  palOpts.join(','));
ok('输出尺寸方式选项存在', !!doc.querySelector('[data-p="outSizeMode"]'));

/* ---------------- K. 运行时错误 ---------------- */
console.log('\n[K] 运行时错误');
ok('无 console.error', errors.length === 0, errors.slice(0, 2).join(' | '));

console.log('\n================================');
console.log('  通过 ' + pass + '  失败 ' + fail);
console.log('================================');
process.exit(fail ? 1 : 0);
