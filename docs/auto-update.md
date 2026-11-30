# 应用内更新说明

## 现在的更新方式

**桌面版**：软件里点一下就能更新，不用再下载 128MB 完整包。

顶栏点版本号 → 弹窗里点「检查更新」→ 有新版本就点「立即更新」

```
旧版 v1.00  →  新版 v1.01
              ↑ 只下载 ~220KB 应用代码
下载 → 校验 → 自动替换 → 重启完成
```

下载量从 **128MB 降到 220KB**，几秒钟完事，参数预设不受影响。

---

## 原理

只替换 `resources/app` 目录（应用代码），不动 Electron 运行时本身
（那 128MB 是 Chromium，更新时不需要重下）。

```
resources/
├─ 像素工坊.exe        ← 不动
├─ resources.pak       ← 不动
├─ icudtl.dat          ← 不动
└─ app/                ← 只替换这里（约 220KB）
   ├─ main.js
   ├─ updater.js
   ├─ index.html
   ├─ js/  css/  data/
   └─ ...
```

更新流程：

1. 调 GitHub API 取最新 Release
2. 找 `pixelizer-app-v*.zip` 增量包
3. 下载到系统临时目录
4. **SHA256 校验**，不匹配直接拒绝（防止装坏包）
5. 解压到临时目录，检查含 `main.js`
6. 旧 `app` 改名为 `app.bak-<时间戳>`
7. 新版复制进去
8. 提示重启

任何一步失败都会**自动回滚**到旧版本，不会让软件变成打不开的状态。

---

## 安全性

| 措施 | 说明 |
| --- | --- |
| SHA256 校验 | GitHub 上传时会自动生成 digest，下载后比对，不一致拒绝安装 |
| 备份 | 替换前保留 `app.bak-*`，失败或手动可回滚 |
| 只替换应用代码 | 不碰 exe、不碰 DLL，不会破坏运行时 |
| 结构校验 | 解压后必须找到 `main.js`，否则视为无效包 |
| 权限提示 | 装到 `C:\Program Files` 时若权限不足，会明确告诉你怎么办 |

`preload.js` 用 `contextBridge` 只暴露白名单方法，页面依然拿不到 Node / fs。
所有下载请求由主进程发起，渲染进程无法自行联网。

---

## 网页版怎么办

网页版没有安装过程，**刷新页面就是最新版**。

如果是从 GitHub 下载的单文件 `pixelizer-*.html`，那是静态文件，
需要重新下载替换 —— 但网页版本身只有 160KB，下载很快。

---

## 发版时的操作

打包脚本会自动产出增量包：

```bash
node build/package-win.js
```

输出：

```
✓ pixelizer-v1.0.0-win-x64.zip   71 个文件  127.9 MB
✓ pixelizer-app-v1.0.0.zip       55 个文件  220 KB
  SHA256: e8f462d3e8d32109c8a3d64cc0aa99c6aed91339771133f1bc32ea3dfcc24a95
```

发布时把**两个包都传上去**，应用内的自动更新才能找到增量包：

```bash
gh release create v1.01 --title "..." --notes-file dist/release-notes.md --latest \
  dist/pixelizer-app-v1.01.zip \
  dist/pixelizer-v1.01-win-x64.zip \
  dist/pixelizer-1.01.html \
  dist/pixelizer-v1.01-source.zip
```

> 增量包命名必须是 `pixelizer-app-v<版本>.zip`，更新器靠这个正则匹配。

如果某个版本没有传增量包，更新器会退回「引导用户去 Release 页面手动下载」，
不会报错卡住。

---

## 限制与排错

**装到了 Program Files，提示没权限？**

Windows 的 UAC 保护会阻止程序修改自身目录。解决办法：

- 把软件装到有写权限的位置（桌面、D 盘、`%LOCALAPPDATA%`）
- 或以管理员身份运行后再更新

**更新后打不开？**

删掉 `resources\app`，把 `resources\app.bak-<时间戳>` 改名为 `app` 即可恢复。
备份默认保留最近 1 份，更新成功后会更早的自动清掉。

**网络连不上 GitHub？**

更新会失败并提示网络错误，软件本身照常使用。可以手动下载完整包覆盖。

**检查更新一直转圈？**

GitHub API 对匿名请求有频率限制（每小时 60 次）。等一会儿再试，
或直接去 Release 页面下载。
