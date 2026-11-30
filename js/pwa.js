/* ===========================================================
   js/pwa.js — 离线可用（PWA）

   注意：file:// 下 Service Worker 不可用。
   本文件只在通过 http(s) 打开时生效（例如 GitHub Pages），
   file:// 双击打开时静默跳过，不影响任何功能。
   =========================================================== */
(function () {
  'use strict';

  if (typeof window === 'undefined') return;
  /* 非浏览器环境（如测试垫片）直接跳过，不能抛错 */
  if (typeof location === 'undefined' || !location) return;

  var isFile = location.protocol === 'file:';
  if (isFile) return;                       // file:// 下无 SW，正常跳过
  if (!('serviceWorker' in navigator)) return;

  window.addEventListener('load', function () {
    navigator.serviceWorker.register('sw.js', { scope: './' }).then(function (reg) {
      console.log('[PWA] Service Worker 已注册', reg.scope);
    }).catch(function (err) {
      console.warn('[PWA] 注册失败（不影响使用）', err.message);
    });
  });
})();
