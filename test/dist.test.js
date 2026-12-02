/* ===========================================================
   test/dist.test.js — 校验单文件发行版
   用与 ui.integration 相同的 DOM 垫片，直接加载构建产物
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

/* ---------- 找到构建产物 ---------- */
const distDir = path.join(ROOT, 'dist');
if (!fs.existsSync(distDir)) {
  console.log('  ✘ dist/ 目录不存在，请先运行 python build.py');
  process.exit(1);
}
const files = fs.readdirSync(distDir).filter(f => /^pixelizer-.*\.html$/.test(f));
if (!files.length) {
  console.log('  ✘ dist/ 下没有 pixelizer-*.html');
  process.exit(1);
}
/* 取版本号最大的 */
files.sort((a, b) => {
  const va = parseFloat(a.replace(/^pixelizer-|\.html$/g, ''));
  const vb = parseFloat(b.replace(/^pixelizer-|\.html$/g, ''));
  return vb - va;
});
const distName = files[0];
const distPath = path.join(distDir, distName);
const htmlSrc = fs.readFileSync(distPath, 'utf8');

console.log('\n[1] 单文件完整性: ' + distName);
ok('文件大小 > 80KB', htmlSrc.length > 80 * 1024, (htmlSrc.length / 1024).toFixed(1) + ' KB');
ok('含版本号注释', /像素工坊 Pixelizer v[\d.]+/.test(htmlSrc));
ok('标题含版本', /<title>[^<]*v[\d.]+/.test(htmlSrc));

const scripts = [...htmlSrc.matchAll(/<script\b[^>]*>/g)];
const external = [...htmlSrc.matchAll(/<script\s+src=/g)];
const links = [...htmlSrc.matchAll(/<link\s+rel="stylesheet"/g)];
console.log('       <script> 标签 ' + scripts.length + ' 个，外部引用 ' + external.length +
  ' 个，外部 CSS ' + links.length + ' 个');
