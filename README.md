# 像素工坊 Pixelizer

把图片批量转换成像素图的桌面级工具。**零依赖、纯本地、双击即用**。

> 不需要安装、不需要联网、不上传任何图片。所有计算在你的浏览器里完成。

**当前版本：v1.00** · [下载最新版](https://github.com/1517862878/-/releases/latest) · [更新日志](CHANGELOG.md)

## 快速开始

### 方式一：单文件版（推荐给普通用户）

下载 [`pixelizer-1.00.html`](https://github.com/1517862878/-/releases/latest)，
**双击打开即可**。就一个文件，可以随便拷到 U 盘或桌面。

### 方式二：源码版（推荐给想改代码的人）

```bash
git clone https://github.com/1517862878/-.git
```

然后双击 `index.html`。功能与单文件版完全一致。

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
| **像素网格** | 3 种尺寸模式（目标宽 / 每格源像素 / 固定宽高），宽高 8–512，可锁定比例 |
| **取样核** | 精确面积平均（抗摩尔纹、alpha 感知）/ 两遍减半 / 双线性 |
| **色彩调整** | 亮度、对比度、饱和度、色相、伽马、反相 |
| **调色板** | 自动提取（Median Cut + K-Means）、13 套复古调色板、灰阶、二值、不量化 |
| **颜色距离** | 加权 RGB（2,4,3）/ OKLab 感知空间 |
| **抖动** | Floyd–Steinberg、Atkinson、Burkes、Sierra、Stucki、Bayer 2×2/4×4/8×8，强度 0–100%，蛇形扫描 |
| **透明通道** | 二值硬边 / 保留 alpha / 合成背景色，阈值可调 |
| **导出** | 1–32× 最近邻放大、PNG / WebP / JPEG、文件名模板、ZIP 批量打包（UTF-8 中文名） |
| **预设** | 6 套内置风格 + 参数 JSON 导入导出 |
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
├─ index.html            唯一入口，双击运行
├─ build.py              构建单文件发行版
├─ 启动说明.txt          完整使用说明
├─ CHANGELOG.md          更新日志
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
│  └─ pixelizer-design.md  设计与实现方案
├─ dist/                 构建产物（单文件发行版）
└─ test/                 自测套件（226 项断言）
```

## 构建

源码是多文件工程（便于维护），发布时用 `build.py` 内联成单文件：

```bash
python build.py --version 1.00
# 输出 dist/pixelizer-1.00.html
```

单文件版与源码版共用同一套源码，功能完全一致。

## 测试

需要 Node.js。在项目根目录运行：

```bash
node test/logic.test.js          # CRC32 / 颜色空间 / 调色板 / 抖动 / ZIP      35 项
node test/canvas.test.js         # 重采样 / 黑边回归 / 最近邻 / 画布上限        27 项
node test/dom.contract.test.js   # DOM 契约 / 脚本顺序 / 参数配对               40 项
node test/ui.integration.test.js # 完整启动链路 + 导入 + 导出                  47 项
node test/edge.test.js           # 边界场景 / 文件名模板 / ZIP 上限             31 项
node test/contract.bitmap.test.js # 图像源契约（drawImage 类型检查）            16 项
node test/dist.test.js           # 单文件发行版完整性 + 真实执行                31 项
```

合计 **226 项**，当前全部通过。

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
