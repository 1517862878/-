/* ===========================================================
   test/dom.contract.test.js — DOM 契约校验
   静态检查：JS 里引用的每个 id 都存在于 index.html；
   每个 data-p / data-out / data-when 都成对匹配；
   脚本装载顺序满足依赖。
   =========================================================== */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✔ ' + name); }
  else { fail++; console.log('  ✘ ' + name + (extra !== undefined ? '  → ' + extra : '')); }
}

/* ---------- 收集 HTML 中的 id ---------- */
const htmlIds = new Set();
{
  const re = /\bid="([^"]+)"/g;
  let m;
  while ((m = re.exec(html))) htmlIds.add(m[1]);
}

/* ---------- 收集 JS 中 getElementById 引用的 id ---------- */
const jsFiles = [];
function walk(dir) {
  for (const f of fs.readdirSync(dir)  ) {
    const p = path.join(dir, f);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p);
    else if (f.endsWith('.js')) jsFiles.push(p);
  }
}
walk(path.join(ROOT, 'js'));

const referenced = new Map(); // id -> [files]
for (const f of jsFiles) {
  const src = fs.readFileSync(f, 'utf8');
  const re = /getElementById\(\s*['"]([^'"]+)['"]\s*\)/g;
  let m;
  while ((m = re.exec(src))) {
    const id = m[1];
    if (!referenced.has(id)) referenced.set(id, []);
    referenced.get(id).push(path.relative(ROOT, f));
  }
}

console.log('\n[1] getElementById 引用的 id 是否都存在');
const missing = [];
for (const [id, files] of referenced) {
  if (!htmlIds.has(id)) missing.push(id + '  ← ' + files.join(', '));
}
ok(`全部 ${referenced.size} 个引用 id 均存在于 index.html`, missing.length === 0,
  missing.join('\n             '));

/* 例外：动态创建的元素（不存在于 index.html 但确实被内部创建） */
console.log('\n[2] 脚本装载顺序与依赖');
const scriptOrder = [];
{
  const re = /<script\s+src="([^"]+)"/g;
  let m;
  while ((m = re.exec(html))) scriptOrder.push(m[1]);
}
ok('脚本数量 > 20', scriptOrder.length > 20, scriptOrder.length);

// 每个脚本文件都存在
const missingFiles = scriptOrder.filter(p => !fs.existsSync(path.join(ROOT, p)));
ok('所有脚本文件都存在', missingFiles.length === 0, missingFiles.join(', '));

// 关键依赖顺序：crc32 < zip, color < palette/quantize/dither, pipeline < boot
function idx(p) { return scriptOrder.indexOf(p); }
ok('crc32 在 zip 之前', idx('js/util/crc32.js') < idx('js/core/zip.js'));
ok('color 在 palette 之前', idx('js/util/color.js') < idx('js/core/palette.js'));
ok('color 在 quantize 之前', idx('js/util/color.js') < idx('js/core/quantize.js'));
ok('quantize 在 dither 之前', idx('js/core/quantize.js') < idx('js/core/dither.js'));
ok('palettes 在 palette 之前', idx('data/palettes.js') < idx('js/core/palette.js'));
ok('resample 在 pipeline 之前', idx('js/core/resample.js') < idx('js/core/pipeline.js'));
ok('pipeline 在 boot 之前', idx('js/core/pipeline.js') < idx('js/boot.js'));
ok('params 在 boot 之前', idx('js/ui/params.js') < idx('js/boot.js'));
ok('actions 在 boot 之前', idx('js/ui/actions.js') < idx('js/boot.js'));
ok('boot 是最后一个脚本', scriptOrder[scriptOrder.length - 1] === 'js/boot.js',
  scriptOrder[scriptOrder.length - 1]);
ok('没有 type="module"', !/type="module"/.test(html));
ok('没有 fetch( 调用', !/\bfetch\s*\(/.test(
  scriptOrder.map(p => fs.readFileSync(path.join(ROOT, p), 'utf8')).join('\n')));
ok('没有 XMLHttpRequest', !/XMLHttpRequest/.test(
  scriptOrder.map(p => fs.readFileSync(path.join(ROOT, p), 'utf8')).join('\n')));

console.log('\n[3] data-p / data-out 配对');
const paramsSrc = fs.readFileSync(path.join(ROOT, 'js/ui/params.js'), 'utf8');

const dataP = new Set();
{
  const re = /data-p="([^"]+)"/g;
  let m;
  while ((m = re.exec(html))) dataP.add(m[1]);
}
const dataOut = new Set();
{
  const re = /data-out="([^"]+)"/g;
  let m;
  while ((m = re.exec(html))) dataOut.add(m[1]);
}

// DEFAULTS 里声明的键
const defaultsBlock = paramsSrc.match(/var DEFAULTS = \{([\s\S]*?)\n  \};/);
ok('找到 DEFAULTS 定义', !!defaultsBlock);
const defaultKeys = new Set();
if (defaultsBlock) {
  const re = /^\s*(\w+):/gm;
  let m;
  while ((m = re.exec(defaultsBlock[1]))) defaultKeys.add(m[1]);
}
console.log('       DEFAULTS 键: ' + [...defaultKeys].join(', '));

