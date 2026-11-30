# Electron 桌面版

像素工坊提供两种分发形态，功能完全一致：

| 形态 | 文件 | 体积 | 适用 |
| --- | --- | --- | --- |
| **网页版** | `dist/pixelizer-1.00.html` | 129 KB | 双击即用，无需安装，跨平台 |
| **桌面版** | `dist/pixelizer-v1.0.0-win-x64.zip` | ~90 MB | 解压即用，独立窗口、独立图标、有开始菜单 |

桌面版内嵌 Electron 与 Chromium，**不依赖用户机器的浏览器**，也不会因为浏览器版本差异出现兼容问题。

---

## 构建

### 前置

- Node.js 18+
- 无需 npm / npx —— 本工程刻意避开它们，直接操作 Electron 官方发行包

### 步骤

```bash
# 1. 下载 Electron 发行包（约 151 MB，会自动走国内镜像）
node build/download-electron.js

# 2. 生成图标（可选，已有 build/icons/icon.ico 时跳过）
python make_icon.py

# 3. 打包
node build/package-win.js
```

产物：`dist/pixelizer-v1.0.0-win-x64.zip`

解压后双击 `像素工坊.exe` 即可运行。

---

## 为什么不用 electron-builder

这台开发机没有 npm/npx，`electron-packager` 和 `electron-builder` 都装不上。
所以 `build/package-win.js` 直接做三件事：

1. 解压 Electron 官方 `win32-x64.zip`
2. 把 `main.js` / `index.html` / `js` / `css` / `data` 放进 `resources/app/`
3. 用 store-only ZIP 打包（自己实现，UTF-8 文件名）

代价是拿不到 NSIS 安装程序（开始菜单项、卸载器）。需要的话在有 npm 的环境里
改用 `electron-builder --win nsis` 即可，`package.json` 已经按它的约定写好。

---

## 安全设置

`main.js` 采用了 Electron 官方推荐的收紧配置：

- `contextIsolation: true` —— 渲染进程与预加载脚本隔离
- `nodeIntegration: false` —— 页面拿不到 Node API
- `setWindowOpenHandler` —— 所有 `window.open` 被拦截，外链交给系统浏览器
- `will-navigate` —— 禁止导航到应用外的地址
- `setPermissionRequestHandler` —— 拒绝摄像头/麦克风/定位等全部权限请求
- `requestSingleInstanceLock` —— 重复启动时聚焦已有窗口，不开第二个进程

页面仍然是纯 `file://` 加载，与网页版行为完全一致，图片不离开本机。

---

## 目录

```
main.js                  主进程：窗口、菜单、安全策略
package.json             Electron 入口配置
build/
├─ download-electron.js  下载 Electron 发行包（带镜像回退）
├─ package-win.js        打包脚本
├─ icons/icon.ico        应用图标（多尺寸）
└─ cache/                下载缓存，不进版本库
make_icon.py             用 Pillow 生成图标（4 倍超采样）
dist/                    发行产物
```

---

## 已知限制

**开发环境无法实测 GUI。** 当前构建环境是无桌面会话（连 `notepad` 都会被立即终止），
任何窗口程序都无法存活。因此桌面版完成了：静态打包、资源完整性校验、应用文件落位检查，
但**没有在真实桌面上点过一遍**。

首次发布后请手动验证：

1. 解压后双击 `像素工坊.exe` 能打开窗口
2. 拖入图片能正常像素化
3. 导出 PNG 能落到下载目录
4. 菜单「帮助 → 关于」版本号正确

有问题请提 issue 并附上 `%APPDATA%\像素工坊\logs` 下的日志。
