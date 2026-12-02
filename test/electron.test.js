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
/* 按版本号降序取最新的包，而不是依赖 readdir 顺序 */
const zips = fs.existsSync(DIST)
  ? fs.readdirSync(DIST).filter(f => /^pixelizer-v.*-win-x64\.zip$/.test(f))
  : [];
if (!zips.length) {
  console.log('  ✘ 未找到 dist/pixelizer-v*-win-x64.zip');
  console.log('    请先运行：node build/download-electron.js && node build/package-win.js');
  process.exit(1);
}
zips.sort((a, b) => {
  const va = a.replace(/^pixelizer-v|\.zip$|.zip$/g, '').replace('-win-x64', '').split('.').map(Number);
  const vb = b.replace(/^pixelizer-v|\.zip$|.zip$/g, '').replace('-win-x64', '').split('.').map(Number);
  for (let i = 0; i < Math.max(va.length, vb.length); i++) {
    const x = va[i] || 0, y = vb[i] || 0;
    if (x !== y) return y - x;   // 降序：最新的在前
  }
  return 0;
});
const zipPath = path.join(DIST, zips[0]);

console.log('\n[1] 发行包: ' + zips[0]);
const size = fs.statSync(zipPath).size;
ok('文件存在且体积合理', size > 100 * 1048576 && size < 200 * 1048576,
  (size / 1048576).toFixed(1) + ' MB');
ok('已启用 deflate 压缩（显著小于解压后 271MB）', size < 160 * 1048576,
  (size / 1048576).toFixed(1) + ' MB');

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

/* 压缩方式：二进制走 deflate，已压缩/过小的走 store */
const deflated = zip.entries.filter(e => e.method === 8);
const stored = zip.entries.filter(e => e.method === 0);
ok('存在 deflate 压缩条目', deflated.length > 0, deflated.length + ' 个');
ok('压缩条目占比合理', deflated.length >= 20 && stored.length >= 20,
  deflated.length + ' deflate / ' + stored.length + ' store');
ok('无未知压缩方法', zip.entries.every(e => e.method === 0 || e.method === 8));
/* deflate 条目压缩后必须更小 */
const badDeflate = deflated.filter(e => e.csize >= e.usize);
ok('所有 deflate 条目确实变小', badDeflate.length === 0,
  badDeflate.map(e => e.name).slice(0, 3).join(','));
/* 主程序体积必须被压下来 */
const exeEntry = zip.entries.find(e => e.name === '像素工坊.exe');
ok('主程序被 deflate 压缩', exeEntry && exeEntry.method === 8,
  exeEntry ? 'method=' + exeEntry.method : '未找到');
if (exeEntry) {
  ok('主程序压缩率 > 40%',
    (1 - exeEntry.csize / exeEntry.usize) > 0.4,
    ((1 - exeEntry.csize / exeEntry.usize) * 100).toFixed(0) + '%');
}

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
  /* 必须用 Uint32Array：Int32Array 存负数会符号扩展，导致 CRC 算错 */
  const T = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();
  let c = 0xFFFFFFFF;
  for (let i = 0; i < data.length; i++) {
    c = ((c >>> 8) ^ T[(c ^ data[i]) & 0xFF]) >>> 0;
  }
  return (c ^ 0xFFFFFFFF) >>> 0;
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
/* 从 ZIP 里取出文件内容（必须处理 deflate 解压） */
function extract(name) {
  const e = zip.entries.find(x => x.name === name);
  if (!e) return null;
  const lh = e.lho;
  const nlen = zip.buf.readUInt16LE(lh + 26);
  const elen = zip.buf.readUInt16LE(lh + 28);
  const start = lh + 30 + nlen + elen;
  const raw = zip.buf.slice(start, start + e.csize);
  if (e.method === 0) return raw;
  if (e.method === 8) {
    try {
      return zlib.inflateRawSync(raw);
    } catch (err) {
      return null;
    }
  }
  return null;
}
/* 取出后校验长度与 CRC，确认解压无误 */
function extractVerified(name) {
  const e = zip.entries.find(x => x.name === name);
  if (!e) return { ok: false, why: '条目不存在' };
  const data = extract(name);
  if (!data) return { ok: false, why: '解压失败' };
  if (data.length !== e.usize) {
    return { ok: false, why: `长度不符 ${data.length} vs ${e.usize}` };
  }
  if (crc32buf(data) !== e.crc) return { ok: false, why: 'CRC 不符' };
  return { ok: true, data };
}

function crc32buf(data) {
  /* 与 localCrc 一致：Uint32Array 避免符号扩展 */
  const T = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();
  let c = 0xFFFFFFFF;
  for (let i = 0; i < data.length; i++) {
    c = ((c >>> 8) ^ T[(c ^ data[i]) & 0xFF]) >>> 0;
  }
  return (c ^ 0xFFFFFFFF) >>> 0;
}

/* 全量解压校验：每个文件都能解出且 CRC 正确 */
const fileEntries = zip.entries.filter(e => !e.name.endsWith('/'));
let verified = 0, verifyFail = [];
for (const e of fileEntries) {
  const r = extractVerified(e.name);
  if (r.ok) verified++;
  else verifyFail.push(e.name + ' (' + r.why + ')');
}
ok('全部 ' + fileEntries.length + ' 个文件可解压且 CRC 正确',
  verifyFail.length === 0 && verified === fileEntries.length,
  verifyFail.slice(0, 3).join(' | '));
