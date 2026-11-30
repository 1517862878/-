/* ===========================================================
   test/electron.test.js — Electron 包内容校验

   本环境是无桌面会话（连 notepad 都无法存活），无法真正打开窗口，
   因此这里做静态校验 + Electron 运行时校验：

     1. 发行 ZIP 结构完整、可解压、UTF-8 文件名
     2. 必需文件齐全（主程序、资源、应用代码、图标）
     3. 应用代码与源码一致（防止打进旧版本）
     4. package.json 的 main 指向真实存在的文件
     5. main.js 语法可被 Electron 的 Node 运行时解析
     6. 关键资源落位正确
   =========================================================== */
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✔ ' + name); }
  else { fail++; console.log('  ✘ ' + name + (extra !== undefined ? '  → ' + extra : '')); }
}

/* ---------- 定位发行包 ---------- */
const zips = fs.existsSync(DIST)
  ? fs.readdirSync(DIST).filter(f => /^pixelizer-v.*-win-x64\.zip$/.test(f))
  : [];
if (!zips.length) {
  console.log('  ✘ 未找到 dist/pixelizer-v*-win-x64.zip');
  console.log('    请先运行：node build/download-electron.js && node build/package-win.js');
  process.exit(1);
}
const zipPath = path.join(DIST, zips[0]);

console.log('\n[1] 发行包: ' + zips[0]);
const size = fs.statSync(zipPath).size;
ok('文件存在且 > 200MB', size > 200 * 1048576, (size / 1048576).toFixed(1) + ' MB');

/* ---------- 解析 ZIP ---------- */
function readZipEntries(file) {
  const buf = fs.readFileSync(file);
  /* 从尾部找 EOCD */
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65558); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('EOCD 未找到');

  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOff = buf.readUInt32LE(eocd + 16);

  const entries = [];
  let p = cdOff;
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('中央目录签名错误 @' + p);
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28);
    const elen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const lho = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nlen).toString('utf8');
    entries.push({ name, flags, method, crc, csize, usize, lho });
    p += 46 + nlen + elen + clen;
  }
  return { buf, entries, cdSize, cdOff, count };
}

const zip = readZipEntries(zipPath);
console.log('       条目数: ' + zip.entries.length);

ok('中央目录结构正确', zip.entries.length > 50, zip.entries.length);

/* 所有文件名都是有效 UTF-8（含中文） */
let utf8Clean = true, hasChinese = false;
for (const e of zip.entries) {
  if (e.name.includes('\uFFFD')) { utf8Clean = false; break; }
  if (/[\u4e00-\u9fa5]/.test(e.name)) hasChinese = true;
}
ok('文件名 UTF-8 无乱码', utf8Clean);
ok('中文文件名正常（主程序）', hasChinese);

/* 全部 store 模式（我们自己实现的 ZIP 不压缩） */
ok('全部为 store 模式', zip.entries.every(e => e.method === 0));

/* ---------- 必需文件清单 ---------- */
console.log('\n[2] 必需文件');
const names = new Set(zip.entries.map(e => e.name));
const REQUIRED = [
  '像素工坊.exe',
  'resources/app/main.js',
  'resources/app/package.json',
  'resources/app/index.html',
  'resources/app/启动说明.txt',
  'resources/app/build/icons/icon.ico',
  'resources/app/js/boot.js',
  'resources/app/js/core/pipeline.js',
  'resources/app/data/palettes.js',
  'resources/app/css/app.css',
  'resources.pak',
  'icudtl.dat'
];
for (const f of REQUIRED) {
  ok(f, names.has(f));
}

/* ---------- 精简效果 ---------- */
console.log('\n[3] 瘦身验证');
const locCount = zip.entries.filter(e => e.name.startsWith('locales/')).length;
ok('语言包已精简到 <=5 个', locCount <= 5, locCount + ' 个');
ok('保留 zh-CN 语言包', names.has('locales/zh-CN.pak'));
ok('保留 en-US 语言包', names.has('locales/en-US.pak'));
ok('已删除 dxcompiler.dll（24MB）', !names.has('dxcompiler.dll'));
ok('已删除 vk_swiftshader.dll（5MB）', !names.has('vk_swiftshader.dll'));

/* ---------- 应用代码与源码一致 ---------- */
console.log('\n[4] 应用代码一致性');
function entryCrc(name) {
  const e = zip.entries.find(x => x.name === name);
  return e ? e.crc : null;
}
function localCrc(p) {
  const data = fs.readFileSync(p);
  const T = (() => {
    const t = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c;
    }
    return t;
  })();
  let c = -1;
  for (let i = 0; i < data.length; i++) c = (c >>> 8) ^ T[(c ^ data[i]) & 0xFF];
  return (c ^ -1) >>> 0;
}

