/* ===========================================================
   data/releases.js — 版本与更新公告（唯一数据源）

   每次发版只需在 RELEASES 最前面加一条记录，
   应用内的「更新公告」弹窗、docs/announcements/*.md、
   Release 页面正文都由 build/make-announcement.js 从这里生成。

   字段说明：
     version  版本号，必须与 package.json 的 version 对应
     date     发布日期 YYYY-MM-DD
     title    本次更新的一句话标题
     items    变更条目，type 取值见 ITEM_TYPES
     update   给老用户的更新方式说明（可选，缺省自动生成）
   =========================================================== */
(function (PX) {
  'use strict';

  /* 当前版本 —— 应用内显示与更新判断都以此为准 */
  PX.APP_VERSION = '3.61';

  /* 变更条目类型 → 显示文案与配色 */
  PX.ITEM_TYPES = {
    new:     { label: '新增', cls: 't-new' },
    improve: { label: '优化', cls: 't-improve' },
    fix:     { label: '修复', cls: 't-fix' },
    break:   { label: '注意', cls: 't-break' }
  };

  PX.RELEASES = [
    {
      version: '3.61',
      date: '2026-12-02',
      title: '卡牌编辑大改',
      items: [
        { type: 'new', text: '内置卡框扩充到 4 款：紫焰拱门 / 紫瞳圆环 / 藤蔓六角 / 幽蓝拱门，插画开窗按金属内缘重新校准，画框比例更大' },
        { type: 'new', text: '放入插画默认自适应镜框：按开口形状缩放填满，拖到哪都不会露边' },
        { type: 'new', text: '图标位新增「数值」显示方式：只填 -100 ~ +100 的整数，自动渲染成带暗底、描边与 +号 的创意数字' },
        { type: 'improve', text: '文字输入框改用像素字体显示，界面与卡面文字观感一致' },
        { type: 'fix', text: '修复部分卡框插画开口选不完整、图片填不满镜框的问题' }
      ]
    },
    {
      version: '3.60',
      date: '2026-12-02',
      title: '像素仓库',
      items: [
        { type: 'new', text: '新增「像素仓库」：把卡牌编辑做好的作品分 5 个板块收起来 —— 角色 / 武器 / 法术 / 地表 / 英雄' },
        { type: 'new', text: '卡牌编辑顶部新增「存入仓库」：一键把当前卡牌存进指定板块，存入前可改作品名，存完自动回到该板块' },
        { type: 'new', text: '仓库作品可直接回流：卡牌编辑的插画开口与图标位新增「从仓库选图…」，做过一次的图反复用' },
        { type: 'new', text: '作品支持改名（直接点名字）、移入其他板块、大图查看、下载 PNG/WebP 与删除' },
        { type: 'improve', text: '存入时自动压到最长边 900 的 WebP，同样的本地空间能多放一倍作品，并实时显示占用' }
      ]
    },
    {
      version: '3.50',
      date: '2026-12-02',
      title: '卡牌编辑工作台',
      items: [
        { type: 'new', text: '新增「卡牌编辑」工作台：内置 3 套武侠卡框模板（拱门 / 圆环 / 六角），一键切换' },
        { type: 'new', text: '插画开口可视化编辑：点击开口放入任意图片，支持拖动位置、滚轮缩放、旋转与亮度/对比度/饱和度/色相调整' },
        { type: 'new', text: '两个文字槽（主文本 + 名牌）可直接输入内容，字号、行距、颜色、对齐、描边均可调' },
        { type: 'new', text: '三个图标位支持贴图或直接填符号，内置 18 个武侠符号可一键选用' },
        { type: 'new', text: '框选区域调色：在卡面上拖出一块区域单独调整亮度/对比度/饱和度/色相' },
        { type: 'new', text: '编辑结果可导出 1000×1500 PNG，各卡编辑进度自动保存在本地' },
        { type: 'improve', text: '内置卡框素材压缩后内嵌，单文件版与桌面版无需额外图片文件' }
      ]
    },
    {
      version: '3.05',
      date: '2026-12-01',
      title: '像素字体',
      items: [
        { type: 'new', text: '全站改用像素字体（Fusion Pixel Font），界面文字变成复古像素风格' },
        { type: 'improve', text: '正文与说明文字按像素栅格重新排版，字号统一为 10/12/24 像素整数倍，任意缩放都不糊' },
        { type: 'improve', text: '像素字体没有粗体，自动取消所有加粗字重，避免文字糊成一团' },
        { type: 'fix', text: '修复窄屏下预览工具栏溢出、压住右侧面板的问题' },
        { type: 'fix', text: '图片与图层图标换成像素符号，避免出现字体不支持的方块' }
      ]
    },
    {
      version: '3.04',
      date: '2026-12-01',
      title: '统一墨绿主题',
      items: [
        { type: 'new', text: '全局改用墨绿主题：按钮、选项、滑块、弹窗、裁剪把手等所有强调色统一为墨绿' },
        { type: 'improve', text: '批量导出 ZIP 按钮与主要操作按钮配色统一，不再有蓝绿两套主题' },
        { type: 'improve', text: '应用图标重新绘制为墨绿渐变，桌面版任务栏与安装图标同步更新' },
        { type: 'fix', text: '网页版主题色与离线缓存版本同步更新，修复缓存陈旧导致的配色不一致' }
      ]
    },
    {
      version: '3.03',
      date: '2026-11-30',
      title: '预览工具栏布局优化',
      items: [
        { type: 'fix', text: '<b>修复预览工具栏布局</b>：「洋葱皮 / 网格线 / 棋盘底」复选框文字不再被挤压成竖排，缩放「适应窗口」下拉框不再被拉得超长，整行控件保持单行排列' },
        { type: 'improve', text: '<b>预览工具栏控件尺寸统一</b>：缩放下拉框固定合适宽度，复选框与分段按钮禁止折行，洋葱皮比例控件横向对齐' }
      ]
    },
    {
      version: '3.02',
      date: '2026-11-30',
      title: '界面精简与发版自动化',
      items: [
        { type: 'improve', text: '<b>界面精简</b>：移除顶栏「帮助」与「＋ 添加图片」按钮，导入入口统一由左侧拖拽区承担，顶栏更清爽' },
        { type: 'improve', text: '<b>顶栏标题精简</b>：去掉品牌下方的功能副标题，只保留「像素工坊 Pixelizer」' },
        { type: 'improve', text: '<b>更新公告不再显示红点</b>：有新版本时仅通过提示文案告知，不再在版本号按钮上叠加红点角标' },
        { type: 'new', text: '<b>一键发版流水线</b>：新增 build/ship.py，自动递增版本号、生成公告、构建产物、跑测试门禁，推送与发行前停下等待确认' }
      ]
    },
    {
      version: '3.01',
      date: '2026-11-30',
      title: '新手模式与界面优化',
      items: [
        { type: 'new', text: '<b>新手 / 专业模式切换</b>：新手模式默认开启，只保留最常用的风格、尺寸、颜色、导出四项，高级功能全部折叠收起' },
        { type: 'new', text: '<b>首次运行引导</b>：三步引导（导入图片 → 选风格 → 保存导出），顶栏「帮助」按钮可随时重新打开' },
        { type: 'new', text: '<b>可视化风格预设</b>：每个预设带色带预览和一句话说明，新手不用猜每个风格长什么样' },
        { type: 'improve', text: '参数面板分组序号化、文案白话化，专业术语（取样核、颜色距离、抖动等）都加了通俗副标题' },
        { type: 'improve', text: '拖拽区与空态改为三步引导提示，导入图片后中间预览区会提示下一步该做什么' },
        { type: 'improve', text: '无障碍改进：引导弹层标记为对话框、支持 ESC 关闭、打开时焦点自动定位' }
      ]
    },
    {
      version: '3.00',
      date: '2026-11-30',
      title: '图层、油漆桶与风格化',
      items: [
        { type: 'new', text: '<b>多图层支持</b>：新建 / 复制 / 删除 / 上下移动图层，每层可独立控制显隐、锁定与不透明度（0~100%）' },
        { type: 'new', text: '<b>油漆桶</b>：4 邻域泛洪填充，容差 0~120 可调，不会溢出到不同颜色区域' },
        { type: 'new', text: '<b>对称绘制</b>：水平 / 垂直 / 四向镜像，画一笔自动生成对称图形，快捷键 X 循环切换' },
        { type: 'new', text: '<b>历史记录面板</b>：列出全部操作，点击可回跳到任意步骤，不再只能一步步撤销' },
        { type: 'new', text: '<b>洋葱皮对比</b>：把原图以半透明叠加在像素结果上，滑块控制混合比例，直观看出像素化丢失了哪些细节' },
        { type: 'new', text: '<b>风格化滤镜</b>：CRT 扫描线（含 RGB 色散）、噪点颗粒、卡通描边（Sobel 边缘检测）、色调分离' },
        { type: 'new', text: '<b>字符画导出</b>：自定义字符集（从暗到亮），生成 TXT，可直接贴进文档或代码注释' },
        { type: 'new', text: '<b>像素 CSV 导出</b>：每像素一行（x,y,r,g,b,a,hex），可导入 Excel / Univer Base / 脚本处理' },
        { type: 'new', text: '<b>PWA 离线支持</b>：通过 http 打开时可安装为桌面应用、断网可用（file:// 双击打开不受影响）' },
        { type: 'improve', text: '画笔/橡皮现在支持图层锁定保护，锁定层不会被误改' },
        { type: 'improve', text: '噪点使用确定性伪随机，同一参数每次结果完全一致，便于复现' },
        { type: 'fix', text: '修复图层合成时全不透明像素被错误减淡的问题' },
        { type: 'fix', text: '修复历史回跳到较早步骤后再跳回末尾失效的问题' }
      ]
    },
    {
      version: '2.00',
      date: '2026-11-30',
      title: '像素编辑器与源图变换',
      items: [
        { type: 'new', text: '<b>像素编辑器</b>：画笔 / 橡皮 / 取色三种工具，直接在高分辨率网格上改像素，1~16 px 笔刷，支持触控' },
        { type: 'new', text: '逐笔撤销与重做（Ctrl+Z / Ctrl+Shift+Z），最多 50 步；用差异记录代替整图快照，2048 网格也不吃内存' },
        { type: 'new', text: '编辑层独立于管线结果：调整调色板、抖动、色彩后，手工改过的像素依然保留' },
        { type: 'new', text: '<b>裁剪</b>：拖动八向手柄选择区域，实时显示裁剪后像素尺寸；按比例保存，切换图片仍适用' },
        { type: 'new', text: '<b>旋转与翻转</b>：0° / 90° / 180° / 270° 旋转，水平与垂直翻转，在源图阶段执行' },
        { type: 'new', text: '<b>自动移除背景</b>：按四角检测背景色并抠成透明，容差 0~120 可调' },
        { type: 'new', text: '<b>自定义调色板</b>：支持导入 HEX / GIMP .gpl / JASC-PAL 三种格式，可导出为 .hex 与 .gpl，也能一键从当前图片提取' },
        { type: 'new', text: '<b>输出尺寸独立设置</b>：不再只能按倍数缩放，可直接指定输出像素宽高（0~8192）；整数倍保持最近邻锐利，非整数倍自动平滑避免锯齿' },
        { type: 'improve', text: '快捷键：B 画笔 / E 橡皮 / I 取色 / V 或 Esc 返回浏览' },
        { type: 'improve', text: '裁剪对话框实时显示裁剪后尺寸与占比，支持拖动画框整体平移' },
        { type: 'improve', text: '参数面板新增「裁剪与变换」「像素编辑」两组，界面按功能重新分组' }
      ]
    },
    {
      version: '1.01',
      date: '2026-11-30',
      title: '应用内一键更新',
      items: [
        { type: 'new', text: '应用内一键更新：顶栏点版本号 →「检查更新」→「立即更新」，只下载约 <b>220 KB</b> 应用代码，自动校验替换并重启' },
        { type: 'new', text: '更新前自动备份，失败可回滚；SHA256 校验防止装坏包' },
        { type: 'new', text: '版本号强制校验：发版工具拒绝重复或倒退的版本号，构建测试守住版本一致性' },
        { type: 'improve', text: '下载量从 128 MB 降到 220 KB，更新只需几秒' },
        { type: 'fix', text: '修复增量包遗漏 preload.js 与 updater.js 的问题（会导致更新后打不开）' }
      ]
    },
    {
      version: '1.00',
      date: '2026-11-30',
      title: '像素分辨率自由调节',
      items: [
        { type: 'new', text: '快速分辨率按钮：16 / 32 / 48 / 64 / 96 / 128 / 192 / 256 / 384 / 512 / 768 / 1024，点一下直接套用' },
        { type: 'new', text: '数字输入框：滑杆右侧可精确键入数值，↑↓ 微调（Shift 步进 10），回车确认' },
        { type: 'new', text: '分辨率上限保护：512 / 1024 / 2048 / 4096 四档可调，超出时等比收敛' },
        { type: 'improve', text: '像素宽高范围 8~512 提升到 <b>4~2048</b>，每格源像素 64 提升到 128' },
        { type: 'fix', text: '修复非等比图片在上限收敛时被压扁的问题（原来宽高各自独立截断）' },
        { type: 'fix', text: '修复数字框修改后滑杆不同步的问题' },
        { type: 'fix', text: '修复导入图片即崩溃（drawImage 类型错误）' },
        { type: 'fix', text: '修复批量处理时 ImageBitmap 未释放导致的内存增长' }
      ]
    }
  ];

  /* 取指定版本的记录；不传则取最新 */
  PX.getRelease = function (version) {
    var list = PX.RELEASES || [];
    if (!version) return list[0] || null;
    for (var i = 0; i < list.length; i++) {
      if (list[i].version === version) return list[i];
    }
    return null;
  };

  /* 版本号比较：返回 -1 / 0 / 1 */
  PX.compareVersion = function (a, b) {
    var pa = String(a || '0').split('.').map(Number);
    var pb = String(b || '0').split('.').map(Number);
    var n = Math.max(pa.length, pb.length);
    for (var i = 0; i < n; i++) {
      var x = pa[i] || 0, y = pb[i] || 0;
      if (x > y) return 1;
      if (x < y) return -1;
    }
    return 0;
  };

  /* 返回所有比 since 更新的记录（按从新到旧） */
  PX.getReleasesSince = function (since) {
    var out = [];
    var list = PX.RELEASES || [];
    for (var i = 0; i < list.length; i++) {
      if (!since || PX.compareVersion(list[i].version, since) > 0) out.push(list[i]);
    }
    return out;
  };
})(window.PX = window.PX || {});
