/* ===========================================================
   test/editor.test.js — 像素编辑器 v3.00

   覆盖：
     · 多图层：新建/复制/删除/移动/显隐/不透明度
     · 画笔 / 橡皮 / 取色 / 油漆桶
     · 对称绘制（水平/垂直/四向）
     · 撤销重做 + 历史回跳
     · 编辑层与管线合成
     · 裁剪变换、背景移除
     · 自定义调色板解析
     · 输出尺寸独立
     · 风格化滤镜
     · 字符画 / CSV 导出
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
  /* 故意不提供 location / navigator —— 验证 pwa.js 能安全跳过 */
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
const W = 32, H = 32;
const item = { id: 'e1', rev: 1, srcW: 64, srcH: 64, bitmap: { width: 64, height: 64 } };

/* ---------------- A. 初始化与多图层 ---------------- */
console.log('\n[A] 图层');
PX.editor.ensureEdit(item, W, H);
ok('创建编辑环境', !!item.edit);
ok('默认 1 个图层', item.edit.layers.length === 1, item.edit.layers.length);
ok('默认图层无编辑', PX.editor.countEdited(item) === 0);

const l2 = PX.editor.addLayer(item, '描边层');
ok('新建图层', item.edit.layers.length === 2, item.edit.layers.length);
ok('新图层名为描边层', l2.name === '描边层', l2.name);
ok('新建后自动选中', item.edit.active === 1, item.edit.active);

PX.editor.setLayerOpacity(item, 1, 0.5);
ok('设置不透明度', Math.abs(item.edit.layers[1].opacity - 0.5) < 1e-6,
  item.edit.layers[1].opacity);
PX.editor.setLayerVisible(item, 1, false);
ok('隐藏图层', item.edit.layers[1].visible === false);
PX.editor.setLayerVisible(item, 1, true);
PX.editor.setLayerLocked(item, 1, true);
ok('锁定图层', item.edit.layers[1].locked === true);
PX.editor.setLayerLocked(item, 1, false);

const dup = PX.editor.duplicateLayer(item);
ok('复制图层', item.edit.layers.length === 3, item.edit.layers.length);
ok('副本名称带后缀', /副本/.test(dup.name), dup.name);

PX.editor.moveLayer(item, 0, 2);
ok('移动图层成功', item.edit.layers.length === 3);

PX.editor.removeLayer(item);
ok('删除图层', item.edit.layers.length === 2, item.edit.layers.length);

/* 只剩一层时不能再删 */
PX.editor.removeLayer(item);
while (item.edit.layers.length > 1) PX.editor.removeLayer(item);
ok('至少保留一层', item.edit.layers.length === 1, item.edit.layers.length);
PX.editor.removeLayer(item);
ok('最后一层无法删除', item.edit.layers.length === 1, item.edit.layers.length);

/* ---------------- B. 画笔 ---------------- */
console.log('\n[B] 画笔');
item.edit.active = 0;
PX.editor.beginStroke(item, W, H, { mode: 'pencil', color: [255, 0, 0], size: 1 });
PX.editor.paintAt(item, 5, 5);
PX.editor.endStroke(item);

const o5 = ((5 * W) + 5) << 2;
const L0 = item.edit.layers[0];
ok('落笔后计数为 1', PX.editor.countEdited(item) === 1, PX.editor.countEdited(item));
ok('像素为红色', L0.data[o5] === 255 && L0.data[o5 + 1] === 0,
  [L0.data[o5], L0.data[o5 + 1], L0.data[o5 + 2]].join(','));

PX.editor.beginStroke(item, W, H, { mode: 'pencil', color: [0, 255, 0], size: 3 });
PX.editor.paintAt(item, 20, 20);
PX.editor.endStroke(item);
let green = 0;
for (let i = 0; i < L0.data.length; i += 4) {
  if (L0.data[i] === 0 && L0.data[i + 1] === 255 && L0.data[i + 2] === 0) green++;
}
ok('3px 笔刷画出 9 个像素', green === 9, green);

