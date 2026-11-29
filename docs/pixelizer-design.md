# 批量图片转像素图（Pixelizer）— 设计与实现方案

> 目标环境：Windows，双击即可运行的纯前端单页应用（file:// 直接打开，零依赖、离线）。
> 核心约束：多文件拆分时必须使用**经典 `<script src>`**，禁止 `type="module"` / `fetch` / `XHR`；
> 所有图片数据必须来自 `File` → `Blob URL`，**禁止** `<img src="本地相对路径.jpg">`（会污染 canvas，`getImageData` 抛 SecurityError）。

---

## 1. 架构与模块拆分

### 1.1 方案选型结论

| 方案 | 结论 |
| --- | --- |
| 纯前端单页（HTML+CSS+JS+Canvas） | ✅ 采用。零安装、可离线、图片不出本机、`file://` 双击即开 |
| Electron / Tauri 打包 exe | 仅当需要 >1.6 亿像素级批处理或需要"拖文件夹即导出到同目录"时再考虑 |
| Python + Pillow 脚本 | 作为后备校验工具（本机有 Python 3.13）可用于生成测试图 / 批量回归，不作主入口 |

关键可行性判据（决定架构，不可动摇）：
- `file://` 下**允许** `<script src>`、`<link rel=stylesheet>`、`<img>`、`<input type=file>`、`Blob URL`、`a[download]`、`canvas.toBlob`。
- `file://` 下**禁止**：`type="module"`（CORS/origin=null）、`fetch()`/`XHR`、`new Worker('相对路径')`（可用 Blob URL 绕过）、Service Worker。
=> 因此：多文件工程用**经典脚本 + 显式调用顺序**或 `defer`，全局命名空间 `window.PX`；不引入打包器。

### 1.2 分层与模块

```
┌ UI 层 ─────────────────────────────────────────────┐
│ ui/dropzone  导入（选择/拖放/拖文件夹）              │
│ ui/list      任务列表：缩略图/状态/进度/重试/移除    │
│ ui/params    参数面板（分组折叠 + 预设）             │
│ ui/preview   预览：原图/结果 分屏、像素化 CSS 放大   │
│ ui/actions   单张保存 / 全部导出 ZIP / 导出参数 JSON │
└───────────────┬────────────────────────────────────┘
                │ 只依赖 PX.core 的纯函数 + PX.Queue
┌ 领域层 ───────┴────────────────────────────────────┐
│ core/decode      File → ImageBitmap（EXIF 定向）    │
│ core/resample    原图 → 网格 RGBA（精确面积平均）    │  ← Level A（昂贵，缓存）
│ core/adjust      亮度/对比度/饱和度/色相/伽马        │
│ core/palette     内置调色板 / median-cut / k-means   │
│ core/quantize    最近色映射（加权 RGB / OKLab）      │  ← Level B（便宜，实时）
│ core/dither      FS/Atkinson/Burkes/Sierra/Bayer     │
│ core/pixelize    Pipeline 编排 + 两级缓存            │
│ core/upscale     最近邻放大 + 网格线                 │  ← Level C（极便宜）
│ core/exporter    PNG/JPEG/WebP 编码 + 下载           │
│ core/zip         store-only ZIP 写入（CRC32）        │
└───────────────┬────────────────────────────────────┘
┌ 基础设施 ──────┴────────────────────────────────────┐
│ io/filereader  分片读取、内存回收（revokeObjectURL）  │
│ queue/queue    并发闸门 + 状态机 + 取消              │
│ util/*         CRC32、颜色转换、命名清洗、防抖        │
│ state/store    参数 + 预设（localStorage 可选）       │
└─────────────────────────────────────────────────────┘
```

### 1.3 三级缓存管线（性能核心）

```
File ──decode──▶ ImageBitmap
       │
       ├─[A] resample（精确面积平均，含 alpha 预乘）──▶ GridRGBA (W×H, Float32/Uint8)
       │        缓存键 = hash(file) + W + H + 取样模式          ← 仅网格尺寸变化时重算
       │
       ├─[B] adjust ─ palette ─ dither ──▶ IndexedGrid (W×H, Uint8 索引 + alpha)
       │       缓存键 = A + 全部色彩/调色板/抖动参数            ← 拖动滑杆时重算（µs~ms）
       │
       └─[C] upscale(n×) + 网格线 ──▶ 导出 Canvas ──toBlob──▶ 下载/ZIP
                预览走同一份 IndexedGrid，用 CSS image-rendering:pixelated
```