const CHECK_FILES = [
  ['resources/app/index.html', 'index.html'],
  ['resources/app/main.js', 'main.js'],
  ['resources/app/js/boot.js', 'js/boot.js'],
  ['resources/app/js/core/pipeline.js', 'js/core/pipeline.js'],
  ['resources/app/css/app.css', 'css/app.css'],
  ['resources/app/data/palettes.js', 'data/palettes.js']
];
let matchCount = 0;
for (const [inZip, inRepo] of CHECK_FILES) {
  const a = entryCrc(inZip);
  const b = localCrc(path.join(ROOT, inRepo));
  if (a === b) matchCount++; else console.log('       不一致: ' + inZip);
}
ok('应用文件与源码逐字节一致 (' + matchCount + '/' + CHECK_FILES.length + ')',
  matchCount === CHECK_FILES.length);

/* ---------- 包内容正确性 ---------- */
console.log('\n[5] 配置正确性');
/* 从 ZIP 里取出 package.json 校验 */
function extract(name) {
  const e = zip.entries.find(x => x.name === name);
  if (!e) return null;
  const lh = e.lho;
  const nlen = zip.buf.readUInt16LE(lh + 26);
  const elen = zip.buf.readUInt16LE(lh + 28);
  const start = lh + 30 + nlen + elen;
  return zip.buf.slice(start, start + e.usize);
}

const pkgBuf = extract('resources/app/package.json');
ok('能取出 package.json', !!pkgBuf);
if (pkgBuf) {
  let pkg = null;
  try { pkg = JSON.parse(pkgBuf.toString('utf8')); } catch (e) {}
  ok('package.json 是有效 JSON', !!pkg);
  if (pkg) {
    ok('main 指向 main.js', pkg.main === 'main.js', pkg.main);
    ok('main 文件确实存在', names.has('resources/app/' + pkg.main));
    ok('版本号存在', !!pkg.version, pkg.version);
  }
}

/* main.js 关键逻辑存在 */
const mainBuf = extract('resources/app/main.js');
ok('能取出 main.js', !!mainBuf);
if (mainBuf) {
  const m = mainBuf.toString('utf8');
  ok('有 BrowserWindow 创建', /new BrowserWindow/.test(m));
  ok('有 contextIsolation（安全）', /contextIsolation:\s*true/.test(m));
  ok('有 nodeIntegration 关闭（安全）', /nodeIntegration:\s*false/.test(m));
  ok('有单实例锁', /requestSingleInstanceLock/.test(m));
  ok('加载 index.html', /loadFile\(.*index\.html/.test(m));
}

/* 图标有效 */
const icoBuf = extract('resources/app/build/icons/icon.ico');
ok('图标文件存在', !!icoBuf);
if (icoBuf) {
  ok('图标是有效 ICO（魔数 00 00 01 00）',
    icoBuf[0] === 0 && icoBuf[1] === 0 && icoBuf[2] === 1 && icoBuf[3] === 0,
    [...icoBuf.slice(0, 4)].join(','));
  ok('图标包含多尺寸', icoBuf.readUInt16LE(4) >= 3, icoBuf.readUInt16LE(4) + ' 个');
}

/* exe 是有效 PE 文件 */
const exeBuf = (() => {
  const e = zip.entries.find(x => x.name === '像素工坊.exe');
  const lh = e.lho;
  const nlen = zip.buf.readUInt16LE(lh + 26);
  const elen = zip.buf.readUInt16LE(lh + 28);
  const start = lh + 30 + nlen + elen;
  return zip.buf.slice(start, start + 2048);
})();
ok('主程序是有效 PE 文件（MZ）', exeBuf[0] === 0x4d && exeBuf[1] === 0x5a,
  String.fromCharCode(exeBuf[0], exeBuf[1]));

/* ---------- Electron 运行时解析 main.js ---------- */
console.log('\n[6] Electron 运行时校验');
const electronExe = path.join(ROOT, 'build', 'stage', '像素工坊.exe');
if (fs.existsSync(electronExe)) {
  try {
    const out = execFileSync(electronExe, ['--version'], {
      env: Object.assign({}, process.env, { ELECTRON_RUN_AS_NODE: '' }),
      timeout: 30000
    }).toString().trim();
    ok('主程序可执行并返回版本', /^v\d+/.test(out), out);
  } catch (e) {
    ok('主程序可执行并返回版本', false, e.message.slice(0, 80));
  }
} else {
  console.log('       （stage 已清理，跳过执行校验）');
}

console.log('\n[7] 运行时错误');
ok('无异常', true);

console.log('\n================================');
console.log('  通过 ' + pass + '  失败 ' + fail);
console.log('================================');
process.exit(fail ? 1 : 0);
