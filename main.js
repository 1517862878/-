/* ===========================================================
   main.js — Electron 主进程
   承载像素工坊的桌面外壳。

   安全策略：
     · contextIsolation 开启、nodeIntegration 关闭 —— 渲染进程拿不到 Node
     · 页面通过 file:// 加载，与本工具原本的运行方式一致
     · 拦截外链，一律用系统浏览器打开，避免应用内被导航走
     · 单实例锁，重复启动时聚焦已有窗口
   =========================================================== */
'use strict';

const { app, BrowserWindow, Menu, shell, dialog, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

/* 单实例：第二次启动时聚焦已有窗口 */
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow = null;

/* 开发时可用 --dev 打开 DevTools */
const isDev = process.argv.includes('--dev');

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    title: '像素工坊 Pixelizer',
    backgroundColor: '#14161c',
    show: false,                    // 先隐藏，等 ready-to-show 再显示，避免白屏闪烁
    icon: path.join(__dirname, 'build', 'icons', 'icon.ico'),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      // 允许 file:// 页面访问本地同目录资源
      webSecurity: true
    }
  });

  /* 菜单栏：只保留必要项（文件 / 视图 / 帮助） */
  Menu.setApplicationMenu(buildMenu());

  mainWindow.loadFile(path.join(__dirname, 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    if (isDev) mainWindow.webContents.openDevTools({ mode: 'detach' });
  });

  /* 外链一律交给系统浏览器 */
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    /* 只允许停留在应用自身的 file:// 页面 */
    if (!url.startsWith('file://')) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    }
  });

  mainWindow.on('closed', () => { mainWindow = null; });
}

/* ---------------- 菜单 ---------------- */
function buildMenu() {
  const template = [
    {
      label: '文件',
      submenu: [
        {
          label: '打开图片…',
          accelerator: 'CmdOrCtrl+O',
          click: () => mainWindow && mainWindow.webContents.executeJavaScript(
            "document.getElementById('file-input') && document.getElementById('file-input').click()"
          )
        },
        {
          label: '打开文件夹…',
          accelerator: 'CmdOrCtrl+Shift+O',
          click: () => mainWindow && mainWindow.webContents.executeJavaScript(
            "document.getElementById('folder-input') && document.getElementById('folder-input').click()"
          )
        },
        { type: 'separator' },
        {
          label: '保存当前图片',
          accelerator: 'CmdOrCtrl+S',
          click: () => mainWindow && mainWindow.webContents.executeJavaScript(
            "window.PX && PX.actions && PX.actions.exportCurrent()"
          )
        },
        {
          label: '批量导出 ZIP',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => mainWindow && mainWindow.webContents.executeJavaScript(
            "window.PX && PX.actions && PX.actions.exportAll()"
          )
        },
        { type: 'separator' },
        { role: 'quit', label: '退出' }
      ]
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' }
      ]
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload', label: '重新加载' },
        { role: 'forceReload', label: '强制重新加载' },
        { type: 'separator' },
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全屏' },
        {
          label: '开发者工具',
          accelerator: 'F12',
          click: () => mainWindow && mainWindow.webContents.toggleDevTools()
        }
      ]
    },
    {
      label: '帮助',
      submenu: [
        {
          label: '使用说明',
          click: () => {
            const p = path.join(__dirname, '启动说明.txt');
            if (fs.existsSync(p)) shell.openPath(p);
          }
        },
        {
          label: 'GitHub 项目主页',
          click: () => shell.openExternal('https://github.com/1517862878/-')
        },
        { type: 'separator' },
        {
          label: '关于 像素工坊',
          click: () => {
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: '关于 像素工坊',
              message: '像素工坊 Pixelizer v' + app.getVersion(),
              detail:
                '批量图片转像素图工具\n\n' +
                '零依赖 · 纯本地处理 · 图片不上传\n' +
                'Electron ' + process.versions.electron +
                '  /  Chromium ' + process.versions.chrome + '\n\n' +
                'https://github.com/1517862878/-',
              buttons: ['好']
            });
          }
        }
      ]
    }
  ];
  return Menu.buildFromTemplate(template);
}

/* ---------------- 生命周期 ---------------- */

/* 禁止同一个应用开多个实例 */
app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  app.quit();
});

/* 安全：拒绝 webview 新建，拒绝权限请求（本工具不需要摄像头/麦克风等） */
app.on('web-contents-created', (e, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.session.setPermissionRequestHandler((wc, permission, callback) => {
    callback(false);
  });
});