设计收益：
- 拖动"颜色数""抖动强度"滑杆时只跑 B/C，64×64 网格 = 4096 像素，**<2ms**，可 60fps 实时。
- B 的输入永远是网格而非原图 → 量化/抖动的计算量与源图尺寸**无关**。
- 批处理时 A 是唯一的重活，浏览器 `drawImage` 走原生 SIMD，比 JS 逐像素快一个数量级。

### 1.4 批处理队列

- 状态机：`queued → decoding → resampling → done | error | canceled`。
- 并发闸门：默认 2（可 1–4）。解码用 `createImageBitmap`，其内部异步；用 `Promise` 排队。
- 每个任务保留：`File`、缩略图 dataURL（128px）、A 级缓存（可 LRU 淘汰）、结果 Blob（导出后立即释放）。
- 主线程不阻塞：单任务内分片让出（`await new Promise(r=>setTimeout(r,0))`）在"批量导出"循环中每张之间执行，保证进度条能刷新、UI 不假死。
- 内存上限：A 级缓存 LRU 上限 50 张（每张 1024×1024 RGBA ≈ 4MB，50 张 ≈ 200MB，可调）。
- 取消：`AbortController` 语义的手写 flag；取消后释放 Blob URL 与 ImageBitmap（`bitmap.close()`）。

---

## 2. 可调节规格 — 完整参数清单

> 括号内为「默认值 / 取值范围」。所有参数可整体存为预设（JSON 导出/导入），便于复用。

### A. 输入
| 参数 | 默认 / 范围 | 说明 |
| --- | --- | --- |
| 导入方式 | 文件选择、拖放、拖入文件夹 | `webkitdirectory` 只在 file:// 可用作选择器，不发生网络请求 |
| 支持格式 | PNG/JPEG/WebP/GIF(首帧)/BMP/AVIF | 以浏览器 `createImageBitmap` 能力为准 |
| 解码并发 | 2 / 1–4 | 过高反而争抢内存带宽 |
| 超大图预降采样 | 开 | 源图任一边 > 8192 时先缩到 8192 再进 A 级 |

### B. 像素网格（决定"像素块大小"）
| 参数 | 默认 / 范围 | 说明 |
| --- | --- | --- |
| 尺寸模式 | `目标宽度` / `格子像素` / `固定宽高` | 三选一，决定 W、H 的推导方式 |
| 目标像素宽 W | 64 / 8–1024 | 输出网格宽（像素块列数） |
| 目标像素高 H | 自动 / 8–1024 | 锁定宽高比时 H = round(W × srcH/srcW) |
| 锁定宽高比 | 开 | 关闭时允许非等比，产生"非方形像素块" |
| 每格源像素 | 自动 / 1–64 | 模式二：格子边长=源图 n px，W=ceil(srcW/n) |
| 取样核 | 面积平均(精确) / 双线性 / 两遍高质量 / 最近邻取样 | 默认面积平均，抗摩尔纹 |
| 边缘取整 | 向下取整 / 四舍五入 | 避免 H 反向计算时多出 1 行 |

### C. 色彩调整（在网格上执行，顺序固定：亮度→对比度→饱和度→色相→伽马）
| 参数 | 默认 / 范围 |
| --- | --- |
| 亮度 | 0 / −100…+100 |
| 对比度 | 0 / −100…+100 |
| 饱和度 | 100 / 0…200 |
| 色相 | 0 / −180…+180 |
| 伽马 | 1.00 / 0.20…3.00 |
| 反相 | 关 |
| 阈值二值化 | 关 / 阈值 0–255（与调色板二值模式可叠加） |