PX.editor.beginStroke(item, W, H, { mode: 'pencil', color: [0, 0, 255], size: 1 });
PX.editor.paintLine(item, 0, 0, 10, 0);
PX.editor.endStroke(item);
let blue = 0;
for (let i = 0; i < L0.data.length; i += 4) {
  if (L0.data[i + 2] === 255 && L0.data[i] === 0 && L0.data[i + 1] === 0) blue++;
}
ok('直线插值画出 11 个连续像素', blue === 11, blue);

/* ---------------- C. 对称绘制 ---------------- */
console.log('\n[C] 对称绘制');
PX.editor.clearEdits(item);
const sym = PX.editor.symmetryPoints(3, 4, W, H, 'h');
ok('水平镜像生成 2 点', sym.length === 2, sym.length);
ok('镜像点为 (W-1-x, y)', sym[1][0] === W - 1 - 3 && sym[1][1] === 4,
  sym[1].join(','));

const symBoth = PX.editor.symmetryPoints(3, 4, W, H, 'both');
ok('四向生成 4 点', symBoth.length === 4, symBoth.length);

/* 中轴上的点不应重复 */
const center = PX.editor.symmetryPoints(0, 0, W, H, 'none');
ok('关闭对称只有 1 点', center.length === 1, center.length);

PX.editor.beginStroke(item, W, H, { mode: 'pencil', color: [255, 255, 0], size: 1, symmetry: 'h' });
PX.editor.paintAt(item, 2, 2);
PX.editor.endStroke(item);
const countSym = PX.editor.countEdited(item);
ok('水平对称一笔画 2 个像素', countSym === 2, countSym);

/* ---------------- D. 橡皮 ---------------- */
console.log('\n[D] 橡皮');
PX.editor.beginStroke(item, W, H, { mode: 'eraser', size: 1 });
PX.editor.paintAt(item, 5, 5);
PX.editor.endStroke(item);
ok('橡皮后 RGB 归零但 alpha 255', L0.data[o5] === 0 && L0.data[o5 + 3] === 255,
  [L0.data[o5], L0.data[o5 + 3]].join(','));

/* ---------------- E. 油漆桶 ---------------- */
console.log('\n[E] 油漆桶');
PX.editor.clearEdits(item);
const base = new Uint8ClampedArray(W * H * 4);
for (let i = 0; i < W * H; i++) {
  base[i * 4] = 200; base[i * 4 + 1] = 200; base[i * 4 + 2] = 200; base[i * 4 + 3] = 255;
}
/* 中间挖一块不同颜色，测试泛洪不会溢出 */
for (let y = 10; y < 14; y++) {
  for (let x = 10; x < 14; x++) {
    const o = ((y * W) + x) * 4;
    base[o] = 0; base[o + 1] = 0; base[o + 2] = 0;
  }
}
const filled = PX.editor.floodFill(item, W, H, 0, 0, [255, 0, 0], 10, base);
ok('泛洪填充了大部分像素', filled > 900, filled);
ok('黑色方块未被填充（颜色不同）', filled === W * H - 16, filled);

const oInside = ((11 * W) + 11) << 2;
ok('黑块内像素仍是未编辑态', L0.data[oInside + 3] === 0, L0.data[oInside + 3]);
const oOutside = ((0 * W) + 0) << 2;
ok('外部像素被填成红色', L0.data[oOutside] === 255, L0.data[oOutside]);

/* 容差 0 时边界更严格 */
PX.editor.clearEdits(item);
const filled2 = PX.editor.floodFill(item, W, H, 0, 0, [0, 255, 0], 0, base);
ok('容差 0 也能正确填充', filled2 === W * H - 16, filled2);

