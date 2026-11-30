/* ===========================================================
   test/ui.integration.test.js — 用 DOM 垫片真实执行完整启动链路
   加载 index.html → 所有脚本 → boot() → 模拟导入/调参/导出
   =========================================================== */
'use strict';

const fs = require('fs');
const vm = require('vm');
const path = require('path');
const { loadHTML } = require('./dom.shim.js');

const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const errors = [];
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✔ ' + name); }
  else { fail++; console.log('  ✘ ' + name + (extra !== undefined ? '  → ' + extra : '')); }
}

/* ---------- 环境 ---------- */
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const doc = loadHTML(html);

const downloads = [];
const win = {
  document: doc,
  console: {
    log: (...a) => { /* console.log('[log]', ...a); */ },
    warn: (...a) => console.warn(...a),
    error: (...a) => { errors.push(a.join(' ')); console.error('[console.error]', ...a); }
  },
  performance: { now: () => Number(process.hrtime.bigint() / 1000n) / 1000 },
  setTimeout, clearTimeout, setInterval, clearInterval,
  Image: function () { this.style = {}; },
  Blob, URL: {
    _n: 0,
    createObjectURL() { return 'blob:mock-' + (++this._n); },
    revokeObjectURL() {}
  },
  FileReader: function () {},
  TextEncoder, atob, btoa,
  confirm: () => true,
  alert: () => {},
  addEventListener() {},
  removeEventListener() {}
};
win.window = win;
win.self = win;
win.globalThis = win;

/* 阻止真实下载，记录文件 */
doc.createElement = (function (orig) {
  return function (tag) {
    const el = orig.call(doc, tag);
    if (tag.toLowerCase() === 'a') {
      Object.defineProperty(el, 'download', {
        get() { return this._dl || ''; },
        set(v) {
          this._dl = v;
          downloads.push({ name: v, href: this.href });
        }
      });
      el.click = function () { /* 不真的下载 */ };
    }
    return el;
  };
})(doc.createElement);

const ctx = vm.createContext(win);
win.PX = undefined;

/* ---------- 按 index.html 的顺序加载脚本 ---------- */
const scriptSrcs = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
console.log('\n[1] 装载脚本 (' + scriptSrcs.length + ' 个)');
for (const src of scriptSrcs) {
  const code = fs.readFileSync(path.join(ROOT, src), 'utf8');
  try {
    vm.runInContext(code, ctx, { filename: src });
  } catch (e) {
    fail++;
    console.log('  ✘ 加载 ' + src + ' 失败: ' + e.message);
    throw e;
  }
}
const PX = win.PX;
ok('window.PX 命名空间建立', !!PX);
ok('PX.pipeline 可用', typeof PX.pipeline === 'object');
ok('PX.app.boot 已注册并自动执行', typeof PX.app === 'object');
ok('脚本装载无异常', true);

/* ---------- 启动后 DOM 状态 ---------- */
console.log('\n[2] 启动后 DOM 状态');
ok('参数控件已绑定 (data-p)', doc.querySelectorAll('[data-p]').length === 29,
  doc.querySelectorAll('[data-p]').length);
ok('预设按钮已渲染', doc.querySelectorAll('[data-preset]').length === 6,
  doc.querySelectorAll('[data-preset]').length);
ok('调色板下拉已填充', (doc.getElementById('sel-palette').innerHTML.match(/<option/g) || []).length === 13,
  (doc.getElementById('sel-palette').innerHTML.match(/<option/g) || []).length);
ok('队列计数显示 0', doc.getElementById('queue-count').textContent === '0',
  doc.getElementById('queue-count').textContent);
ok('空态提示可见', doc.getElementById('stage-empty').hidden === false);

/* ---------- 模拟导入 ---------- */
console.log('\n[3] 模拟导入图片');
function fakeFile(name, w, h, fill) {
  const canvas = doc.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const data = canvas.getContext('2d').createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const c = fill(i % w, Math.floor(i / w), w, h);
    data.data[i * 4] = c[0]; data.data[i * 4 + 1] = c[1];
    data.data[i * 4 + 2] = c[2]; data.data[i * 4 + 3] = c[3];
  }
  const f = { name, size: w * h, type: 'image/png', _canvas: canvas, _data: data };
  return f;
}