### D. 调色板与量化
| 参数 | 默认 / 范围 | 说明 |
| --- | --- | --- |
| 调色板模式 | 预设 / 自动提取 / 灰阶 N 级 / 二值 / 无(保留原色) | |
| 颜色数 | 16 / 2–256 | 对预设=裁剪到前 N 色；对提取=k 值 |
| 内置调色板 | Game Boy 4、PICO-8 16、Sweetie 16、DB16、DB32、NES 55、CGA 16、C64 16、ZX Spectrum 15、Apple II 16、1-bit 黑白、Sepia 4 | 每个给出色值数组与来源说明 |
| 自动提取算法 | Median Cut / K-Means(迭代 5) | 在网格像素上跑，成本极低 |
| 距离度量 | 加权 RGB(2,4,3) / 欧氏 / OKLab | OKLab 更贴合感知，色阶更均匀 |
| 量化查找表 | 开（5-5-5 位 32768 项缓存） | 大调色板时提速 5–10× |
| 保留原色像素（保护色） | 关（可选：按 alpha 或指定色键保护） | |

### E. 抖动
| 参数 | 默认 / 范围 |
| --- | --- |
| 算法 | 无 / Floyd–Steinberg / Atkinson / Burkes / Sierra3 / Stucki / Bayer 2×2、4×4、8×8 |
| 强度 | 60% / 0–100% |
| 蛇形扫描 | 开 |
| 误差钳制（clamp） | 开 |
| 误差表缩放 | 随强度线性缩放 |

### F. 透明通道
| 参数 | 默认 / 范围 | 说明 |
| --- | --- | --- |
| alpha 阈值 | 128 / 0–255 | 低于阈值判为透明 |
| 透明处理 | 二值硬边 / 保留 alpha / 合成到背景色 | |
| 背景色 | 透明 / 任意色 | 合成模式下生效 |
| alpha 加权取色 | 开（不可关，仅作说明） | 防止半透明边缘产生黑边/彩边 |
| 抖动跨透明边界 | 关 | 误差不向透明像素扩散 |

### G. 放大导出
| 参数 | 默认 / 范围 | 说明 |
| --- | --- | --- |
| 放大倍数 n | 8 / 1–32 | 受画布上限自动收敛：n ≤ floor(16384 / max(W,H)) |
| 插值 | 最近邻（锁定） | 其他插值会毁掉像素画 |
| 网格线 | 仅预览 / 导出也画 / 关闭 | 导出画线会污染像素纯度，默认不画 |
| 网格线颜色 | #808080 / 任意 | |
| 网格线不透明度 | 30% / 0–100% | |
| 网格线线宽 | 1px（放大后 1 设备像素） | 画在格右/下边界 |
| 导出格式 | PNG（默认）/ WebP(无损) / JPEG(q90，不支持透明) / ZIP 打包 | |
| 文件名模板 | `{name}_{W}x{H}.png` | 冲突自动加 `-2`，Windows 保留名清洗 |
| 批量导出 | ZIP（store 不压缩），或逐个触发下载（间隔 150ms 防止被浏览器拦） | |

### H. 预览
| 参数 | 默认 / 范围 |
| --- | --- |
| 预览缩放 | 适应窗口 / 100% / 200% / 400% / 800% |
| 渲染方式 | `image-rendering: pixelated`（CSS 放大，非 canvas 放大） |
| 对比模式 | 仅结果 / 分屏 / 洋葱皮滑块 / 原图 |
| 预览防抖 | 120ms |

### I. 工程/性能
| 参数 | 默认 / 范围 |
| --- | --- |
| 批处理并发 | 2 / 1–4 |
| A 级缓存 LRU | 50 张 / 0–200 |
| 单任务超时 | 60s |
| 参数预设 | 内置 4 套（GameBoy 风、NES 风、16 色写实、1-bit 线稿）+ 用户自定义保存 |

---

## 3. 关键技术要点与坑

### 3.1 file:// 的三条红线
1. **禁止 ES Module**：`<script type="module">` 在 file:// 会被当作跨域拒绝。用 `<script defer src="js/xx.js">` 按依赖顺序排列。
2. **禁止 fetch/XHR**：不能用 fetch 读本地 JSON 预设或图片。预设用 `<input type=file>` + `FileReader`/`file.text()`；图片用 `input.files` / `DataTransfer`。
3. **禁止相对路径 `<img>` 直接进 canvas**：Chrome 把每个 file:// 文档视为 opaque origin，`<img src="a.jpg">` 绘到 canvas 会 **taint**，`getImageData` 抛 `SecurityError`。**必须**走 `File → URL.createObjectURL(blob) → createImageBitmap`，blob: 是同源，不污染。