/* ---------------- F. 撤销/重做 ---------------- */
console.log('\n[F] 撤销与重做');
PX.editor.clearEdits(item);
PX.editor.beginStroke(item, W, H, { mode: 'pencil', color: [255, 0, 0], size: 1 });
PX.editor.paintAt(item, 5, 5);
PX.editor.endStroke(item);
ok('单笔后 1 个像素', PX.editor.countEdited(item) === 1);

PX.editor.undo(item);
ok('撤销后 0 个像素', PX.editor.countEdited(item) === 0, PX.editor.countEdited(item));
ok('可重做', PX.editor.canRedo(item) === true);

PX.editor.redo(item);
ok('重做后恢复 1 个像素', PX.editor.countEdited(item) === 1, PX.editor.countEdited(item));

/* ---------------- G. 历史回跳 ---------------- */
console.log('\n[G] 历史回跳');
item.edit = null;
PX.editor.ensureEdit(item, W, H);
for (let i = 0; i < 5; i++) {
  PX.editor.beginStroke(item, W, H, { mode: 'pencil', color: [i * 40, 0, 0], size: 1 });
  PX.editor.paintAt(item, i, 0);
  PX.editor.endStroke(item);
}
const hist = PX.editor.historyList(item);
ok('历史记录 5 条', hist.length === 5, hist.length);
ok('历史项含标签', hist[0].label === '画笔', hist[0].label);

PX.editor.gotoHistory(item, 2);
ok('回跳到第 2 步后剩 2 个像素', PX.editor.countEdited(item) === 2,
  PX.editor.countEdited(item));

PX.editor.gotoHistory(item, 5);
ok('回跳到末步恢复 5 个像素', PX.editor.countEdited(item) === 5,
  PX.editor.countEdited(item));

PX.editor.gotoHistory(item, 0);
ok('回跳到 0 步全部清空', PX.editor.countEdited(item) === 0,
  PX.editor.countEdited(item));;

/* ---------------- H. 合成 ---------------- */
console.log('\n[H] 图层合成');
/* 重置为单图层干净状态，避免前面测试残留影响 */
item.edit = null;
PX.editor.ensureEdit(item, W, H);
PX.editor.beginStroke(item, W, H, { mode: 'pencil', color: [255, 0, 0], size: 1 });
PX.editor.paintAt(item, 2, 2);
PX.editor.endStroke(item);

const bg = new Uint8ClampedArray(W * H * 4);
for (let i = 0; i < W * H; i++) {
  bg[i * 4] = 100; bg[i * 4 + 1] = 100; bg[i * 4 + 2] = 100; bg[i * 4 + 3] = 255;
}
const comp = PX.editor.composite(bg, item);
const oc = ((2 * W) + 2) << 2;
ok('合成后编辑点变红', comp[oc] === 255, comp[oc]);
ok('未编辑点保持原色', comp[((10 * W) + 10) << 2] === 100, comp[((10 * W) + 10) << 2]);
ok('合成不修改原始 base', bg[oc] === 100, bg[oc]);

/* 多图层叠加 */
PX.editor.addLayer(item, '上层');
PX.editor.beginStroke(item, W, H, { mode: 'pencil', color: [0, 255, 0], size: 1 });
PX.editor.paintAt(item, 2, 2);   // 同一点，上层应覆盖
PX.editor.endStroke(item);
const comp2 = PX.editor.composite(bg, item);
ok('上层覆盖下层（变绿）', comp2[oc + 1] === 255 && comp2[oc] === 0,
  [comp2[oc], comp2[oc + 1]].join(','));

/* 隐藏上层后应露出下层 */
PX.editor.setLayerVisible(item, 1, false);
const comp3 = PX.editor.composite(bg, item);
ok('隐藏上层后露出红色', comp3[oc] === 255, comp3[oc]);
PX.editor.setLayerVisible(item, 1, true);

/* ---------------- I. 裁剪与变换 ---------------- */
console.log('\n[I] 裁剪与变换');
ok('默认裁剪为全图', PX.transform.isFullCrop({ x0: 0, y0: 0, x1: 1, y1: 1 }));
ok('部分裁剪不是全图', !PX.transform.isFullCrop({ x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.9 }));