// 用真实的落位算法手工模拟 decode（因为垫片里 decode 会走 Blob）
const fakeDecodeResult = (w, h, data) => ({
  bitmap: { width: w, height: h, _data: data, getContext: () => ({ drawImage() {} }) },
  width: w,
  height: h,
  close() {}
});

const files = [
  fakeFile('风景.png', 200, 150, (x, y, w, h) => [x * 255 / w, y * 255 / h, 120, 255]),
  fakeFile('人物.png', 120, 160, (x, y, w, h) => [200, 80, (x / w) * 255, 255]),
  fakeFile('透明.png', 100, 100, (x, y, w, h) => [255, 200, 50,
    (x > 20 && x < 80 && y > 20 && y < 80) ? 255 : 0])
];

// 直接替换 PX.decode 为同步假实现
const addedItems = [];
PX.decode = function (file) {
  const w = file._canvas.width, h = file._canvas.height;
  const data = file._data.data;
  addedItems.push(file.name);
  return Promise.resolve(fakeDecodeResult(w, h, data));
};

const fakeThumb = 'data:image/png;base64,iVBORw0KGgo=';

// 走真实的 addFiles 入口
PX.app.addFiles(files);

setTimeout(() => {
  console.log('   （已调用 PX.app.addFiles，检查异步结果）');

  ok('队列中有 3 项', PX.Queue.count() === 3, PX.Queue.count());
  ok('decode 被调用 3 次', addedItems.length === 3, addedItems.join(','));

  const items = PX.Queue.all();
  ok('列表已渲染 3 个 li', doc.querySelectorAll('.img-item').length === 3,
    doc.querySelectorAll('.img-item').length);
  ok('第一项自动被选中', PX.app.currentItem() === items[0],
    PX.app.currentItem() ? PX.app.currentItem().name : 'null');
  ok('列表项有 active 类',
    doc.querySelectorAll('.img-item')[0].className.includes('active'),
    doc.querySelectorAll('.img-item')[0].className);
  ok('队列计数更新为 3', doc.getElementById('queue-count').textContent === '3',
    doc.getElementById('queue-count').textContent);

  /* 回归防线：item.bitmap 必须是可直接作为 drawImage 源的图像对象，
     不能是 decode() 返回的 { bitmap, width, height, close } 包装体。
     历史上这里踩过坑，导致 "Failed to execute 'drawImage'" 崩溃。 */
  ok('item.bitmap 不是包装对象（drawImage 契约）',
    items[0].bitmap && items[0].bitmap.bitmap === undefined &&
    typeof items[0].bitmap.width === 'number',
    items[0].bitmap ? Object.keys(items[0].bitmap).join(',') : 'null');

  /* ---------- 调参触发渲染 ---------- */
  console.log('\n[4] 调参触发渲染');
  const p = PX.params.get();
  ok('默认宽度 64', p.width === 64, p.width);
  ok('默认调色板 auto', p.paletteMode === 'auto', p.paletteMode);

  PX.params.set({ width: 32 });
  ok('参数已更新为 32', PX.params.get().width === 32);

  PX.params.set({ paletteMode: 'preset', paletteName: 'gameboy4', dither: 'fs' });
  const grid = PX.pipeline.run(PX.app.currentItem(), PX.params.get(), false);
  ok('用当前参数管线成功', grid.width === 32, grid.width);
  ok('GameBoy 调色板最多 4 色', grid.colorCount === 4, grid.colorCount);

  /* ---------- 尺寸模式联动 ---------- */
  console.log('\n[5] 尺寸模式与联动');
  PX.params.set({ sizeMode: 'block', blockSize: 10 });
  const g2 = PX.pipeline.run(PX.app.currentItem(), PX.params.get(), false);
  ok('block 模式 200/10 = 20', g2.width === 20, g2.width);

  PX.params.set({ sizeMode: 'width', width: 40, lockRatio: true });
  const g3 = PX.pipeline.run(PX.app.currentItem(), PX.params.get(), false);
  ok('width 40 比例 4:3 → 高度 30', g3.width === 40 && g3.height === 30,
    g3.width + 'x' + g3.height);

  /* ---------- 预设应用 ---------- */
  console.log('\n[6] 预设应用');
  PX.params.applyPreset('gb');
  const pg = PX.params.get();
  ok('Game Boy 预设：宽度 160', pg.width === 160, pg.width);
  ok('Game Boy 预设：调色板 gameboy4', pg.paletteName === 'gameboy4', pg.paletteName);
  ok('Game Boy 预设：预设模式', pg.paletteMode === 'preset', pg.paletteMode);
  ok('Game Boy 预设：放大 4x', pg.scale === 4, pg.scale);

  PX.params.applyPreset('line');
  const pl = PX.params.get();
  ok('1-bit 预设：二值调色板', pl.paletteMode === 'binary', pl.paletteMode);
  ok('1-bit 预设：饱和度为 0', pl.saturation === 0, pl.saturation);

  /* ---------- 参数重置 ---------- */
  PX.params.reset();
  ok('重置后宽度回到 64', PX.params.get().width === 64, PX.params.get().width);

  /* ---------- 参数 JSON 往返 ---------- */
  console.log('\n[7] 参数 JSON 往返');
  PX.params.set({ width: 77, paletteName: 'db16', ditherAmount: 33 });
  const json = PX.params.toJSON();
  ok('toJSON 生成有效 JSON', (() => { try { JSON.parse(json); return true; } catch (e) { return false; } })());
  PX.params.reset();
  ok('reset 后宽度 64', PX.params.get().width === 64);
  PX.params.fromJSON(json);
  ok('fromJSON 恢复宽度 77', PX.params.get().width === 77, PX.params.get().width);
  ok('fromJSON 恢复调色板 db16', PX.params.get().paletteName === 'db16', PX.params.get().paletteName);
  ok('fromJSON 恢复抖动强度 33', PX.params.get().ditherAmount === 33, PX.params.get().ditherAmount);

  /* 非法 JSON 应报错 */
  let threw = false;
  try { PX.params.fromJSON('not json'); } catch (e) { threw = true; }
  ok('非法 JSON 抛出错误', threw);

  /* ---------- 选择切换 ---------- */
  console.log('\n[8] 选择切换');
  const items2 = PX.Queue.all();
  PX.app.select(items2[2].id);
  ok('切换到第 3 项', PX.app.currentItem() === items2[2], PX.app.currentItem().name);
  ok('第 3 项有 active', doc.querySelectorAll('.img-item')[2].className.includes('active'));
  ok('第 1 项无 active', !doc.querySelectorAll('.img-item')[0].className.includes('active'));

  /* ---------- 移除 ---------- */
  console.log('\n[9] 移除与清空');
  const beforeCount = PX.Queue.count();
  PX.Queue.remove(items2[1].id);
  PX.listUI.render();
  ok('移除后剩 ' + (beforeCount - 1) + ' 项', PX.Queue.count() === beforeCount - 1, PX.Queue.count());
  ok('列表 DOM 同步', doc.querySelectorAll('.img-item').length === beforeCount - 1);

  /* ---------- 导出 ---------- */
  console.log('\n[10] 导出（单张 + ZIP）');
  PX.params.set({ width: 16, paletteMode: 'preset', paletteName: 'pico8', format: 'png', scale: 2 });

  const dlBefore = downloads.length;
  PX.actions.exportCurrent();

  setTimeout(() => {
    ok('单张导出触发了下载', downloads.length > dlBefore,
      downloads.length + ' vs ' + dlBefore);
    if (downloads.length > dlBefore) {
      ok('导出文件名为 .png', /\.png$/.test(downloads[dlBefore].name), downloads[dlBefore].name);
      console.log('       文件名: ' + downloads[dlBefore].name);
    }

    const dlBefore2 = downloads.length;
    PX.actions.exportAll();

    setTimeout(() => {
      ok('批量导出触发了 ZIP 下载', downloads.length > dlBefore2,
        downloads.length + ' vs ' + dlBefore2);
      if (downloads.length > dlBefore2) {
        const zipName = downloads[dlBefore2].name;
        ok('ZIP 文件名为 .zip', /\.zip$/.test(zipName), zipName);
        console.log('       ZIP 文件名: ' + zipName);
      }
      ok('批量导出后进度条隐藏', doc.getElementById('progress-wrap').hidden === true);

      finish();
    }, 400);
  }, 400);
}, 400);

function finish() {
  console.log('\n[11] 运行时错误检查');
  ok('没有 console.error', errors.length === 0, errors.slice(0, 3).join('\n         '));

  console.log('\n================================');
  console.log('  通过 ' + pass + '  失败 ' + fail);
  console.log('================================');
  process.exit(fail ? 1 : 0);
}

process.on('uncaughtException', (e) => {
  console.log('未捕获异常: ' + e.stack);
  process.exit(1);
});
