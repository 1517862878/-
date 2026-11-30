# 发布与更新流程

本项目的更新公告只有一个数据源：**`data/releases.js`**。

改它一处，下面这些全部自动同步：

| 产物 | 用途 |
| --- | --- |
| 应用内「更新公告」弹窗 | 用户打开软件就能看到 |
| 顶栏版本号按钮 + 红点 | 有未读更新时提示 |
| `ANNOUNCEMENT.md` | 仓库首页可见的最新更新 |
| `CHANGELOG.md` | 完整更新日志 |
| `docs/announcements/v*.md` | 每版独立公告，可永久链接 |
| `docs/announcements/README.md` | 公告归档索引 |
| GitHub Release 正文 | 下载页的说明 |

---

## 发一个新版本（三步）

### 1. 改数据源

在 `data/releases.js` 的 `RELEASES` 数组**最前面**插入一条记录：

```js
{
  version: '1.01',              // 必须与 package.json 的 version 同步
  date: '2026-12-05',
  title: '一句话标题',            // 会显示在弹窗顶部
  items: [
    { type: 'new',     text: '新增了什么' },
    { type: 'improve', text: '优化了什么' },
    { type: 'fix',     text: '修复了什么' },
    { type: 'break',   text: '不兼容变更 / 需要用户注意的' }
  ]
}
```

同时更新顶部的版本号：

```js
PX.APP_VERSION = '1.01';
```

**字段说明**

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `version` | 是 | `x.yy` 格式，必须与 `PX.APP_VERSION`、`package.json` 一致 |
| `date` | 是 | `YYYY-MM-DD` |
| `title` | 否 | 弹窗标题，一句话概括这次更新 |
| `items[].type` | 是 | `new` / `improve` / `fix` / `break` |
| `items[].text` | 是 | 条目正文，可用 `<b>` 强调（Markdown 会自动转换） |
| `update` | 否 | 自定义「如何更新」说明；不填则用默认文案 |

### 2. 生成文档

```bash
python build/make_announcement.py
```

会重新生成 `ANNOUNCEMENT.md`、`CHANGELOG.md`、`docs/announcements/` 全部文件。

> ⚠️ `CHANGELOG.md` 现在是自动生成的，手改会被下次覆盖。要改内容请改 `data/releases.js`。

### 3. 构建并发布

```bash
# 网页版（版本号自动从 releases.js 读取）
python build.py

# 桌面版
node build/package-win.js

# 取出 Release 正文
python build/make_announcement.py --release > /tmp/release-notes.md

# 发布
gh release create v1.01 --title "像素工坊 Pixelizer v1.01" \
  --notes-file /tmp/release-notes.md --latest \
  dist/pixelizer-v1.01-win-x64.zip \
  dist/pixelizer-1.01.html \
  dist/pixelizer-v1.01-source.zip
```

---

## 用户如何更新

分三种情况，公告里都要说清楚：

| 用户情形 | 更新方式 |
| --- | --- |
| **网页版** | 用新的 `pixelizer-*.html` 替换旧文件，双击即可 |
| **桌面版** | 解压新 zip，覆盖原文件夹里的 `resources\app` 目录；或整个重新解压 |
| **全新用户** | 直接下载解压，双击 `像素工坊.exe` |

**参数预设不受影响** —— 用户之前导出的 JSON 参数文件在新版里照样能导入。
这点一定要在公告里说明，否则用户会担心配置丢失。

---

## 弹窗的显示逻辑

```
启动 → 读取 localStorage 里的已读版本
     ├─ 无记录            → 弹出（首次运行）
     ├─ 已读版本 < 当前版  → 弹出（升级了）
     └─ 已读版本 >= 当前版 → 不弹，仅顶栏红点消失
```

- 用户点「知道了」或在关闭前勾选「不再自动提示此版本」，都会记录已读
- 顶栏版本号按钮随时可手动打开查看历史
- `localStorage` 不可用时（隐私模式）退化为内存记录，不会崩溃，也不会反复弹同一版

---

## 文件清单

```
data/releases.js                     ← 唯一数据源，每次发版改这里
js/ui/announce.js                    ← 弹窗逻辑
build/make_announcement.py           ← 文档生成器
ANNOUNCEMENT.md                      ← 自动生成
CHANGELOG.md                         ← 自动生成
docs/announcements/                  ← 自动生成
test/announce.test.js                ← 51 项测试，校验数据源与生成文档一致
```

`test/announce.test.js` 会检查：

- 版本号格式、唯一性、倒序排列
- `APP_VERSION` 与 `RELEASES[0]` 一致
- 条目类型全部合法
- 弹窗真实渲染出全部变更条目
- 已读记录生效、旧版本已读会重新提示
- **生成的 Markdown 里确实包含数据源里的每一条**（防止改了数据忘了重新生成）
- 文档里没有残留 HTML 标签

最后一条很关键：如果只改了 `data/releases.js` 却忘了跑生成器，
测试会直接失败，不会让文档和软件脱节。
