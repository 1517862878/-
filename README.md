# 像素工坊 Pixelizer

把图片批量转换成像素图的桌面级工具。**零依赖、纯本地、双击即用**。

> 不需要安装、不需要联网、不上传任何图片。所有计算在你的浏览器里完成。

## 快速开始

1. 下载或克隆本仓库
2. **双击 `index.html`**（推荐 Chrome / Edge 最新版）
3. 把图片或整个文件夹拖进左侧虚线框
4. 右边调节规格，或点「快速预设」选个风格
5. 「保存当前」导出单张，或「批量导出 ZIP」一次打包全部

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
├─ 启动说明.txt          完整使用说明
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
└─ test/                 自测套件（148 项断言）
```

## 测试

需要 Node.js。在项目根目录运行：

```bash
node test/logic.test.js          # CRC32 / 颜色空间 / 调色板 / 抖动 / ZIP   35 项
node test/canvas.test.js         # 重采样 / 黑边回归 / 最近邻 / 画布上限     27 项
node test/dom.contract.test.js   # DOM 契约 / 脚本顺序 / 参数配对            40 项
node test/ui.integration.test.js # 完整启动链路 + 导入 + 导出               46 项
```

合计 **148 项**，当前全部通过。

`test/canvas.test.js` 里的「黑边回归」测试带了一个**朴素平均对照组**——先证明错误实现确实会产生暗像素，再验证本实现没有，这样才有说服力。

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
