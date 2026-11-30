/* ===========================================================
   updater.js — 应用内更新（主进程）

   设计要点：
     · 只替换 resources/app 目录，不动 Electron 运行时本身
       → 下载量小（约 200KB 而非 128MB），速度快
     · 从 GitHub Release 拉取 app.zip 资产
     · 下载后校验 SHA256，不匹配直接拒绝
     · 解压到临时目录，先整体校验再原子替换
     · 替换前把旧 app 移到 app.bak，失败自动回滚
     · 需要管理员权限时给出明确提示，不静默失败

   为什么不用 electron-updater：
       它依赖 npm 安装，而本项目的构建环境没有 npm；
       且它面向完整安装包，这里只需要替换几百 KB 的应用代码。
   =========================================================== */
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const https = require('https');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const REPO = '1517862878/-';
const API = `https://api.github.com/repos/${REPO}/releases/latest`;
const APP_ASSET = /^pixelizer-app-v[\d.]+\.zip$/i;

/* ---------------- HTTP 工具 ---------------- */

function request(url, opts, redirects) {
  opts = opts || {};
  redirects = redirects === undefined ? 6 : redirects;

  return new Promise((resolve, reject) => {
    if (redirects < 0) return reject(new Error('重定向次数过多'));
    const mod = url.startsWith('https') ? https : require('http');
    const req = mod.get(url, {
      headers: Object.assign({
        'User-Agent': 'Pixelizer-Updater',
        'Accept': 'application/vnd.github+json'
      }, opts.headers || {})
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return resolve(request(new URL(res.headers.location, url).href, opts, redirects - 1));
      }
      resolve(res);
    });
    req.setTimeout(30000, () => req.destroy(new Error('网络超时')));
    req.on('error', reject);
  });
}

function readAll(res) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    res.on('data', (c) => {
      size += c.length;
      if (size > 8 * 1024 * 1024) {   // 应用包不会超过 8MB，防御异常响应
        res.destroy(new Error('响应体过大，已中止'));
        return;
      }
      chunks.push(c);
    });
    res.on('end', () => resolve(Buffer.concat(chunks)));
    res.on('error', reject);
  });
}

function getJSON(url) {
  return request(url, { headers: { Accept: 'application/vnd.github+json' } })
    .then((res) => {
      if (res.statusCode === 404) throw new Error('仓库或版本不存在');
      if (res.statusCode === 403) throw new Error('GitHub API 限流，请稍后再试');
      if (res.statusCode !== 200) throw new Error('HTTP ' + res.statusCode);
      return readAll(res);
    })
    .then((buf) => JSON.parse(buf.toString('utf8')));
}

/* ---------------- 版本比较 ---------------- */

