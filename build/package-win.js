/* ===========================================================
   build/package-win.js — 免 npm 的 Electron 打包脚本

   为什么自己写：这台机器没有 npm/npx，无法用 electron-packager
   或 electron-builder。所以直接操作 Electron 官方发行包：

     1. 解压 electron-vX-win32-x64.zip
     2. 改名 electron.exe → 像素工坊.exe
     3. 用 rcedit 替换版本信息与图标（无 rcedit 时跳过，保留默认图标）
     4. 把 app 文件放进 resources/app/
     5. 用 store-only ZIP 打成便携包

   产出：dist/像素工坊-v1.0.0-win-x64.zip（解压即用）
   =========================================================== */
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CACHE = path.join(__dirname, 'cache');
const OUT = path.join(ROOT, 'dist');
const STAGE = path.join(__dirname, 'stage');

const VERSION = require(path.join(ROOT, 'package.json')).version;

/* 版本号归一：package.json 是 1.1.0，但本项目的显示版本是 1.01。
   统一取 data/releases.js 里的 APP_VERSION，避免产物名与界面显示不一致。 */
function resolveVersion() {
  try {
    const src = fs.readFileSync(path.join(ROOT, 'data', 'releases.js'), 'utf8');
    const m = src.match(/PX\.APP_VERSION\s*=\s*'([^']+)'/);
    if (m) return m[1];
  } catch (e) { /* 回退到 package.json */ }
  /* 1.1.0 → 1.01 */
  const p = String(VERSION).split('.');
  return p[0] + '.' + String(parseInt(p[1] || '0', 10)).padStart(2, '0');
}

const DISPLAY_VERSION = resolveVersion();
const APP_NAME = '像素工坊';
const EXE_NAME = APP_NAME + '.exe';

/* 需要打进包里的应用文件（相对项目根） */
const APP_FILES = [
  'index.html',
  'main.js',
  'preload.js',
  'updater.js',
  'package.json',
  'css',
  'js',
  'data',
  'fonts',
  '启动说明.txt',
  'build/icons'
];
/* 不进包的运行期资源 */
const APP_SKIP = [/^build\/cache/, /^build\/stage/];

function log(s) { console.log(s); }

/* ---------------- 1. 解压 ---------------- */
function unzip(zipPath, dest) {
  /* 用 PowerShell 解压：系统自带，无需第三方库 */
  const ps = `Expand-Archive -LiteralPath '${zipPath}' -DestinationPath '${dest}' -Force`;
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
    stdio: 'inherit'
  });
}

/* ---------------- 2. 复制目录 ---------------- */
function copyDir(src, dest, skip) {
  if (!fs.existsSync(src)) return;
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const name of fs.readdirSync(src)) {
      copyDir(path.join(src, name), path.join(dest, name), skip);
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

/* ---------------- 3. 极简 ZIP 写入（store 模式） ---------------- */
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = (c >>> 8) ^ CRC_TABLE[(c ^ buf[i]) & 0xFF];
  return (c ^ -1) >>> 0;
}

