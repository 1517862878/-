/* ===========================================================
   sw.js — Service Worker（仅 http/https 生效）

   策略：预缓存全部静态资源，离线直接命中缓存。
   更新时用版本号做缓存键，新版本会自动清理旧缓存。
   =========================================================== */
'use strict';

const CACHE = 'pixelizer-v3.60';

const ASSETS = [
  './',
  './index.html',
  './css/app.css',
  './data/palettes.js',
  './data/releases.js',
  './data/cards.js',
  './data/card-art.js',
  './js/util/crc32.js',
  './js/util/color.js',
  './js/util/format.js',
  './js/util/debounce.js',
  './js/io/decode.js',
  './js/io/download.js',
  './js/core/resample.js',
  './js/core/adjust.js',
  './js/core/palette.js',
  './js/core/quantize.js',
  './js/core/dither.js',
  './js/core/editor.js',
  './js/core/transform.js',
  './js/core/filters.js',
  './js/core/textout.js',
  './js/core/pipeline.js',
  './js/core/upscale.js',
  './js/core/exporter.js',
  './js/core/zip.js',
  './js/queue/queue.js',
  './js/ui/params.js',
  './js/ui/list.js',
  './js/ui/dropzone.js',
  './js/ui/preview.js',
  './js/ui/editor-ui.js',
  './js/ui/transform-ui.js',
  './js/ui/layers-ui.js',
  './js/ui/onion.js',
  './js/ui/actions.js',
  './js/ui/updater-ui.js',
  './js/ui/announce.js',
  './js/ui/onboarding.js',
  './js/ui/card-studio.js',
  './js/ui/vault.js',
  './js/pwa.js',
  './js/boot.js',
  './fonts/pixel-12px.woff2',
  './fonts/pixel-10px.woff2',
  './manifest.json'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => {
      /* 单个资源失败不应让整个安装失败 */
      return Promise.all(ASSETS.map((u) =>
        c.add(u).catch(() => null)
      ));
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  /* 不拦截跨域（例如 GitHub API） */
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  e.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        /* 只缓存成功的同源响应 */
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => null);
        }
        return res;
      }).catch(() => caches.match('./index.html'));
    })
  );
});
