/* ===========================================================
   test/version.test.js — 版本号强制约束

   用户要求：每次更新都要有新的版本号。

   这个测试把该要求变成构建门禁：
     · APP_VERSION 必须等于最新一条 RELEASES.version
     · package.json 版本必须与之一致
     · 版本号严格递增、无重复
     · 所有产物文件名使用当前版本号
     · 代码里不得写死版本号（防止改一处漏一处）
     · 增量包名必须匹配更新器的正则

   任何一条不满足，发版就是错的。
   =========================================================== */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✔ ' + name); }
  else { fail++; console.log('  ✘ ' + name + (extra !== undefined ? '  → ' + extra : '')); }
}

function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

/* 版本比较 */
function cmp(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  const n = Math.max(pa.length, pb.length);
  for (let i = 0; i < n; i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

/* ---------------- A. 版本号来源 ---------------- */
console.log('\n[A] 版本号来源');

const relSrc = read('data/releases.js');
const m = relSrc.match(/PX\.APP_VERSION\s*=\s*'([^']+)'/);
const APP_VERSION = m ? m[1] : null;

ok('data/releases.js 定义了 APP_VERSION', !!APP_VERSION, APP_VERSION);
ok('版本号格式为 x.yy', /^\d+\.\d+$/.test(APP_VERSION || ''), APP_VERSION);

/* 收集所有已用版本 */
const usedVersions = [...relSrc.matchAll(/\{\s*version:\s*'([^']+)'/g)].map(x => x[1]);
ok('至少有一个版本记录', usedVersions.length >= 1, usedVersions.length);

const latest = usedVersions[0];
ok('APP_VERSION 等于最新一条记录', APP_VERSION === latest,
  APP_VERSION + ' vs ' + latest);

/* ---------------- B. 严格递增且无重复 ---------------- */
console.log('\n[B] 版本序列');

ok('版本号无重复', new Set(usedVersions).size === usedVersions.length,
  usedVersions.join(', '));

let descending = true;
let nonStrict = null;
for (let i = 1; i < usedVersions.length; i++) {
  if (cmp(usedVersions[i - 1], usedVersions[i]) <= 0) {
    descending = false;
    nonStrict = usedVersions[i - 1] + ' 应大于 ' + usedVersions[i];
  }
}
ok('版本号严格递减排列（新→旧）', descending, nonStrict);
console.log('       版本序列: ' + usedVersions.map(v => 'v' + v).join(' > '));

/* ---------------- C. package.json 一致 ---------------- */
console.log('\n[C] package.json');
const pkg = JSON.parse(read('package.json'));
const expectSem = (() => {
  const p = APP_VERSION.split('.');
  return p[0] + '.' + String(parseInt(p[1], 10)) + '.0';
})();
ok('package.json 版本与 APP_VERSION 一致', pkg.version === expectSem,
  'package.json=' + pkg.version + ' 期望=' + expectSem);

/* ---------------- D. 代码里不得写死版本号 ---------------- */
console.log('\n[D] 禁止硬编码版本号');

/* 扫描前端源码里形如 v1.00 / 1.00 的硬编码（覆盖单双引号、模板串） */
const SCAN_DIRS = ['js', 'css', 'data'];

function walk(dir, out) {
  for (const n of fs.readdirSync(path.join(ROOT, dir))) {
    const rel = dir + '/' + n;
    const full = path.join(ROOT, rel);
    const st = fs.statSync(full);
    if (st.isDirectory()) walk(rel, out);
    else if (/\.(js|css)$/.test(n)) out.push(rel);
  }
  return out;
}

const files = [];
SCAN_DIRS.forEach(d => {
  if (fs.existsSync(path.join(ROOT, d))) walk(d, files);
});

const offenders = [];
/* 匹配单/双引号或反引号内、以 v 开头的版本号字面量，以及独立的 x.yy 字面量 */
const PATTERNS = [
  /['"`]v(\d+\.\d{2})['"`]/g,          // 'v1.00'  "v1.00"  `v1.00`
  /['"`](\d+\.\d{2})['"`]\s*[+;]/g,    // '1.00';
];

for (const f of files) {
  if (f === 'data/releases.js') continue;   // 版本数据源本身，跳过
  const src = read(f);
  const lines = src.split('\n');
  lines.forEach((line, i) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;   // 注释行
    for (const re of PATTERNS) {
      re.lastIndex = 0;
      let mm;
      while ((mm = re.exec(line))) {
        const major = parseInt(mm[1].split('.')[0], 10);
        if (major >= 1) {
          offenders.push(f + ':' + (i + 1) + '  ' + line.trim().slice(0, 60));
        }
      }
    }
  });
}
ok('js/css/data 中没有硬编码的版本号', offenders.length === 0,
  offenders.slice(0, 3).join(' | '));

/* index.html 里也不能有硬编码版本（保留标题里的版本可以接受，但要与当前一致） */
const htmlSrc = read('index.html');
const htmlVers = [...htmlSrc.matchAll(/v(\d+\.\d{2})/g)].map(x => x[1]);
const badHtmlVers = htmlVers.filter(v => v !== APP_VERSION);
ok('index.html 中若有版本号则与当前一致', badHtmlVers.length === 0,
  badHtmlVers.join(', '));

/* ---------------- E. 产物文件名 ---------------- */
console.log('\n[E] 产物版本号');
const distDir = path.join(ROOT, 'dist');
if (fs.existsSync(distDir)) {
  const distFiles = fs.readdirSync(distDir);

  const appZips = distFiles.filter(f => /^pixelizer-app-v[\d.]+\.zip$/.test(f));
  const fullZips = distFiles.filter(f => /^pixelizer-v[\d.]+-win-x64\.zip$/.test(f));
  const htmls = distFiles.filter(f => /^pixelizer-[\d.]+\.html$/.test(f));

  ok('存在增量包且版本匹配', appZips.some(f => f.includes('v' + APP_VERSION)),
    appZips.join(', ') || '无');
  ok('存在完整包且版本匹配', fullZips.some(f => f.includes('v' + APP_VERSION)),
    fullZips.join(', ') || '无');
  ok('存在网页版且版本匹配', htmls.some(f => f.includes('-' + APP_VERSION + '.')),
    htmls.join(', ') || '无');

  /* 增量包名必须匹配更新器的正则 */
  const UPDATER_RE = /^pixelizer-app-v[\d.]+\.zip$/i;
  const badName = appZips.find(f => !UPDATER_RE.test(f));
  ok('增量包名符合更新器正则', !badName, badName || '');
} else {
  console.log('       （dist 不存在，跳过）');
}

/* ---------------- F. 更新器能识别 ---------------- */
console.log('\n[F] 更新器兼容性');
const updaterSrc = read('updater.js');
const reMatch = updaterSrc.match(/APP_ASSET\s*=\s*(\/.*?\/i)/);
ok('updater.js 定义了 APP_ASSET 正则', !!reMatch, reMatch ? reMatch[1] : '未找到');
if (reMatch) {
  const re = eval(reMatch[1]);
  ok('pixelizer-app-v' + expectSem + '.zip 能被识别',
    re.test('pixelizer-app-v' + expectSem + '.zip'));
  ok('乱命名的包不会被误识别',
    !re.test('pixelizer-app.zip') && !re.test('app-v1.0.zip'));
}

/* ---------------- G. 发版工具存在且可用 ---------------- */
console.log('\n[G] 发版工具');
ok('build/release.py 存在', fs.existsSync(path.join(ROOT, 'build', 'release.py')));
ok('build/make_announcement.py 存在',
  fs.existsSync(path.join(ROOT, 'build', 'make_announcement.py')));

const relPy = read('build/release.py');
ok('发版工具会校验版本必须递增', /必须大于当前版本/.test(relPy));
ok('发版工具会校验版本不可重复', /已经存在于 RELEASES/.test(relPy));
ok('发版工具支持 --bump 自动递增', /--bump/.test(relPy));
ok('发版工具拒绝时明确说明未修改文件', /没有任何文件被修改/.test(relPy));

/* ---------------- H. 文档版本同步 ---------------- */
console.log('\n[H] 文档版本');
const annPath = path.join(ROOT, 'ANNOUNCEMENT.md');
if (fs.existsSync(annPath)) {
  const t = fs.readFileSync(annPath, 'utf8');
  ok('ANNOUNCEMENT.md 使用当前版本号', t.includes('v' + APP_VERSION),
    '不含 v' + APP_VERSION);
} else {
  console.log('       （ANNOUNCEMENT.md 不存在，跳过）');
}

console.log('\n================================');
console.log('  通过 ' + pass + '  失败 ' + fail);
console.log('================================');
process.exit(fail ? 1 : 0);