function cmpVersion(a, b) {
  const pa = String(a || '0').split('.').map(Number);
  const pb = String(b || '0').split('.').map(Number);
  const n = Math.max(pa.length, pb.length);
  for (let i = 0; i < n; i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

/* ---------------- 检查更新 ---------------- */

/**
 * @param {object} opts { current: 当前版本号 }
 * @returns {Promise<object>}
 */
async function check(opts) {
  opts = opts || {};
  let current = opts.current;
  if (!current) {
    try {
      current = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version;
    } catch (e) { current = '0.0.0'; }
  }

  const rel = await getJSON(API);
  const tag = String(rel.tag_name || '').replace(/^v/, '');

  const result = {
    ok: true,
    current: current,
    latest: tag,
    hasUpdate: cmpVersion(tag, current) > 0,
    title: rel.name || '',
    body: rel.body || '',
    page: rel.html_url,
    publishedAt: rel.published_at,
    asset: null
  };

  /* 找应用包（只替换 resources/app，体积小） */
  const assets = rel.assets || [];
  let asset = assets.find((a) => APP_ASSET.test(a.name));
  /* 兼容：没有 app 专用包时退回完整包说明，但不自动下载 */
  if (!asset) {
    result.manualOnly = true;
    result.fullAsset = assets.find((a) => /-win-x64\.zip$/i.test(a.name)) || null;
    return result;
  }

  result.asset = {
    name: asset.name,
    size: asset.size,
    url: asset.browser_download_url,
    digest: asset.digest || ''       // 形如 sha256:xxxx
  };
  return result;
}

/* ---------------- 下载 ---------------- */

function download(url, dest, onProgress) {
  return new Promise((resolve, reject) => {
    const start = Date.now();

    const go = (u, redirects) => {
      if (redirects < 0) return reject(new Error('重定向过多'));
      const mod = u.startsWith('https') ? https : require('http');
      const req = mod.get(u, { headers: { 'User-Agent': 'Pixelizer-Updater' } }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          return go(new URL(res.headers.location, u).href, redirects - 1);
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error('下载失败 HTTP ' + res.statusCode));
        }

        const total = parseInt(res.headers['content-length'] || '0', 10);
        let got = 0;
        let lastTick = 0;

        const ws = fs.createWriteStream(dest);
        res.on('data', (c) => {
          got += c.length;
          const now = Date.now();
          if (onProgress && now - lastTick > 120) {
            lastTick = now;
            const sec = Math.max(0.001, (now - start) / 1000);
            onProgress({
              phase: 'download',
              received: got,
              total: total,
              percent: total ? Math.min(100, Math.round(got / total * 100)) : 0,
              speed: Math.round(got / sec)
            });
          }
        });
        res.pipe(ws);
        ws.on('finish', () => ws.close(() => resolve(got)));
        ws.on('error', reject);
        res.on('error', reject);
      });
      req.setTimeout(60000, () => req.destroy(new Error('下载超时')));
      req.on('error', reject);
    };

    go(url, 6);
  });
}

/* ---------------- 解压（用系统 tar，Win10+ 自带） ---------------- */

function extract(zipPath, destDir) {
  if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });
  try {
    execFileSync('tar', ['-xf', zipPath, '-C', destDir], {
      stdio: 'pipe',
      timeout: 120000
    });
  } catch (e) {
    throw new Error('解压失败：' + (e.stderr ? e.stderr.toString().slice(0, 200) : e.message));
  }
}

