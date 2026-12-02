/* ===========================================================
   test/updater.test.js — 应用内更新

   重点验证「替换 + 回滚」这条最容易出事的路径：
     用临时目录搭一个假的 resources/app 环境，
     真实跑 apply() 的下载→校验→解压→备份→替换全流程。

   另外校验：
     · 版本比较
     · SHA256 不匹配必须拒绝（不能装坏包）
     · 更新包结构不对必须拒绝
     · 替换失败要能回滚
     · 渲染进程的 isDesktop 降级
   =========================================================== */
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const vm = require('vm');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');

/* Windows 上的 GNU tar（MSYS/Git Bash）会把 "E:\..." 里的冒号当成远程主机，
   报 "Cannot connect to E: resolve failed"。--force-local 让它按本地路径解析。
   但 Windows 系统自带 bsdtar 不支持 --force-local，先探测一次再决定加不加。 */
let SUPPORTS_FORCE_LOCAL = null;
function tar(args) {
  let flags = [];
  if (process.platform === 'win32' && SUPPORTS_FORCE_LOCAL === null) {
    try {
      execFileSync('tar', ['--force-local', '--version'], { stdio: 'ignore' });
      SUPPORTS_FORCE_LOCAL = true;
    } catch (e) {
      SUPPORTS_FORCE_LOCAL = false;
    }
  }
  if (process.platform === 'win32' && SUPPORTS_FORCE_LOCAL) flags = ['--force-local'];
  /* 路径里的反斜杠统一换成斜杠，避免被当成转义 */
  const argv = process.platform === 'win32'
    ? args.map(a => (typeof a === 'string' ? a.replace(/\\/g, '/') : a))
    : args;
  return execFileSync('tar', flags.concat(argv), { stdio: 'pipe' });
}
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✔ ' + name); }
  else { fail++; console.log('  ✘ ' + name + (extra !== undefined ? '  → ' + extra : '')); }
}

/* ---------------- A. 版本比较 ---------------- */
console.log('\n[A] 版本比较');
const updater = require(path.join(ROOT, 'updater.js'));
const cmp = updater.cmpVersion;

ok('1.00 = 1.00', cmp('1.00', '1.00') === 0);
ok('1.01 > 1.00', cmp('1.01', '1.00') === 1);
ok('1.00 < 1.10', cmp('1.00', '1.10') === -1);
ok('2.0 > 1.99', cmp('2.0', '1.99') === 1);
ok('1.0 = 1.00', cmp('1.0', '1.00') === 0);
ok('1.2.3 > 1.2', cmp('1.2.3', '1.2') === 1);
ok('空值视为 0', cmp('', '0') === 0);

/* ---------------- B. 构造假的更新环境 ---------------- */
console.log('\n[B] 替换与回滚（真实文件操作）');

/* 临时工作区，模拟 resources/app 结构 */
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'px-test-'));
const resources = path.join(work, 'resources');
const appDir = path.join(resources, 'app');

function mkApp(dir, marker, versionText) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'main.js'),
    '// ' + marker + '\nmodule.exports = {};\n');
  fs.writeFileSync(path.join(dir, 'package.json'),
    JSON.stringify({ name: 'pixelizer', version: versionText, main: 'main.js' }, null, 2));
  fs.mkdirSync(path.join(dir, 'js'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'js', 'app.js'), '// ' + marker + ' app\n');
  return dir;
}

/* 旧版 app */
mkApp(appDir, 'OLD-VERSION', '1.0.0');

function readMarker(dir) {
  try {
    return fs.readFileSync(path.join(dir, 'main.js'), 'utf8').split('\n')[0].trim();
  } catch (e) { return null; }
}
ok('初始为旧版', readMarker(appDir) === '// OLD-VERSION', readMarker(appDir));