### 3.2 解码与 EXIF 方向
- `createImageBitmap(blob, { imageOrientation: 'from-image', premultiplyAlpha: 'premultiply' })`：显式指定，别依赖默认值。
- 若用 `<img>` 兜底（Safari 老版本），`<img>` 会按 CSS `image-orientation: from-image` 自动定向，`naturalWidth/Height` 已是旋转后尺寸。
- 校验：竖拍手机照片若输出被压扁，几乎一定是方向未应用。

### 3.3 面积平均必须 alpha 感知
- `getImageData` 返回 **un-premultiplied** 的 sRGB 8bit；透明像素的 RGB 常是 0。
- 直接对 RGBA 做算术平均 → 半透明边缘平均出黑边/彩边。
- 正确做法：先转为预乘（`r*a, g*a, b*a, a`）→ 在预乘空间做面积平均 → 再用平均后的 a 反预乘。a=0 时直接输出透明。

### 3.4 大幅缩小的摩尔纹
- `drawImage` 一次从 4000px 缩到 64px，浏览器只用双线性，会严重混叠/丢失细线。
- 方案 A（推荐）：**两遍降采样** —— 逐次减半（`imageSmoothingQuality='high'`）直到 ≤ 2×目标，最后一步精确到目标。
- 方案 B（质量最高）：**网格对齐的精确面积平均** —— 逐行滑窗，保持 O(1) 内存；
  每个目标格覆盖源矩形 `[x0,x1)×[y0,y1)`，按重叠面积加权。源图 24MP、网格 512² 时约 50–150ms。
- 混合策略：源图 > 4096px 时先两遍减半到 ~2048，再走精确面积平均。

### 3.5 canvas 尺寸与内存上限（Chromium/Skia）
- 单边上限 **65535**，但实际安全边界是 **边长 ≤ 16384 且总像素 ≤ 2^28（268,435,456）**。
- 放大导出前必须校验：`W*n ≤ 16384 && H*n ≤ 16384 && W*n*H*n ≤ 268435456`，否则自动降 n 并提示。
- 内存 ≈ 4 B/px（画布）+ 编码缓冲：8192×8192 = 256MB，谨慎；建议导出上限 8192 默认、16384 可选。
- `toBlob` 对超大画布可能返回 `null` → 必须回退 `toDataURL` 并提示内存不足。

### 3.6 色彩空间
- canvas 默认 sRGB；`getImageData` 得到的是 sRGB 8bit。
- 带 ICC 的图（iPhone Display P3、部分 PNG）在 `createImageBitmap` 默认 `colorSpaceConversion:'default'` 下会被转换到 sRGB —— 保持默认即可，**不要**设 `'none'`，否则 P3 图会偏色。
- `getImageData(..., { colorSpace: 'srgb' })` 显式声明，避免未来默认值变化。
- 显示器/导出颜色不一致的典型原因：用户在系统层面开了 HDR/广色域，浏览器渲染层做了转换，与导出 PNG 的数值无直接可比性 —— 这属于正常现象，需在文档中说明。

### 3.7 量化细节
- 加权 RGB（权重 2,4,3）比裸欧氏好很多；OKLab 最佳但每像素要做两次幂运算，`512×512×16 色`仍 <10ms，可作默认的高质量选项。
- 缓存：把 RGB 压到 5-5-5（32768 槽）做最近色 LUT，大调色板下提速显著。
- 抖动必须在**量化之后**的误差上做，且误差是"目标色（调色板色）− 当前色（含误差）"。
- 强度 0% 必须与"算法=无"结果完全一致（便于对比）；强度实现为误差表的线性缩放 + 阈值抖动的幅度缩放。