const nc = PX.transform.normalizeCrop({ x0: -0.5, y0: 2, x1: 1.5, y1: 0.3 });
ok('裁剪值钳制到 0..1',
  nc.x0 >= 0 && nc.y0 >= 0 && nc.x1 <= 1 && nc.y1 <= 1, JSON.stringify(nc));
ok('反向裁剪被修正', nc.x1 > nc.x0, nc.x1 + '>' + nc.x0);

const cr = PX.transform.cropRect({ x0: 0.25, y0: 0.25, x1: 0.75, y1: 0.75 }, 400, 200);
ok('裁剪矩形换算正确', cr.x === 100 && cr.y === 50 && cr.w === 200 && cr.h === 100,
  JSON.stringify(cr));

const bgd = new Uint8ClampedArray(4 * 4 * 4);
for (let i = 0; i < 16; i++) {
  const white = i < 12;
  bgd[i * 4] = white ? 255 : 0;
  bgd[i * 4 + 1] = white ? 255 : 0;
  bgd[i * 4 + 2] = white ? 255 : 0;
  bgd[i * 4 + 3] = 255;
}
const removed = PX.transform.removeBackground(bgd, [255, 255, 255], 20);
ok('背景移除 12 个白像素', removed === 12, removed);
ok('黑像素保留不透明', bgd[12 * 4 + 3] === 255, bgd[12 * 4 + 3]);

/* ---------------- J. 自定义调色板 ---------------- */
console.log('\n[J] 调色板');
const pal1 = PX.palette.parsePaletteText('#FF0000\n#00FF00\n#0000FF\n');
ok('HEX 列表解析 3 色', pal1.length === 3, pal1.length);
const pal2 = PX.palette.parsePaletteText(
  'GIMP Palette\nName: T\nColumns: 8\n#\n255   0   0\tR\n  0 255   0\tG\n');
ok('GIMP .gpl 解析 2 色', pal2.length === 2, pal2.length);
const pal3 = PX.palette.parsePaletteText('JASC-PAL\n0100\n2\n255 0 0\n0 128 255\n');
ok('JASC-PAL 解析 2 色', pal3.length === 2, pal3.length);
ok('重复色去重', PX.palette.parsePaletteText('#FF0000\n#FF0000\n#00FF00').length === 2);

const hexOut = PX.palette.paletteToHex([[255, 0, 0], [0, 255, 0]]);
ok('导出 HEX 正确', hexOut === '#FF0000\n#00FF00', JSON.stringify(hexOut));
ok('导出 GPL 含头部', /^GIMP Palette/.test(PX.palette.paletteToGPL([[255, 0, 0]], 'p')));

const custom = PX.palette.resolvePalette(new Uint8ClampedArray(16),
  { paletteMode: 'custom', presetLimit: 0 }, 1, [[1, 2, 3], [4, 5, 6]]);
ok('custom 模式返回自定义色', custom.length === 2 && custom[0][0] === 1,
  JSON.stringify(custom));

/* ---------------- K. 输出尺寸 ---------------- */
console.log('\n[K] 输出尺寸');
const grid = { width: 16, height: 16, data: new Uint8ClampedArray(16 * 16 * 4) };
const up1 = PX.upscale(grid, 8, { outW: 512, outH: 512 });
ok('指定 512x512', up1.width === 512 && up1.height === 512, up1.width + 'x' + up1.height);
ok('整数倍用最近邻', up1.integerScale === true && up1.smoothing === false);

const up2 = PX.upscale(grid, 8, { outW: 500, outH: 500 });
ok('非整数倍会平滑', up2.smoothing === true && up2.width === 500);
const up3 = PX.upscale(grid, 8, {});
ok('不指定按倍数', up3.width === 128, up3.width);
const up4 = PX.upscale(grid, 8, { outW: 99999, outH: 99999 });
ok('超大输出被收敛', up4.clamped === true && up4.width <= 16384, up4.width);