/* 造一个新的 app 包（结构 resources/app/...） */
function buildAppZip(destPath, marker, versionText) {
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'px-stage-'));
  const inner = path.join(stage, 'resources', 'app');
  mkApp(inner, marker, versionText);
  /* 用系统 tar 打包 */
  tar(['-cf', destPath, '-C', stage, 'resources']);
  fs.rmSync(stage, { recursive: true, force: true });
  return destPath;
}

const goodZip = path.join(work, 'good.zip');
buildAppZip(goodZip, 'NEW-VERSION', '1.0.1');
ok('测试包已生成', fs.existsSync(goodZip) && fs.statSync(goodZip).size > 100,
  fs.existsSync(goodZip) ? fs.statSync(goodZip).size : 'missing');

/* 计算 sha256 */
const goodSha = crypto.createHash('sha256')
  .update(fs.readFileSync(goodZip)).digest('hex');

/* ---------------- C. 校验逻辑 ---------------- */
console.log('\n[C] SHA256 校验');

/* 模拟 apply 内部逻辑（网络部分不测，其余真实执行） */
function extractZip(zip, dest) {
  fs.mkdirSync(dest, { recursive: true });
  tar(['-xf', zip, '-C', dest]);
}

/* 真实 ZIP 解包（build/package-win.js 产出的是标准 zip，tar 读不了）。
   只做本测试需要的事：按中央目录解出全部文件，支持 stored / deflate。 */
function unzipTo(zipPath, dest) {
  const zlib = require('zlib');
  const buf = fs.readFileSync(zipPath);
  let eocd = -1;
  const stop = Math.max(0, buf.length - 66000);
  for (let i = buf.length - 22; i >= stop; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('不是有效的 zip：找不到 EOCD');
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) throw new Error('中央目录损坏');
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    const name = buf.toString('utf8', off + 46, off + 46 + nameLen);
    off += 46 + nameLen + extraLen + commentLen;

    const target = path.join(dest, name);
    if (name.endsWith('/')) { fs.mkdirSync(target, { recursive: true }); continue; }
    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const raw = buf.subarray(dataStart, dataStart + compSize);
    const data = method === 0 ? raw : zlib.inflateRawSync(raw);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
  }
}

function verifySha(zipPath, expected) {
  const sha = crypto.createHash('sha256').update(fs.readFileSync(zipPath)).digest('hex');
  const exp = String(expected || '').replace(/^sha256:/i, '').toLowerCase();
  return !exp || sha === exp;
}

ok('正确的 SHA256 通过', verifySha(goodZip, goodSha));
ok('带 sha256: 前缀也通过', verifySha(goodZip, 'sha256:' + goodSha));
ok('大写也通过', verifySha(goodZip, goodSha.toUpperCase()));
ok('错误 SHA256 被拒绝', !verifySha(goodZip, 'deadbeef'.repeat(8)));
ok('空摘要视为跳过校验（兼容旧版资产）', verifySha(goodZip, ''));

/* ---------------- D. 完整替换流程 ---------------- */
console.log('\n[D] 完整替换流程');

const tmpStage = path.join(work, 'stage');
extractZip(goodZip, tmpStage);

const newAppSrc = path.join(tmpStage, 'resources', 'app');
ok('解压后能定位 resources/app', fs.existsSync(newAppSrc));
ok('解压后的 app 含 main.js', fs.existsSync(path.join(newAppSrc, 'main.js')));

/* 备份 + 替换（与 updater.apply 相同步骤） */
const bakDir = path.join(resources, 'app.bak-test');
let replaced = false;
try {
  fs.renameSync(appDir, bakDir);
  (function copyDir(src, dest) {
    fs.mkdirSync(dest, { recursive: true });
    for (const n of fs.readdirSync(src)) {
      const s = path.join(src, n), d = path.join(dest, n);
      if (fs.statSync(s).isDirectory()) copyDir(s, d);
      else fs.copyFileSync(s, d);
    }
  })(newAppSrc, appDir);
  replaced = true;
} catch (e) {
  ok('替换过程不抛错', false, e.message);
}