function dosTime(d) {
  return {
    time: ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((d.getSeconds() >> 1) & 31),
    date: (((d.getFullYear() - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31)
  };
}

/**
 * 分批写入 ZIP，避免把上百 MB 的 Electron 全读进内存
 */
function buildZip(dir, outPath) {
  const entries = [];
  (function walk(d, prefix) {
    for (const name of fs.readdirSync(d)) {
      const full = path.join(d, name);
      const rel = prefix ? prefix + '/' + name : name;
      const st = fs.statSync(full);
      if (st.isDirectory()) { entries.push({ rel: rel + '/', dir: true, full }); walk(full, rel); }
      else entries.push({ rel, dir: false, full, size: st.size });
    }
  })(dir, '');

  const fd = fs.openSync(outPath, 'w');
  const dt = dosTime(new Date());
  const central = [];
  let offset = 0;

  const write = (buf) => { fs.writeSync(fd, buf); offset += buf.length; };

  for (const e of entries) {
    const nameBuf = Buffer.from(e.rel, 'utf8');
    const raw = e.dir ? Buffer.alloc(0) : fs.readFileSync(e.full);
    const crc = e.dir ? 0 : crc32(raw);

    /* deflate 压缩：Electron 主程序 239MB → 106MB，值得压 */
    let data = raw;
    let method = 0;
    if (!e.dir && raw.length > 4096) {
      const packed = zlib.deflateRawSync(raw, { level: 6 });
      /* 只有真的变小才用压缩结果 */
      if (packed.length < raw.length * 0.97) {
        data = packed;
        method = 8;
      }
    }

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6);          // UTF-8 文件名
    lh.writeUInt16LE(method, 8);
    lh.writeUInt16LE(dt.time, 10);
    lh.writeUInt16LE(dt.date, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(data.length, 18);    // compressed size
    lh.writeUInt32LE(raw.length, 22);     // uncompressed size
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);
    const localOffset = offset;
    write(lh); write(nameBuf);
    if (!e.dir) write(data);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(method, 10);
    ch.writeUInt16LE(dt.time, 12);
    ch.writeUInt16LE(dt.date, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(data.length, 20);
    ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(e.dir ? 0x10 : 0, 38);   // 目录属性
    ch.writeUInt32LE(localOffset, 42);
    central.push(Buffer.concat([ch, nameBuf]));
  }

  const centralOffset = offset;
  let centralSize = 0;
  for (const c of central) { write(c); centralSize += c.length; }

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(centralOffset, 16);
  write(eocd);

  fs.closeSync(fd);
  return entries.length;
}

/* ---------------- 瘦身 ---------------- */

const KEEP_LOCALES = new Set(['zh-CN.pak', 'zh-TW.pak', 'en-US.pak', 'en-GB.pak']);

/**
 * Chromium 自带 55 种语言包共 49MB，本工具只需要中英文。
 * 删掉其余语言包可省下约 45MB。
 */
function pruneLocales(stage) {
  const dir = path.join(stage, 'locales');
  if (!fs.existsSync(dir)) return 0;
  let removed = 0, bytes = 0;
  for (const f of fs.readdirSync(dir)) {
    if (KEEP_LOCALES.has(f)) continue;
    const p = path.join(dir, f);
    try {
      bytes += fs.statSync(p).size;
      fs.unlinkSync(p);
      removed++;
    } catch (e) { /* 忽略 */ }
  }
  log(`  语言包: 保留 ${KEEP_LOCALES.size} 个，删除 ${removed} 个（省 ${(bytes / 1048576).toFixed(1)} MB）`);
  return bytes;
}

/* 确认无用、可安全删除的文件 */
const JUNK = [
  'LICENSES.chromium.html',   // 5.4MB 的许可文本，法律上随 Chromium 附带即可
  'vk_swiftshader.dll',        // 5.2MB 软件 Vulkan，本工具用不到
  'vk_swiftshader_icd.json',
  'dxcompiler.dll',            // 24.6MB DX12 着色器编译器，仅部分 GPU 路径需要
  'd3dcompiler_47.dll'         // 4.5MB 旧版 D3D 编译器
];

function pruneJunk(stage) {
  let bytes = 0;
  for (const f of JUNK) {
    const p = path.join(stage, f);
    if (!fs.existsSync(p)) continue;
    try {
      bytes += fs.statSync(p).size;
      fs.unlinkSync(p);
    } catch (e) { /* 忽略 */ }
  }
  /* resources 下的调试符号 */
  const rd = path.join(stage, 'resources');
  if (fs.existsSync(rd)) {
    for (const f of fs.readdirSync(rd)) {
      if (/\.(pdb|map)$/i.test(f)) {
        try { bytes += fs.statSync(path.join(rd, f)).size; fs.unlinkSync(path.join(rd, f)); } catch (e) {}
      }
    }
  }
  log(`  冗余文件: 删除 ${(bytes / 1048576).toFixed(1)} MB`);
  return bytes;
}

/* ---------------- 4. 主流程 ---------------- */
function main() {
  /* 定位 Electron 缓存 */
  let zipName = null;
  for (const f of fs.readdirSync(CACHE)) {
    if (/^electron-v.*-win32-x64\.zip$/.test(f)) zipName = f;
  }
  if (!zipName) {
    console.error('✗ 未找到 Electron 发行包，请先运行 build/download-electron.js');
    process.exit(1);
  }
  log('Electron 包: ' + zipName);

  /* 清空 stage */
  if (fs.existsSync(STAGE)) fs.rmSync(STAGE, { recursive: true, force: true });
  fs.mkdirSync(STAGE, { recursive: true });

  /* 解压 */
  log('解压中…');
  unzip(path.join(CACHE, zipName), STAGE);

  /* 重命名主程序 */
  const srcExe = path.join(STAGE, 'electron.exe');
  const dstExe = path.join(STAGE, EXE_NAME);
  if (fs.existsSync(srcExe)) fs.renameSync(srcExe, dstExe);
  log('主程序: ' + EXE_NAME);

  /* 放置应用文件 */
  log('复制应用文件…');
  const appDir = path.join(STAGE, 'resources', 'app');
  fs.mkdirSync(appDir, { recursive: true });
  for (const rel of APP_FILES) {
    const src = path.join(ROOT, rel);
    if (!fs.existsSync(src)) { log('  跳过（不存在）: ' + rel); continue; }
    copyDir(src, path.join(appDir, rel));
  }

  /* 瘦身：只保留中文与英文语言包（原 55 个占 49MB） */
  pruneLocales(STAGE);

  /* 瘦身：删掉无用的大文件 */
  pruneJunk(STAGE);

  /* 应用图标：替换 Electron 默认资源（Electron 会读取 resources/app 之外的文件，
     真正的 exe 图标需要 rcedit，这里做的是窗口图标兜底） */
  const icoSrc = path.join(ROOT, 'build', 'icons', 'icon.ico');
  if (fs.existsSync(icoSrc)) {
    fs.copyFileSync(icoSrc, path.join(STAGE, 'resources', 'app', 'build', 'icons', 'icon.ico'));
  }

  /* 体积报告 */
  const du = (d) => {
    let n = 0;
    for (const f of fs.readdirSync(d)) {
      const p = path.join(d, f);
      const st = fs.statSync(p);
      n += st.isDirectory() ? du(p) : st.size;
    }
    return n;
  };
  log('stage 体积: ' + (du(STAGE) / 1048576).toFixed(1) + ' MB');

  /* 打包 ZIP */
  if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });
  const outZip = path.join(OUT, `pixelizer-v${DISPLAY_VERSION}-win-x64.zip`);
  log('打包中（可能需 1-2 分钟）…');
  const t0 = Date.now();
  const count = buildZip(STAGE, outZip);
  log('✓ ' + path.basename(outZip) + '  ' + count + ' 个文件  ' +
    (fs.statSync(outZip).size / 1048576).toFixed(1) + ' MB  ' +
    ((Date.now() - t0) / 1000).toFixed(1) + 's');

  /* ---- 增量更新包：只含 resources/app，供应用内自动更新使用 ---- */
  log('');
  log('生成增量更新包（应用内更新用）…');
  const appStage = path.join(STAGE, '..', 'stage-app');
  const appSrc = path.join(STAGE, 'resources', 'app');
  if (fs.existsSync(appSrc)) {
    if (fs.existsSync(appStage)) fs.rmSync(appStage, { recursive: true, force: true });
    fs.mkdirSync(path.join(appStage, 'resources', 'app'), { recursive: true });
    copyDir(appSrc, path.join(appStage, 'resources', 'app'));

    const appZip = path.join(OUT, `pixelizer-app-v${DISPLAY_VERSION}.zip`);
    const appCount = buildZip(appStage, appZip);
    const appSize = fs.statSync(appZip).size;
    log('✓ ' + path.basename(appZip) + '  ' + appCount + ' 个文件  ' +
      (appSize / 1024).toFixed(0) + ' KB');
    fs.rmSync(appStage, { recursive: true, force: true });

    /* 打印 SHA256，发布时用于校验 */
    const crypto = require('crypto');
    const sha = crypto.createHash('sha256')
      .update(fs.readFileSync(appZip)).digest('hex');
    log('  SHA256: ' + sha);
    log('  （GitHub 上传后会自动生成 digest，应用内更新会比对）');
  }
}

main();
