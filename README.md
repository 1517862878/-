# 像素工坊 Pixelizer

把图片批量转换成像素图的桌面级工具。**零依赖、纯本地、双击即用**。

> 不需要安装、不需要联网、不上传任何图片。所有计算在你的浏览器里完成。

**当前版本：v1.00** · [下载最新版](https://github.com/1517862878/-/releases/latest) · **[本次更新](ANNOUNCEMENT.md)** · [更新日志](CHANGELOG.md)

## 快速开始

### 方式一：桌面版（推荐，独立窗口）

下载 [`pixelizer-v1.0.0-win-x64.zip`](https://github.com/1517862878/-/releases/latest)，
解压后双击 **`像素工坊.exe`**。

- 独立窗口、独立图标，不依赖你的浏览器
- 自带 Chromium，不受浏览器版本与插件影响
- 内置菜单：打开图片 `Ctrl+O`、保存 `Ctrl+S`、批量导出 `Ctrl+Shift+S`
- 约 271 MB（含完整运行时），解压即用，无需安装

### 方式二：单文件版（最轻，双击即用）

下载 [`pixelizer-1.00.html`](https://github.com/1517862878/-/releases/latest)，
**双击打开即可**。就一个文件 129 KB，可以随便拷到 U 盘或桌面。

### 更新方式

- **桌面版**：顶栏点版本号 →「检查更新」→「立即更新」。
  只下载约 **220 KB** 应用代码，自动校验替换并重启，参数预设不受影响。
  详见 [docs/auto-update.md](docs/auto-update.md)
- **网页版**：刷新页面即最新；单文件版重新下载替换即可（仅 160 KB）。

---

### 方式三：源码版（推荐给想改代码的人）

```bash
git clone https://github.com/1517862878/-.git
```

然后双击 `index.html`，或 `npm start` 用 Electron 启动。

---

打开后：

1. 点「＋ 添加图片」，或直接把图片 / 整个文件夹**拖进左侧虚线框**
2. 左栏点选任意一张，中间立刻显示像素化结果
3. 右边「快速预设」点一个风格，或自己拖滑杆微调
4. 「保存当前」导出这一张，或「批量导出 ZIP」一次性打包全部

详见 [启动说明.txt](启动说明.txt)。

## 功能

| 模块 | 能力 |
| --- | --- |
| **批量处理** | 拖放多文件 / 整个文件夹，队列并发解码，进度可见可取消 |
| **像素网格** | 3 种尺寸模式（目标宽 / 每格源像素 / 固定宽高），**分辨率 4–2048 可调**，支持数字精确输入与快速档位 |
| **取样核** | 精确面积平均（抗摩尔纹、alpha 感知）/ 两遍减半 / 双线性 |
| **色彩调整** | 亮度、对比度、饱和度、色相、伽马、反相 |
| **调色板** | 自动提取（Median Cut + K-Means）、13 套复古调色板、灰阶、二值、不量化 |
| **颜色距离** | 加权 RGB（2,4,3）/ OKLab 感知空间 |
| **抖动** | Floyd–Steinberg、Atkinson、Burkes、Sierra、Stucki、Bayer 2×2/4×4/8×8，强度 0–100%，蛇形扫描 |
| **透明通道** | 二值硬边 / 保留 alpha / 合成背景色，阈值可调 |
| **导出** | 1–32× 最近邻放大、PNG / WebP / JPEG、文件名模板、ZIP 批量打包（UTF-8 中文名） |
| **预设** | 6 套内置风格 + 参数 JSON 导入导出 |
| **卡牌编辑** | 4 套内置武侠卡框模板（紫焰拱门 / 紫瞳圆环 / 藤蔓六角 / 幽蓝拱门），插画开口、2 个文字槽、3 个图标位可视化编辑；插画自适应镜框，图标位可填 -100~+100 创意数字；拖拽移动、滚轮缩放、区域调色、框选改色，1000×1500 PNG 导出 |
| **像素仓库** | 卡牌作品分 5 个板块收纳（角色 / 武器 / 法术 / 地表 / 英雄），支持改名、换板块、大图查看、下载；卡牌编辑可直接「从仓库选图」复用 |
| **实时预览** | 结果 / 分屏 / 原图三种视图，100%–800% 缩放，网格线叠加 |

## 技术要点

### 三级缓存管线（性能核心）

```
File ──decode──▶ ImageBitmap
       │
       ├─[A] resample（精确面积平均，含 alpha 预乘）──▶ GridRGBA
       │        缓存键 = 文件 + 网格尺寸 + 取样核        ← 唯一的重活
       │
       ├─[B] adjust ─ palette ─ dither ──▶ IndexedGrid
       │       缓存键 = A + 全部色彩/调色板/抖动参数      ← 拖动滑杆 <2ms
       │
       └─[C] nearest-neighbor upscale ──▶ Canvas ──toBlob──▶ 下载 / ZIP
```

B 级的输入永远是**网格**而非原图，因此量化成本与源图分辨率无关。64×64 网格下拖动任何滑杆都能保持 60fps 实时响应。

### 一些不那么显然的细节

- **半透明边缘不会发黑**：`getImageData` 返回 un-premultiplied 数据（透明像素 RGB=0），直接平均必出黑边。本实现先预乘 → 面积平均 → 反预乘。
- **大幅缩小不产生摩尔纹**：源图 > 4096px 时先两遍减半到安全尺寸，再做精确面积平均滑窗。
- **抖动误差不跨透明边界**：误差只扩散到不透明邻域，避免透明区边缘出现脏色。
- **强度 0% ≡ 无抖动**：逐像素一致，便于对比（有自动化断言覆盖）。
- **画布上限自动收敛**：超 16384 边长或 2^28 总像素时自动降低放大倍数并提示，不硬失败。
- **ZIP 中文名不乱码**：设置 UTF-8 标志位 `0x0800`，用真实 Python `zipfile` 验证过解压与编码。
- **EXIF 方向**：显式 `imageOrientation: 'from-image'`，竖拍手机照片不会被压扁。

### 为什么是 file:// 单页而不是 Electron

`file://` 下允许 `<script src>`、`Blob URL`、`input[type=file]`、`a[download]`、`canvas.toBlob` —— 足够做出完整的批处理工具。但有三条红线必须遵守（本仓库已全部规避，有测试守卫）：

1. 禁止 `type="module"` —— 改用经典 `<script defer src>` 显式排序
2. 禁止 `fetch()` / `XHR` —— 预设用 `FileReader`，图片用 `input.files`
3. 禁止相对路径 `<img>` 直接进 canvas —— 会污染画布，`getImageData` 抛 `SecurityError`。必须走 `File → createObjectURL → createImageBitmap`

## 项目结构

```
像素/
├─ index.html            网页版入口，双击运行
├─ main.js               Electron 主进程（桌面版）
├─ package.json          Electron 入口配置
├─ build.py              构建单文件网页版
├─ make_icon.py          生成应用图标
├─ 启动说明.txt          完整使用说明
├─ CHANGELOG.md          更新日志
├─ build/
│  ├─ download-electron.js  下载 Electron 发行包（自动选国内镜像）
│  ├─ package-win.js        打包 Windows 桌面版
│  └─ icons/icon.ico        应用图标（多尺寸）
├─ css/
│  └─ app.css            暗色主题三栏布局
├─ js/
│  ├─ boot.js            启动、事件编排、预览调度
│  ├─ util/              crc32 · color(OKLab) · format · debounce
│  ├─ io/                decode(EXIF) · download
│  ├─ core/              resample · adjust · palette · quantize
│  │                     dither · pipeline · upscale · exporter · zip
│  ├─ queue/             并发闸门 + 状态机
│  └─ ui/                params · list · dropzone · preview · actions
├─ data/
│  └─ palettes.js        13 套内置调色板色值
├─ docs/
│  ├─ pixelizer-design.md  设计与实现方案
│  └─ electron.md          Electron 打包说明
├─ dist/                 构建产物（网页版 / 桌面版）
└─ test/                 自测套件（267 项断言）
```

## 构建

### 网页版（单文件）

```bash
python build.py --version 1.00
# 输出 dist/pixelizer-1.00.html
```

### 桌面版（Electron）

```bash
node build/download-electron.js   # 下载运行时（约 151MB，自动走镜像）
python make_icon.py               # 生成图标
node build/package-win.js         # 打包
# 输出 dist/pixelizer-v1.0.0-win-x64.zip
```

桌面版内嵌 Electron + Chromium，解压即用。打包脚本已做瘦身：
只保留中英文语言包（省 46MB）、剔除调试符号与冗余 DLL（省 40MB）。
详见 [docs/electron.md](docs/electron.md)。

## 测试

需要 Node.js。在项目根目录运行：

```bash
node test/logic.test.js           # CRC32 / 颜色空间 / 调色板 / 抖动 / ZIP      35 项
node test/canvas.test.js          # 重采样 / 黑边回归 / 最近邻 / 画布上限        27 项
node test/dom.contract.test.js    # DOM 契约 / 脚本顺序 / 参数配对               40 项
node test/ui.integration.test.js  # 完整启动链路 + 导入 + 导出                  47 项
node test/edge.test.js            # 边界场景 / 文件名模板 / ZIP 上限             31 项
node test/contract.bitmap.test.js # 图像源契约（drawImage 类型检查）            16 项
node test/dist.test.js            # 单文件网页版完整性 + 真实执行                31 项
node test/electron.test.js        # 桌面版包内容 / 精简 / 安全性校验             40 项
```

合计 **267 项**，当前全部通过。

`test/canvas.test.js` 里的「黑边回归」测试带了一个**朴素平均对照组**——先证明错误实现确实会产生暗像素，再验证本实现没有，这样才有说服力。

`test/dist.test.js` 会真实执行构建产物里的每一段内联脚本，确认单文件版不是「能生成但跑不起来」。

`test/edge.test.js` 覆盖容易被忽略的边界：极端宽高比、调色板数量边界、抖动强度 0/100%、全透明与全不透明、ZIP 条目上限、文件名模板的全部变量与非法字符。

## 已知限制

1. 导出文件落在浏览器下载目录，网页无法指定任意保存路径；批量归类请用 ZIP
2. 单次导出上限约 16384 边长、2.68 亿总像素，超出自动降倍数
3. GIF 只取第一帧（不支持动图）
4. 环境无头浏览器被沙箱拦截，未做真实浏览器截图回归；Canvas 像素级行为建议本地实测

## 开发

用 VS Code 打开本文件夹即可。已内置 `.vscode/` 配置：

- 推荐扩展：Live Server、EditorConfig
- 任务：`Ctrl+Shift+B` 一键跑全部测试
- 调试：F5 启动 Chrome 并打开本项目（需 Debugger for Chrome）

项目零构建、零依赖。改完 `js/` 下的文件，刷新浏览器即生效。

## License

MIT