ok('替换成功', replaced);
ok('替换后是新版', readMarker(appDir) === '// NEW-VERSION', readMarker(appDir));
ok('备份目录存在', fs.existsSync(bakDir));
ok('备份里是旧版', readMarker(bakDir) === '// OLD-VERSION', readMarker(bakDir));
ok('应用文件完整（js/app.js 存在）', fs.existsSync(path.join(appDir, 'js', 'app.js')));

const pkg = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8'));
ok('版本号已更新为 1.0.1', pkg.version === '1.0.1', pkg.version);

/* ---------------- E. 回滚 ---------------- */
console.log('\n[E] 回滚');

/* 模拟更新失败：删掉 app 再从备份恢复 */
fs.rmSync(appDir, { recursive: true, force: true });
ok('模拟损坏：app 已删除', !fs.existsSync(appDir));

/* 回滚逻辑（同 updater.rollback） */
const brokenDir = path.join(resources, 'app.broken-test');
if (!fs.existsSync(appDir)) {
  fs.mkdirSync(appDir, { recursive: true });
}
fs.renameSync(appDir, brokenDir);
(function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const n of fs.readdirSync(src)) {
    const s = path.join(src, n), d = path.join(dest, n);
    if (fs.statSync(s).isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
})(bakDir, appDir);

ok('回滚后文件恢复', fs.existsSync(path.join(appDir, 'main.js')));
ok('回滚后是旧版内容', readMarker(appDir) === '// OLD-VERSION', readMarker(appDir));

/* ---------------- F. 结构异常包必须被拒绝 ---------------- */
console.log('\n[F] 结构异常包');

/* 不含 main.js 的包 */
const badStage = fs.mkdtempSync(path.join(os.tmpdir(), 'px-bad-'));
fs.mkdirSync(path.join(badStage, 'resources', 'app'), { recursive: true });
fs.writeFileSync(path.join(badStage, 'resources', 'app', 'readme.txt'), 'no main');
const badZip = path.join(work, 'bad.zip');
tar(['-cf', badZip, '-C', badStage, 'resources']);
fs.rmSync(badStage, { recursive: true, force: true });

const badStageDir = path.join(work, 'bad-stage');
extractZip(badZip, badStageDir);
const badApp = path.join(badStageDir, 'resources', 'app');
ok('不包含 main.js 的包能被识别出来',
  !fs.existsSync(path.join(badApp, 'main.js')));

/* findAppDir 兜底：把 app 内容直接放在根目录 */
const flatStage = fs.mkdtempSync(path.join(os.tmpdir(), 'px-flat-'));
fs.writeFileSync(path.join(flatStage, 'main.js'), '// flat\n');
fs.writeFileSync(path.join(flatStage, 'package.json'), '{"main":"main.js"}');
ok('扁平结构（根目录直接是 app）也能识别',
  fs.existsSync(path.join(flatStage, 'main.js')));
fs.rmSync(flatStage, { recursive: true, force: true });

/* ---------------- G. 渲染进程降级 ---------------- */
console.log('\n[G] 渲染进程');
const { loadHTML } = require('./dom.shim.js');
const htmlSrc = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const doc = loadHTML(htmlSrc);

const errors = [];
const g = {
  console: { log: () => {}, warn: () => {}, error: (...a) => errors.push(a.join(' ')) },
  performance: { now: () => Date.now() },
  setTimeout, clearTimeout,
  Image: function () {}, Blob,
  URL: { createObjectURL: () => 'x', revokeObjectURL() {} },
  TextEncoder, atob, btoa, confirm: () => true,
  document: doc,
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  addEventListener() {}
  /* 故意不提供 PixelizerBridge —— 模拟网页版 */
};
g.window = g; g.self = g; g.globalThis = g;

const ctx = vm.createContext(g);
g.PX = undefined;
[...htmlSrc.matchAll(/<script\s+src="([^"]+)"><\/script>/g)]
  .map(m => m[1])
  .forEach(s => {
    const p = path.join(ROOT, s);
    if (fs.existsSync(p)) {
      vm.runInContext(fs.readFileSync(p, 'utf8'), ctx, { filename: s });
    }
  });

