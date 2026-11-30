const https = require('https');
const fs = require('fs');
const path = require('path');

const VERSION = process.env.ELECTRON_VERSION || 'v45.5.0';
const OUT = path.join(__dirname, 'cache', `electron-${VERSION}-win32-x64.zip`);
const MIRRORS = [
  `https://registry.npmmirror.com/-/binary/electron/${VERSION}/electron-${VERSION}-win32-x64.zip`,
  `https://github.com/electron/electron/releases/download/${VERSION}/electron-${VERSION}-win32-x64.zip`,
];

if (fs.existsSync(OUT) && fs.statSync(OUT).size > 100 * 1024 * 1024) {
  console.log('已存在，跳过:', OUT, (fs.statSync(OUT).size / 1048576).toFixed(0) + 'MB');
  process.exit(0);
}

function download(url, dest, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 8) return reject(new Error('重定向过多'));
    const mod = url.startsWith('https') ? https : require('http');
    const req = mod.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return resolve(download(new URL(res.headers.location, url).href, dest, redirects + 1));
      }
      if (res.statusCode !== 200) {
        return reject(new Error('HTTP ' + res.statusCode));
      }
      const total = parseInt(res.headers['content-length'] || '0', 10);
      let got = 0, last = Date.now();
      const ws = fs.createWriteStream(dest);
      res.on('data', (c) => {
        got += c.length;
        if (Date.now() - last > 3000) {
          last = Date.now();
          console.log(`  ${(got / 1048576).toFixed(1)}/${(total / 1048576).toFixed(0)}MB  ` +
            `${(got / 1048576 / ((Date.now() - start) / 1000)).toFixed(1)} MB/s`);
        }
      });
      res.pipe(ws);
      const start = Date.now();
      ws.on('finish', () => ws.close(() => resolve(got)));
      ws.on('error', reject);
      res.on('error', reject);
    });
    req.setTimeout(120000, () => { req.destroy(new Error('超时')); });
    req.on('error', reject);
  });
}

(async () => {
  for (const url of MIRRORS) {
    console.log('尝试:', url.split('/')[2]);
    try {
      const n = await download(url, OUT);
      console.log('✓ 下载完成', (n / 1048576).toFixed(1) + 'MB');
      process.exit(0);
    } catch (e) {
      console.log('  失败:', e.message);
      if (fs.existsSync(OUT)) fs.unlinkSync(OUT);
    }
  }
  console.log('全部镜像失败');
  process.exit(1);
})();