/* ---------------- 递归复制 / 删除 ---------------- */

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    const s = path.join(src, name);
    const d = path.join(dest, name);
    const st = fs.statSync(s);
    if (st.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function rmrf(p) {
  if (!fs.existsSync(p)) return;
  fs.rmSync(p, { recursive: true, force: true });
}

/* ---------------- 应用更新 ---------------- */

/**
 * @param {object} info check() 返回的 result
 * @param {function} onProgress
 */
async function apply(info, onProgress) {
  if (!info || !info.asset) {
    throw new Error('没有可用的更新包');
  }

  const appDir = __dirname;                                  // resources/app
  const parent = path.dirname(appDir);                       // resources
  const stamp = Date.now();
  const tmpDir = path.join(os.tmpdir(), 'pixelizer-update-' + stamp);
  const zipPath = path.join(tmpDir, 'app.zip');

  try {
    fs.mkdirSync(tmpDir, { recursive: true });

    /* 1. 下载 */
    if (onProgress) onProgress({ phase: 'download', percent: 0, received: 0, total: info.asset.size });
    await download(info.asset.url, zipPath, onProgress);

    /* 2. 校验 SHA256 */
    if (onProgress) onProgress({ phase: 'verify', percent: 0 });
    const buf = fs.readFileSync(zipPath);
    const sha = crypto.createHash('sha256').update(buf).digest('hex');
    const expected = String(info.asset.digest || '').replace(/^sha256:/i, '').toLowerCase();
    if (expected && sha !== expected) {
      throw new Error('校验失败：文件可能损坏或被篡改（SHA256 不匹配）');
    }
    if (onProgress) onProgress({ phase: 'verify', percent: 100, sha });

    /* 3. 解压到临时目录，检查结构 */
    if (onProgress) onProgress({ phase: 'extract', percent: 0 });
    const stageDir = path.join(tmpDir, 'stage');
    extract(zipPath, stageDir);

    /* 包里可能是 resources/app/... 也可能直接是 app 内容，两种都支持 */
    let newApp = path.join(stageDir, 'resources', 'app');
    if (!fs.existsSync(newApp)) {
      newApp = path.join(stageDir, 'app');
    }
    if (!fs.existsSync(newApp)) {
      /* 兜底：找第一个含 main.js 的目录 */
      const found = findAppDir(stageDir);
      if (found) newApp = found;
    }
    if (!fs.existsSync(newApp) || !fs.existsSync(path.join(newApp, 'main.js'))) {
      throw new Error('更新包结构不正确（找不到 main.js）');
    }

    /* 4. 备份旧版并原子替换 */
    if (onProgress) onProgress({ phase: 'install', percent: 0 });
    const bakDir = path.join(parent, 'app.bak-' + stamp);
    let moved = false;

    try {
      fs.renameSync(appDir, bakDir);
      moved = true;
      copyDir(newApp, appDir);
    } catch (err) {
      /* 回滚 */
      if (moved) {
        try {
          rmrf(appDir);
          fs.renameSync(bakDir, appDir);
        } catch (e2) { /* 回滚也失败，只能报错 */ }
      }
      const msg = String(err && err.message || err);
      if (/EPERM|EACCES|EBUSY|access denied|permission/i.test(msg)) {
        throw new Error(
          '没有写入权限，无法自动更新。\n\n' +
          '解决办法：把「像素工坊」安装到你有权限的目录（例如桌面或 D 盘），' +
          '或者以管理员身份运行后再更新。\n\n' +
          '原始错误：' + msg
        );
      }
      throw err;
    }

    /* 5. 成功：保留一份最近的备份，清掉更早的 */
    cleanupBackups(parent, 1);

    if (onProgress) onProgress({ phase: 'done', percent: 100 });

    return {
      ok: true,
      version: info.latest,
      backup: bakDir,
      restartRequired: true
    };
  } finally {
    /* 清理临时目录（备份目录不在这里，保留） */
    try { rmrf(path.join(tmpDir, 'stage')); } catch (e) {}
    setTimeout(() => { try { rmrf(tmpDir); } catch (e) {} }, 1500);
  }
}

function findAppDir(root) {
  const stack = [root];
  let guard = 0;
  while (stack.length && guard++ < 500) {
    const cur = stack.shift();
    let entries;
    try { entries = fs.readdirSync(cur, { withFileTypes: true }); } catch (e) { continue; }
    if (fs.existsSync(path.join(cur, 'main.js'))) return cur;
    for (const e of entries) {
      if (e.isDirectory()) stack.push(path.join(cur, e.name));
    }
  }
  return null;
}

function cleanupBackups(parent, keep) {
  try {
    const baks = fs.readdirSync(parent)
      .filter((n) => n.startsWith('app.bak-'))
      .sort()
      .reverse();
    for (let i = keep; i < baks.length; i++) {
      rmrf(path.join(parent, baks[i]));
    }
  } catch (e) { /* 忽略 */ }
}

/** 回滚到最近一次备份 */
function rollback() {
  const parent = path.dirname(__dirname);
  const appDir = __dirname;
  try {
    const baks = fs.readdirSync(parent)
      .filter((n) => n.startsWith('app.bak-'))
      .sort()
      .reverse();
    if (!baks.length) return { ok: false, error: '没有可用的备份' };
    const bak = path.join(parent, baks[0]);
    const cur = path.join(parent, 'app.broken-' + Date.now());
    fs.renameSync(appDir, cur);
    copyDir(bak, appDir);
    return { ok: true, restored: baks[0] };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
}

module.exports = { check, apply, rollback, cmpVersion, REPO };