### 3.8 其他易踩点
- **GIF 只取首帧**：不要用 `img` 的动画帧，`createImageBitmap` 天然取首帧。
- **缩放倍数与网格线**：网格线必须在放大后的坐标系里画 1px，且画在 `x = k*n` 处（右/下边界），否则会盖住像素。
- **下载被拦**：连续触发多个 `a.download` 会被 Chrome 拦截/合并，批量必须走 ZIP，或每张间隔 ≥150ms（仍不可靠）。
- **文件名**：Windows 保留名 `CON/PRN/AUX/NUL/COM1-9/LPT1-9`、结尾点/空格、`\/:*?"<>|` 全部清洗；重名自动 `-2/-3`。
- **ZIP 文件名编码**：设通用标志位 `0x0800`（UTF-8），否则中文名在资源管理器里乱码。
- **大图循环**：避免在原图上写 JS 逐像素循环（24MP = 2400 万次迭代，>1s）；一切"重活"都交给 `drawImage`。
- **ImageBitmap 释放**：`bitmap.close()` + `URL.revokeObjectURL(url)`，否则批量 200 张会吃掉数 GB。
- **`image-rendering: pixelated`** 只影响预览；导出 canvas 必须 `imageSmoothingEnabled = false`。
- **参数与透明度**：JPEG 不支持透明，选择 JPEG 时若存在透明区需先合成背景色，并提示。

### 3.9 零依赖 ZIP（store-only）实现思路
PNG 本身已压缩，deflate 收益 <2%，直接用 **存储模式（method=0）**，实现只需 CRC32 + 三段字节拼接：

1. **每个文件**：`Local File Header`（30B）+ 文件名（UTF-8）+ 原始数据
   - 签名 `0x04034B50`，version=20，flag=`0x0800`，method=0，DOS 时间/日期，crc32，压缩后大小=原始大小，名字长度，extraLen=0
2. **所有文件之后**：`Central Directory`（每项 46B）+ 文件名
   - 签名 `0x02014B50`，含 versionMadeBy=20、相对偏移量（该条目 Local Header 的字节位置）
3. **最后**：`End of Central Directory`（22B）
   - 签名 `0x06054B50`，条目数×2、目录字节长、目录起始偏移、注释长度=0

- CRC32：预生成 256 项表（多项式 `0xEDB88320`），逐字节 `crc = (crc>>>8) ^ table[(crc ^ b) & 0xFF]`，初值 `0xFFFFFFFF`，末尾取反。
- 时间戳：因 file:// 没有可靠文件时间，统一使用当前时间转 DOS 格式（年-1980 << 9 | 月 << 5 | 日；时 << 11 | 分 << 5 | 秒/2）。
- 校验：总字节 > 4GB 时拒绝（ZIP64 不做），文件数 > 65534 时拒绝。
- 验证方式：Windows 资源管理器 / 7-Zip 打开能正常解压即可。

---

## 4. 文件结构与实现步骤

### 4.1 文件结构

```
E:\项目二 游戏\像素\
├─ index.html                 # 唯一入口，双击打开
├─ 启动说明.txt                # 使用说明 + 已知限制
├─ css/
│  ├─ app.css                 # 布局、面板、暗色主题
│  └─ preview.css             # 画布区、棋盘格背景、pixelated
├─ js/
│  ├─ boot.js                 # window.PX 命名空间、模块注册顺序、启动
│  ├─ util/
│  │  ├─ crc32.js
│  │  ├─ color.js             # sRGB↔线性、OKLab、加权距离
│  │  ├─ format.js            # 文件名清洗、补零、大小格式化
│  │  └─ debounce.js
│  ├─ io/
│  │  ├─ decode.js            # File → ImageBitmap（EXIF、Blob URL 生命周期）
│  │  └─ download.js          # Blob → a[download]、ZIP 触发
│  ├─ core/
│  │  ├─ resample.js          # 两遍减半 + 精确面积平均（alpha 感知）
│  │  ├─ adjust.js            # 亮度/对比度/饱和度/色相/伽马/阈值
│  │  ├─ palette.js           # 预设表 + median cut + k-means
│  │  ├─ quantize.js          # 最近色映射 + 5-5-5 LUT
│  │  ├─ dither.js            # FS/Atkinson/Burkes/Sierra/Stucki/Bayer
│  │  ├─ pixelize.js          # A/B/C 三级缓存编排（纯函数核心）
│  │  ├─ upscale.js           # 最近邻放大 + 网格线
│  │  ├─ exporter.js          # toBlob + 尺寸上限校验 + 命名
│  │  └─ zip.js               # store-only ZIP 写入
│  ├─ queue/
│  │  └─ queue.js             # 并发闸门、状态机、取消、进度事件
│  └─ ui/
│     ├─ dropzone.js
│     ├─ list.js
│     ├─ params.js
│     ├─ preview.js
│     └─ actions.js
├─ data/
│  └─ palettes.js             # 内置调色板色值（纯数据）
├─ docs/
│  └─ pixelizer-design.md     # 本文档
└─ test/
   └─ samples/                # 可选测试图（透明 PNG、EXIF 竖图、超宽图、超大图）
```