const missingDefaults = [...dataP].filter(k => !defaultKeys.has(k));
ok(`所有 data-p (${dataP.size}) 都在 DEFAULTS 中`, missingDefaults.length === 0,
  missingDefaults.join(', '));

const missingControls = [...defaultKeys].filter(k => !dataP.has(k));
/* 复合值/专用控件管理的键不需要 data-p 滑杆，从 params.js 读取白名单 */
const ncMatch = paramsSrc.match(/var NO_CONTROL_KEYS = \[([\s\S]*?)\];/);
ok('找到 NO_CONTROL_KEYS 白名单', !!ncMatch);
const noControl = new Set();
if (ncMatch) {
  [...ncMatch[1].matchAll(/'([^']+)'/g)].forEach(m => noControl.add(m[1]));
}
const unexpectedMissing = missingControls.filter(k => !noControl.has(k));
const wronglyListed = [...noControl].filter(k => !defaultKeys.has(k));
ok('白名单中的键都真实存在', wronglyListed.length === 0, wronglyListed.join(', '));
ok(`所有需要控件的 DEFAULTS 键都有对应控件（${missingControls.length} 个复合键除外）`,
  unexpectedMissing.length === 0, unexpectedMissing.join(', '));
console.log('       无控件的复合键: ' + [...noControl].join(', '));

const badOut = [...dataOut].filter(k => !defaultKeys.has(k));
ok(`所有 data-out (${dataOut.size}) 都是合法键`, badOut.length === 0, badOut.join(', '));

console.log('\n[4] data-when token 合法性');
const whenTokens = new Set();
{
  const re = /data-when="([^"]+)"/g;
  let m;
  while ((m = re.exec(html))) {
    m[1].split(',').forEach(t => whenTokens.add(t.trim()));
  }
}
const whenBlock = paramsSrc.match(/var WHEN_TOKENS = \{([\s\S]*?)\n  \};/);
ok('找到 WHEN_TOKENS 定义', !!whenBlock);
const knownTokens = new Set();
if (whenBlock) {
  const re = /^\s*(\w+):/gm;
  let m;
  while ((m = re.exec(whenBlock[1]))) knownTokens.add(m[1]);
}
const badTokens = [...whenTokens].filter(t => !knownTokens.has(t));
ok(`所有 data-when token 都有处理 (${[...whenTokens].join(', ')})`, badTokens.length === 0,
  badTokens.join(', '));

console.log('\n[5] 预设完整性');
const presetBlock = paramsSrc.match(/var PRESETS = \[([\s\S]*?)\n  \];/);
ok('找到 PRESETS 定义', !!presetBlock);
if (presetBlock) {
  const ids = [...presetBlock[1].matchAll(/id:\s*'([^']+)'/g)].map(m => m[1]);
  const labels = [...presetBlock[1].matchAll(/label:\s*'([^']+)'/g)].map(m => m[1]);
  ok('预设 id 唯一', new Set(ids).size === ids.length, ids.join(','));
  ok('预设 id 与 label 数量一致', ids.length === labels.length);
  console.log('       预设: ' + ids.map((id, i) => id + '/' + labels[i]).join(', '));

  // 预设里引用的 paletteName 必须存在
  const palSrc = fs.readFileSync(path.join(ROOT, 'data/palettes.js'), 'utf8');
  const palIds = new Set([...palSrc.matchAll(/P\['(\w+)'\]/g)].map(m => m[1]));
  const usedPals = [...presetBlock[1].matchAll(/paletteName:\s*'([^']+)'/g)].map(m => m[1]);
  const badPals = usedPals.filter(p => !palIds.has(p));
  ok('预设引用的调色板都存在', badPals.length === 0, badPals.join(', '));
  console.log('       可用调色板: ' + [...palIds].join(', '));
}

console.log('\n[6] HTML 结构完整性');
ok('有 params 容器', /id="params"/.test(html));
ok('有 list 容器', /id="list"/.test(html));
ok('有 dropzone', /id="dropzone"/.test(html));
ok('有 cv-result', /id="cv-result"/.test(html));
ok('有 cv-source', /id="cv-source"/.test(html));
ok('有 cv-grid', /id="cv-grid"/.test(html));
ok('有 file-input 且支持多选', /id="file-input"[^>]*multiple/.test(html));
ok('有 folder-input 且带 webkitdirectory', /id="folder-input"[^>]*webkitdirectory/.test(html));
ok('CSS 文件存在', fs.existsSync(path.join(ROOT, 'css/app.css')));
ok('HTML 单一 html 根标签', (html.match(/<html/g) || []).length === 1);

/* 标签配对粗检 */
['div', 'section', 'aside', 'details'].forEach(tag => {
  const open = (html.match(new RegExp('<' + tag + '[\\s>]', 'g')) || []).length;
  const close = (html.match(new RegExp('</' + tag + '>', 'g')) || []).length;
  ok(`<${tag}> 标签配对 (${open}/${close})`, open === close, open + ' vs ' + close);
});

console.log('\n================================');
console.log('  通过 ' + pass + '  失败 ' + fail);
console.log('================================');
process.exit(fail ? 1 : 0);
