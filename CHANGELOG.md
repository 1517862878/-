# 更新日志

本项目遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

---

## [v1.00] — 2026-11-30

首个正式发布版本。

### 修复（用户实测反馈）

- **导入任何图片都崩溃**：`Failed to execute 'drawImage': The provided value is not
  of type (HTMLCanvasElement or HTMLImageElement or ImageBitmap ...)`
  `decode()` 返回 `{ bitmap, width, height, close }` 包装对象，
  而 `boot.js` 把整个包装对象赋给了 `item.bitmap`，导致 `drawImage` 拿到普通对象被拒。
  现在正确解包为 `dec.bitmap`。
- **ImageBitmap 未释放**：`queue.js` 里判断 `it.bitmap.close` 永远为假，
  批量处理时内存不会被回收。新增 `releaseBitmap()` 统一释放。

### 修复（发布前测试发现）

- **文件名模板 `{i}` 变量失效**：`exportItem` 传入 `i`，而 `buildName` 读取 `ctx.index`，
  导致实际导出时 `{i}` 恒为空。现在两者都支持
- **文件名可能重复扩展名**：模板手写 `.png` 时会产生 `a.png.png`。现在自动剥离，
  并保证模板只剩扩展名时回退到原文件名

### 新增

**批量处理**
- 多文件选择、拖放导入、整个文件夹拖入（递归读取）
- 并发解码队列（1–4 路可调），进度可见、任务可取消
- 列表缩略图、状态标记、单条移除、按文件名排序

**像素网格**
- 三种尺寸模式：按目标像素宽 / 按每格源像素 / 固定宽高
- 像素宽高 8–512，可锁定宽高比
- 三种取样核：精确面积平均（默认）、两遍减半、双线性

**色彩调整**
- 亮度、对比度、饱和度、色相、伽马、反相
- 固定处理顺序，结果可复现

**调色板与量化**
- 自动提取：Median Cut + K-Means（5 次迭代）精修
- 13 套内置复古调色板：Game Boy 4、PICO-8、Sweetie 16、DawnBringer 16/32、
  NES 55、CGA 16、Commodore 64、ZX Spectrum、Apple II、1-bit、Sepia 4、Pastel 8
- 灰阶 N 级、二值黑白、不量化（保留原色）
- 颜色距离：加权 RGB(2,4,3) / OKLab 感知空间
- 5-5-5 位 LUT 加速最近色查找

**抖动**
- 误差扩散：Floyd–Steinberg、Atkinson、Burkes、Sierra、Stucki
- 有序抖动：Bayer 2×2 / 4×4 / 8×8
- 强度 0–100%、蛇形扫描、误差钳制

**透明通道**
- 二值硬边 / 保留 alpha / 合成背景色
- alpha 阈值可调（0–255）

**导出**
- 1–32× 最近邻放大，绝不模糊
- PNG（无损/透明）、WebP（无损）、JPEG（质量可调）
- 文件名模板，支持 `{name}` `{W}` `{H}` `{n}` `{i}` 变量
- ZIP 批量打包，零依赖 store-only 实现，UTF-8 中文文件名不乱码

**预览与预设**
- 结果 / 分屏 / 原图三种视图，100%–800% 缩放
- 网格线叠加、棋盘透明底
- 6 套快速预设：Game Boy、NES 像素、PICO-8、16 色写实、1-bit 线稿、高清像素
- 参数导出/导入 JSON，可跨设备复用

### 技术特性

- **三级缓存管线**：resample(A, 昂贵) → adjust/palette/dither(B, 实时) → upscale(C)
  B 级输入永远是网格而非原图，量化成本与源图分辨率无关，拖动滑杆 <2ms
- **alpha 感知重采样**：预乘 → 面积平均 → 反预乘，半透明边缘无黑边
- **抗摩尔纹**：源图 >4096px 时先两遍减半到安全尺寸，再精确面积平均
- **抖动误差不跨透明边界**
- **画布上限自动收敛**：16384 边长 / 2^28 像素，超限降倍数并提示
- **EXIF 方向**：显式 `imageOrientation: 'from-image'`
- 严格遵守 `file://` 三条红线：无 ES Module、无 fetch/XHR、图片必须走 Blob URL

### 发行包

| 文件 | 说明 |
| --- | --- |
| `pixelizer-1.00.html` | 单文件版，128 KB，下载双击即用，无需其他文件 |
| 源码 ZIP | 完整工程，含测试与 VS Code 配置 |

### 测试

226 项自动化断言全部通过：

| 套件 | 覆盖 | 断言 |
| --- | --- | --- |
| logic | CRC32 / 颜色空间 / 调色板 / 抖动 / ZIP | 35 |
| canvas | 重采样 / 黑边回归 / 最近邻 / 画布上限 | 27 |
| dom.contract | DOM 契约 / 脚本顺序 / 参数配对 | 40 |
| ui.integration | 完整启动链路 + 导入 + 导出 | 47 |
| edge | 边界场景 / 文件名模板 / ZIP 上限 | 31 |
| contract.bitmap | **图像源契约**（drawImage 类型检查） | 16 |
| dist | 单文件发行版完整性 + 真实执行 | 31 |

`contract.bitmap` 是为本次崩溃新增的回归套件：它坚持走真实的
`PX.app.addFiles` → `PX.decode` → `item.bitmap` 链路，并校验该对象
可直接作为 `drawImage` 的源。已验证：把 bug 改回去，该套件会立即失败。

### 已知限制

1. 导出文件落在浏览器默认下载目录，网页无法指定任意保存路径
2. 单次导出上限约 16384 像素边长、2.68 亿总像素
3. GIF 只取第一帧，不支持动图
4. 无头浏览器在开发环境被沙箱拦截，未做真实浏览器截图回归

---

## [v1.0.0 桌面版] — 2026-11-30

新增 Electron 桌面版，与网页版功能完全一致。

### 新增

- **独立桌面应用**：`像素工坊.exe`，自带 Chromium 156，不依赖用户浏览器
- **原生菜单**：打开图片 `Ctrl+O`、打开文件夹 `Ctrl+Shift+O`、
  保存当前 `Ctrl+S`、批量导出 `Ctrl+Shift+S`
- **应用图标**：多尺寸 `.ico`（16/24/32/48/64/128/256），由 `make_icon.py` 生成
- **单实例锁**：重复启动聚焦已有窗口，不开第二进程

### 安全设置

- `contextIsolation: true` + `nodeIntegration: false` —— 页面拿不到 Node API
- 拦截 `window.open` 与跨域导航，外链交给系统浏览器
- 拒绝摄像头/麦克风/定位等全部权限请求

### 打包

自建 `build/package-win.js`，不依赖 npm/electron-builder：

- 直接解压 Electron 官方发行包，替换主程序名与图标
- 瘦身：语言包 55→4（省 46.6 MB）、剔除调试符号与冗余 DLL（省 39.8 MB）
- 自实现 store-only ZIP（UTF-8 文件名），流式写入避免内存爆掉
- 最终 271 MB / 68 个文件

### 测试

新增 `test/electron.test.js`（40 项）：发行包 ZIP 结构、必需文件齐全、
应用代码与源码逐字节一致、package.json 配置、安全选项存在性、
图标有效性、主程序 PE 格式与可执行性。

全部套件合计 **267 项**断言通过。

### 已知限制

**开发环境无法实测 GUI**。当前会话是无桌面会话（连 `notepad` 都无法存活），
任何窗口程序启动后立即被终止。因此桌面版完成了静态打包与内容校验，
但**未在真实桌面上运行验证**。首次使用请手动确认窗口能打开、拖入图片能处理。