> 若希望"单文件分发"：提供 `build.py`（本机已有 Python 3.13），把 css/js 按顺序内联进一个 `pixelizer.html`。两种分发形态共用同一套源码。

### 4.2 实现步骤（建议顺序，每步可独立验证）

1. **骨架与命名空间**：`index.html` + `boot.js`（`window.PX = {}`，按序加载），打通 `file://` 加载。
2. **导入与解码**：dropzone + `<input type=file multiple>` + 文件夹拖放 → `createImageBitmap`（EXIF 验证：拿一张竖拍 JPEG 测）。
3. **A 级：resample**：先实现"两遍减半 + 直接 drawImage"，再补精确面积平均（含 alpha 预乘），用棋盘格半透明 PNG 验证无黑边。
4. **C 级：预览**：网格 → canvas（1:1）→ CSS `pixelated` 放大；确认 512² 网格在 60fps 下无卡顿。
5. **B 级：adjust + quantize（无抖动）**：先用固定 16 色，滑杆实时。验证"颜色数=2"输出为纯双色。
6. **调色板库**：录入 12 套预设 + median cut 提取；对比"预设 vs 提取"视觉差异。
7. **抖动**：先 Bayer 4×4（无状态、易验证），再 FS/Atkinson（蛇形 + 强度）；强度 0% 必须与"无抖动"逐像素相同（写断言）。
8. **透明策略**：二值/保留/合成三模式 + 阈值；抖动误差不跨透明区（写断言）。
9. **导出**：最近邻放大 + 尺寸上限收敛 + 网格线 + PNG/WebP/JPEG + 单张下载。
10. **ZIP**：CRC32 + 三段结构 → 用资源管理器实测解压 + 中文名不乱码。
11. **队列**：并发闸门、进度、取消、错误重试；200 张批处理观察内存曲线（Chrome devtools Memory）。
12. **参数预设与持久化**：内置 4 套 + 用户保存。`localStorage` 在 `file://` 下各浏览器策略不一致（Chrome 通常可用、Safari 直接抛 `SecurityError`），因此**必须以"导出/导入 JSON 预设文件"为主路径**，localStorage 仅作 try/catch 包裹的锦上添花。
13. **回归**：固定 8 张样本图 × 4 组参数，导出 PNG 存档比对（可用 Python+Pillow 做像素级 diff）。
14. **打包**：`启动说明.txt` + 可选 `build.py` 生成单文件版。

### 4.3 验收清单

- [ ] 双击 `index.html` 即可用，无控制台报错，无网络请求。
- [ ] 一次导入 ≥50 张，界面不冻结，进度可见，可取消。
- [ ] 透明 PNG 转出后边缘无黑边/白边。
- [ ] 参数全改一遍，旧结果不乱、无残影、无内存泄漏（连续 200 次调参 RSS 平稳）。
- [ ] 导出 PNG 在 800% 缩放下边缘绝对锐利（最近邻生效）。
- [ ] 输出尺寸与 W×H×n 完全一致，网格线不偏移。
- [ ] ZIP 在 Windows 资源管理器可解压，中文名正常。
- [ ] 32×32 到 1024×1024 网格均正常，最大导出不触发 canvas 上限。

---

### 附：默认参数速查（"一键出图"基线）

```
尺寸模式=目标宽度, W=64, H=自动, 锁定比例=开, 取样核=精确面积平均
调色板=自动提取, 颜色数=16, 距离=加权RGB
抖动=Floyd–Steinberg, 强度=60%, 蛇形=开
亮度=0, 对比度=0, 饱和度=100, 色相=0, 伽马=1.0
alpha阈值=128, 透明=二值, 背景=透明
放大=8×, 最近邻, 网格线=仅预览
导出=PNG, 命名={name}_{W}x{H}.png
```