/* ---------------- L. 风格化滤镜 ---------------- */
console.log('\n[L] 风格化滤镜');
const fw = 8, fh = 8;
const fdata = new Uint8ClampedArray(fw * fh * 4);
for (let i = 0; i < fw * fh; i++) {
  fdata[i * 4] = 200; fdata[i * 4 + 1] = 200;
  fdata[i * 4 + 2] = 200; fdata[i * 4 + 3] = 255;
}

/* 色调分离 */
const p1 = new Uint8ClampedArray(fdata);
PX.filters.posterize(p1, fw, fh, 4);
ok('色调分离后颜色值离散化', p1[0] === 255 || p1[0] === 170, p1[0]);

/* 噪点 */
const n1 = new Uint8ClampedArray(fdata);
PX.filters.addNoise(n1, fw, fh, { amount: 0.5, seed: 42 });
let changed = 0;
for (let i = 0; i < fw * fh; i++) if (n1[i * 4] !== 200) changed++;
ok('噪点改变了像素', changed > 40, changed);

/* 噪点可复现 */
const n2 = new Uint8ClampedArray(fdata);
PX.filters.addNoise(n2, fw, fh, { amount: 0.5, seed: 42 });
let same = true;
for (let i = 0; i < n1.length; i++) if (n1[i] !== n2[i]) { same = false; break; }
ok('同种子噪点结果可复现', same);

/* CRT 扫描线 */
const c1 = new Uint8ClampedArray(fdata);
PX.filters.crtScanlines(c1, fw, fh, { spacing: 2, strength: 0.5 });
ok('扫描线压暗了某些行', c1[0] < 200, c1[0]);
const row1 = 1 * fw * 4;
ok('未扫描的行保持亮度', c1[row1] === 200, c1[row1]);

/* 卡通描边 */
const ow = 16, oh = 16;
const odata = new Uint8ClampedArray(ow * oh * 4);
for (let y = 0; y < oh; y++) {
  for (let x = 0; x < ow; x++) {
    const o = ((y * ow) + x) * 4;
    const v = x < 8 ? 0 : 255;
    odata[o] = v; odata[o + 1] = v; odata[o + 2] = v; odata[o + 3] = 255;
  }
}
PX.filters.outline(odata, ow, oh, { strength: 0.2, color: [255, 0, 0] });
let redCount = 0;
for (let i = 0; i < ow * oh; i++) {
  if (odata[i * 4] === 255 && odata[i * 4 + 1] === 0) redCount++;
}
ok('描边在明暗交界处生成红边', redCount > 0, redCount);

/* 透明区域不被描边 */
const tdata = new Uint8ClampedArray(ow * oh * 4);
for (let y = 0; y < oh; y++) {
  for (let x = 0; x < ow; x++) {
    const o = ((y * ow) + x) * 4;
    const inside = x >= 4 && x < 12 && y >= 4 && y < 12;
    tdata[o] = 255; tdata[o + 1] = 255; tdata[o + 2] = 255;
    tdata[o + 3] = inside ? 255 : 0;
  }
}
PX.filters.outline(tdata, ow, oh, { strength: 0.1, color: [0, 0, 0] });
let transparentTouched = 0;
for (let i = 0; i < ow * oh; i++) {
  if (tdata[i * 4 + 3] === 0 && tdata[i * 4] === 0) transparentTouched++;
}
ok('透明区域不被描边污染', transparentTouched === 0, transparentTouched);