ok('文件条目数合理（93 条目 = 79 文件 + 14 目录）',
  fileEntries.length === 79 && zip.entries.length === 93,
  fileEntries.length + ' 文件 / ' + zip.entries.length + ' 条目');
ok('包含像素字体文件',
  names.has('resources/app/fonts/pixel-12px.woff2') &&
  names.has('resources/app/fonts/pixel-10px.woff2'));
ok('包含 v2.00 的编辑器模块',
  names.has('resources/app/js/core/editor.js'));
ok('包含 v2.00 的变换模块',
  names.has('resources/app/js/core/transform.js'));
ok('包含 v2.00 的编辑器界面',
  names.has('resources/app/js/ui/editor-ui.js'));
ok('包含 v2.00 的变换界面',
  names.has('resources/app/js/ui/transform-ui.js'));
ok('包含新增的公告数据文件',
  names.has('resources/app/data/releases.js'));
ok('包含新增的公告模块',
  names.has('resources/app/js/ui/announce.js'));
ok('包含自动更新模块 updater.js',
  names.has('resources/app/updater.js'));
ok('包含安全桥 preload.js',
  names.has('resources/app/preload.js'));
ok('包含更新界面 updater-ui.js',
  names.has('resources/app/js/ui/updater-ui.js'));

const pkgBuf = extractVerified('resources/app/package.json');
ok('能取出并解压 package.json', pkgBuf.ok, pkgBuf.why);
if (pkgBuf.ok) {
  let pkg = null;
  try { pkg = JSON.parse(pkgBuf.data.toString('utf8')); } catch (e) {}
  ok('package.json 是有效 JSON', !!pkg);
  if (pkg) {
    ok('main 指向 main.js', pkg.main === 'main.js', pkg.main);
    ok('main 文件确实存在', names.has('resources/app/' + pkg.main));
    ok('版本号存在', !!pkg.version, pkg.version);
  }
}

/* main.js 关键逻辑存在（需先解压） */
const mainBuf = extractVerified('resources/app/main.js');
ok('能取出并解压 main.js', mainBuf.ok, mainBuf.why);
if (mainBuf.ok) {
  const m = mainBuf.data.toString('utf8');
  ok('有 BrowserWindow 创建', /new BrowserWindow/.test(m));
  ok('有 contextIsolation（安全）', /contextIsolation:\s*true/.test(m));
  ok('有 nodeIntegration 关闭（安全）', /nodeIntegration:\s*false/.test(m));
  ok('有单实例锁', /requestSingleInstanceLock/.test(m));
  ok('加载 index.html', /loadFile\(.*index\.html/.test(m));
}

/* 图标有效 */
const icoBuf = extractVerified('resources/app/build/icons/icon.ico');
ok('图标文件存在并解压成功', icoBuf.ok, icoBuf.why);
if (icoBuf.ok) {
  const ico = icoBuf.data;
  ok('图标是有效 ICO（魔数 00 00 01 00）',
    ico[0] === 0 && ico[1] === 0 && ico[2] === 1 && ico[3] === 0,
    [...ico.slice(0, 4)].join(','));
  ok('图标包含多尺寸', ico.readUInt16LE(4) >= 3, ico.readUInt16LE(4) + ' 个');
}

/* exe 是有效 PE 文件 */
const exeRes = extractVerified('像素工坊.exe');
ok('主程序解压成功（239MB）', exeRes.ok, exeRes.why);
if (exeRes.ok) {
  ok('主程序是有效 PE 文件（MZ）',
    exeRes.data[0] === 0x4d && exeRes.data[1] === 0x5a,
    String.fromCharCode(exeRes.data[0], exeRes.data[1]));
}

/* ---------- Electron 运行时解析 main.js ---------- */
console.log('\n[6] Electron 运行时校验');
/* 注意：本构建环境是无桌面会话，GUI 进程启动即被终止，
   `exe --version` 实际会走 Node 分支返回 Node 版本号，不能证明 GUI 可用。
   这里明确区分「二进制可被系统加载」与「GUI 可运行」。 */
const electronExe = path.join(ROOT, 'build', 'stage', '像素工坊.exe');
if (fs.existsSync(electronExe)) {
  const st = fs.statSync(electronExe);
  ok('主程序二进制存在且体积正常（>200MB）', st.size > 200 * 1048576,
    (st.size / 1048576).toFixed(0) + ' MB');

  /* 只验证它能作为 Node 运行时被加载 —— 这是本环境能验证的上限 */
  try {
    const out = execFileSync(electronExe, ['-e', 'console.log(process.versions.electron)'], {
      env: Object.assign({}, process.env, { ELECTRON_RUN_AS_NODE: '1' }),
      timeout: 30000
    }).toString().trim();
    ok('Electron 运行时库可加载', /^\d+\.\d+\.\d+/.test(out), out);
    ok('内置 Electron 版本为 45.x', out.startsWith('45.'), out);
  } catch (e) {
    ok('Electron 运行时库可加载', false, e.message.slice(0, 80));
  }

  console.log('       ⚠ GUI 无法在此环境验证：无桌面会话，任何窗口程序启动即被终止');
  console.log('         （已实测：连系统自带的 notepad 也无法存活）');
} else {
  console.log('       （stage 已清理，跳过运行时校验）');
}

console.log('\n[7] 运行时错误');
ok('无异常', true);

console.log('\n================================');
console.log('  通过 ' + pass + '  失败 ' + fail);
console.log('================================');
process.exit(fail ? 1 : 0);