ok('没有外部脚本引用', external.length === 0, external.length);
ok('没有外部 CSS 引用', links.length === 0, links.length);
/* 内联段数应与源码的 <script src> 数量一致（新增脚本时不用改测试） */
const srcScriptCount = (fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')
  .match(/<script\s+src="/g) || []).length;
ok('内联脚本段数与源码一致（' + srcScriptCount + ' 段）',
  (htmlSrc.match(/===== (js|data)\//g) || []).length === srcScriptCount,
  (htmlSrc.match(/===== (js|data)\//g) || []).length);
ok('没有 src="js/" 残留', !/src="js\//.test(htmlSrc));
ok('没有 href="css/" 残留', !/href="css\//.test(htmlSrc));
ok('没有 type="module"', !/type="module"/.test(htmlSrc));
ok('没有 fetch(', !/\bfetch\s*\(/.test(htmlSrc));

/* ---------- 真实执行 ---------- */
console.log('\n[2] 在 DOM 垫片中真实执行');
const doc = loadHTML(htmlSrc);
const downloads = [];

const win = {
  document: doc,
  console: {
    log: () => {},
    warn: (...a) => console.warn(...a),
    error: (...a) => { errors.push(a.join(' ')); }
  },
  performance: { now: () => Number(process.hrtime.bigint() / 1000n) / 1000 },
  setTimeout, clearTimeout, setInterval, clearInterval,
  Image: function () { this.style = {}; },
  Blob,
  URL: {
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

doc.createElement = (function (orig) {
  return function (tag) {
    const el = orig.call(doc, tag);
    if (tag.toLowerCase() === 'a') {
      Object.defineProperty(el, 'download', {
        get() { return this._dl || ''; },
        set(v) { this._dl = v; downloads.push({ name: v }); }
      });
      el.click = function () {};
    }
    return el;
  };
})(doc.createElement);

const ctx = vm.createContext(win);
win.PX = undefined;

/* 单文件里 <script> 不带 src —— 提取所有内联脚本依次执行 */
const inlineScripts = [...htmlSrc.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
console.log('       提取内联脚本 ' + inlineScripts.length + ' 段');

let loadError = null;
for (let i = 0; i < inlineScripts.length; i++) {
  try {
    vm.runInContext(inlineScripts[i], ctx, { filename: 'dist-inline-' + i });
  } catch (e) {
    loadError = e;
    break;
  }
}
ok('所有内联脚本执行无异常', loadError === null, loadError && loadError.message);

const PX = win.PX;
ok('window.PX 建立', !!PX);
ok('PX.app 已启动', !!(PX && PX.app));
ok('PX.pipeline 可用', !!(PX && PX.pipeline));
ok('PX.dither 可用', !!(PX && PX.dither));
ok('PX.zip 可用', !!(PX && PX.zip));

/* ---------- 启动后 DOM ---------- */
console.log('\n[3] 启动后 DOM 状态');
ok('参数控件 50 个', doc.querySelectorAll('[data-p]').length === 50,
  doc.querySelectorAll('[data-p]').length);
ok('预设按钮 6 个', doc.querySelectorAll('[data-preset]').length === 6,
  doc.querySelectorAll('[data-preset]').length);
ok('调色板下拉 13 项',
  (doc.getElementById('sel-palette').innerHTML.match(/<option/g) || []).length === 13);
ok('队列计数 0', doc.getElementById('queue-count').textContent === '0');
ok('空态可见', doc.getElementById('stage-empty').hidden === false);

/* ---------- 功能冒烟 ---------- */
console.log('\n[4] 功能冒烟测试');
ok('调色板 13 套齐全', Object.keys(PX.palettes).length === 13,
  Object.keys(PX.palettes).length);

PX.decode = function (file) {
  const w = file._w, h = file._h;
  return Promise.resolve({
    bitmap: { width: w, height: h },
    width: w, height: h,
    close() {}
  });
};

function fakeFile(name, w, h) {
  return { name, size: w * h, type: 'image/png', _w: w, _h: h };
}

PX.app.addFiles([
  fakeFile('测试A.png', 160, 120),
  fakeFile('测试B.jpg', 200, 200),
  fakeFile('测试C.webp', 90, 160)
]);

setTimeout(() => {
  ok('导入 3 张成功', PX.Queue.count() === 3, PX.Queue.count());
  ok('列表渲染 3 项', doc.querySelectorAll('.img-item').length === 3,
    doc.querySelectorAll('.img-item').length);
  ok('自动选中首项', !!PX.app.currentItem());

  /* 管线：用真实 resample 会调 canvas，垫片返回空 —— 验证不抛错即可 */
  let pipeErr = null;
  try {
    const g = PX.pipeline.run(
      PX.app.currentItem(),
      Object.assign(PX.params.DEFAULTS, { width: 32, paletteMode: 'preset', paletteName: 'gameboy4' }),
      false);
    ok('管线执行不抛错', !!g && g.width > 0, g && g.width);
    ok('输出颜色数 <= 4', g.colorCount <= 4, g.colorCount);
  } catch (e) {
    pipeErr = e;
    ok('管线执行不抛错', false, e.message);
  }

  /* 预设切换 */
  PX.params.applyPreset('line');
  ok('预设切换正常', PX.params.get().paletteMode === 'binary',
    PX.params.get().paletteMode);

  /* 参数 JSON 往返 */
  const json = PX.params.toJSON();
  ok('参数导出有效', (() => { try { JSON.parse(json); return true; } catch (e) { return false; } })());

  /* 导出链路（垫片里 toBlob 是假的，验证不抛错） */
  let exportErr = null;
  try {
    PX.actions.exportCurrent();
  } catch (e) {
    exportErr = e;
  }
  ok('单张导出不抛错', exportErr === null, exportErr && exportErr.message);

  /* ---------- 收尾 ---------- */
  setTimeout(() => {
    console.log('\n[5] 运行时错误检查');
    ok('无 console.error', errors.length === 0, errors.slice(0, 3).join(' | '));

    console.log('\n================================');
    console.log('  通过 ' + pass + '  失败 ' + fail);
    console.log('================================');
    process.exit(fail ? 1 : 0);
  }, 500);
}, 500);

process.on('uncaughtException', (e) => {
  console.log('未捕获异常: ' + e.stack);
  process.exit(1);
});