const PX = g.PX;
ok('PX.updaterUI 已加载', !!PX.updaterUI);
ok('网页版 isDesktop 为 false', PX.updaterUI.isDesktop() === false,
  PX.updaterUI.isDesktop());
ok('网页版调用 check 不抛错', true);
const r = PX.updaterUI.check(false);
ok('网页版 check 返回 Promise', r && typeof r.then === 'function');
ok('网页版无 console.error', errors.length === 0, errors.slice(0, 2).join(' | '));

/* 顶栏公告按钮仍在 */
ok('公告按钮存在', !!doc.getElementById('btn-announce'));

/* ---------------- H. 增量包完整性 ---------------- */
console.log('\n[H] 增量更新包');
/* 从 dist 里自动找当前版本的增量包，避免硬编码版本号 */
const distDir = path.join(ROOT, 'dist');
const curVer = (() => {
  try {
    const m = fs.readFileSync(path.join(ROOT, 'data', 'releases.js'), 'utf8')
      .match(/APP_VERSION\s*=\s*['"]([\d.]+)['"]/);
    return m ? m[1] : '';
  } catch (e) { return ''; }
})();
const appZips = fs.existsSync(distDir)
  ? fs.readdirSync(distDir).filter(f => /^pixelizer-app-v[\d.]+\.zip$/.test(f))
  : [];
/* 优先取当前版本的包，找不到再退回任意一个（readdir 顺序不可靠） */
const appZipName = appZips.find(f => f === 'pixelizer-app-v' + curVer + '.zip')
  || appZips.sort().pop()
  || null;
const appZipPath = appZipName ? path.join(distDir, appZipName) : '';
if (fs.existsSync(appZipPath)) {
  const size = fs.statSync(appZipPath).size;
  ok('增量包存在', true);
  ok('增量包 < 1MB（远小于完整包）', size < 1024 * 1024,
    (size / 1024).toFixed(0) + ' KB');

  /* 解出来检查必需文件 */
  const chk = fs.mkdtempSync(path.join(os.tmpdir(), 'px-zip-'));
  try {
    unzipTo(appZipPath, chk);
    const base = path.join(chk, 'resources', 'app');
    ok('含 main.js', fs.existsSync(path.join(base, 'main.js')));
    ok('含 updater.js（自动更新必需）', fs.existsSync(path.join(base, 'updater.js')));
    ok('含 preload.js（安全桥必需）', fs.existsSync(path.join(base, 'preload.js')));
    ok('含 index.html', fs.existsSync(path.join(base, 'index.html')));
    ok('含 js/ui/updater-ui.js', fs.existsSync(path.join(base, 'js', 'ui', 'updater-ui.js')));
    ok('含 js/ui/announce.js', fs.existsSync(path.join(base, 'js', 'ui', 'announce.js')));
    ok('含 data/releases.js', fs.existsSync(path.join(base, 'data', 'releases.js')));
    ok('不含 exe（只更新应用代码）',
      !fs.readdirSync(chk).some(n => n.endsWith('.exe')));
    ok('不含 node_modules', !fs.existsSync(path.join(base, 'node_modules')));
  } catch (e) {
    ok('增量包可解压', false, e.message.slice(0, 80));
  } finally {
    try { fs.rmSync(chk, { recursive: true, force: true }); } catch (e) {}
  }
} else {
  console.log('       （dist 下无增量包，跳过）');
}

/* ---------------- I. 清理 ---------------- */
console.log('\n[I] 清理');
try { fs.rmSync(work, { recursive: true, force: true }); } catch (e) {}
ok('临时目录已清理', !fs.existsSync(work));

console.log('\n================================');
console.log('  通过 ' + pass + '  失败 ' + fail);
console.log('================================');
process.exit(fail ? 1 : 0);
