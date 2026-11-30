/* ===========================================================
   preload.js — 通过 contextBridge 暴露白名单 API

   渲染进程拿不到 require / process / fs，
   只能调用这里显式列出的方法。
   =========================================================== */
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const api = {
  /* 是否运行在桌面版（网页版里没有这个对象） */
  isDesktop: true,

  /* 检查更新 */
  checkUpdate: (opts) => ipcRenderer.invoke('updater:check', opts || {}),

  /* 执行更新 */
  applyUpdate: (info) => ipcRenderer.invoke('updater:apply', info),

  /* 重启 */
  relaunch: () => ipcRenderer.invoke('updater:relaunch'),

  /* 环境信息 */
  appInfo: () => ipcRenderer.invoke('app:info'),

  /* 打开外链 */
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),

  /* 订阅下载进度 */
  onProgress: (cb) => {
    if (typeof cb !== 'function') return () => {};
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('updater:progress', handler);
    return () => ipcRenderer.removeListener('updater:progress', handler);
  }
};

contextBridge.exposeInMainWorld('PixelizerBridge', api);