/* ---------------- M. 字符画与 CSV ---------------- */
console.log('\n[M] 文本导出');
const asciiGrid = {
  width: 4, height: 3,
  data: new Uint8ClampedArray(4 * 3 * 4)
};
for (let i = 0; i < 12; i++) {
  const v = i < 6 ? 0 : 255;
  asciiGrid.data[i * 4] = v;
  asciiGrid.data[i * 4 + 1] = v;
  asciiGrid.data[i * 4 + 2] = v;
  asciiGrid.data[i * 4 + 3] = 255;
}
const ascii = PX.textout.toAscii(asciiGrid, { chars: '@#. ' });
const lines = ascii.split('\n');
ok('字符画行数 = 图高', lines.length === 3, lines.length);
ok('字符画列数 = 图宽', lines[0].length === 4, lines[0].length);
ok('黑色用字符集首字符', lines[0][0] === '@', lines[0][0]);

/* 透明像素用指定字符 */
const transGrid = {
  width: 2, height: 1,
  data: new Uint8ClampedArray([255, 0, 0, 0, 0, 0, 0, 255])
};
const transAscii = PX.textout.toAscii(transGrid, { chars: '@#. ', transparentChar: '_' });
ok('透明像素用透明字符', transAscii[0] === '_', transAscii[0]);

/* CSV */
const csvGrid = {
  width: 2, height: 2,
  data: new Uint8ClampedArray([
    255, 0, 0, 255,
    0, 255, 0, 0,      // 透明
    0, 0, 255, 255,
    10, 20, 30, 255
  ])
};
const csv = PX.textout.toCSV(csvGrid);
const csvLines = csv.split('\n');
ok('CSV 含表头', csvLines[0] === 'x,y,r,g,b,a,hex', csvLines[0]);
ok('CSV 跳过透明像素', csvLines.length === 4, csvLines.length);
ok('CSV 含十六进制', /#FF0000/.test(csv), csvLines[1]);

/* 颜色统计 */
const stats = PX.textout.colorStats(csvGrid);
ok('颜色统计共 3 色', stats.length === 3, stats.length);
ok('统计按数量排序', stats[0].count >= (stats[1] ? stats[1].count : 0));
const statsCsv = PX.textout.statsCSV(csvGrid);
ok('统计 CSV 含表头', /^hex,r,g,b,count,percent/.test(statsCsv));

/* ---------------- N. UI 控件 ---------------- */
console.log('\n[N] UI 控件');
ok('裁剪按钮', !!doc.getElementById('btn-crop'));
ok('旋转按钮 4 个', doc.querySelectorAll('[data-rot]').length === 4);
ok('编辑工具 5 个（含油漆桶）', doc.querySelectorAll('[data-tool]').length === 5,
  doc.querySelectorAll('[data-tool]').length);
ok('对称按钮 4 个', doc.querySelectorAll('[data-sym]').length === 4,
  doc.querySelectorAll('[data-sym]').length);
ok('图层按钮齐全',
  !!doc.getElementById('btn-layer-add') && !!doc.getElementById('btn-layer-dup') &&
  !!doc.getElementById('btn-layer-del'));
ok('图层列表容器', !!doc.getElementById('layer-list'));
ok('历史列表容器', !!doc.getElementById('history-list'));
ok('洋葱皮开关', !!doc.getElementById('chk-onion'));
ok('洋葱皮画布', !!doc.getElementById('cv-onion'));
ok('字符画导出按钮', !!doc.getElementById('btn-export-ascii'));
ok('CSV 导出按钮', !!doc.getElementById('btn-export-csv'));
ok('字符集输入框', !!doc.getElementById('ascii-chars'));
ok('滤镜控件存在', !!doc.querySelector('[data-p="crtOn"]') &&
  !!doc.querySelector('[data-p="outlineOn"]') &&
  !!doc.querySelector('[data-p="noiseAmount"]'));

/* ---------------- O. 运行时错误 ---------------- */
console.log('\n[O] 运行时错误');
ok('无 console.error', errors.length === 0, errors.slice(0, 2).join(' | '));

console.log('\n================================');
console.log('  通过 ' + pass + '  失败 ' + fail);
console.log('================================');
process.exit(fail ? 1 : 0);
