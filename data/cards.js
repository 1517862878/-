/* data/cards.js —— 内置卡牌模板定义。
 *
 * 设计空间固定 627x940（卡框原图 5120x7680 的等比缩小值），
 * 渲染时按需缩放，导出用 1000x1500。
 *
 * 槽位（slot）分三类：
 *   art  —— 插画开口，可贴入图片（拖动/缩放/旋转/调色）
 *   text —— 文字槽，可输入内容（字号/颜色/对齐/行距/描边）
 *   icon —— 图标位，可贴入图片或直接填一个符号
 *
 * rect = [x, y, w, h]；shape 决定裁剪形状：arch 拱门 / circle 正圆 / hex 六边形。
 */
(function (PX) {
  'use strict';

  PX.CARD_DESIGN = { w: 627, h: 940, exportScale: 1000 / 627 };

  PX.CARDS = [
    {
      id: 'a',
      art: 'a',
      name: '拱门',
      desc: '上方拱形开窗，最接近传统卡牌',
      artShape: 'arch',
      slots: [
        { id: 'art', type: 'art', label: '插画开口', shape: 'arch', rect: [108, 96, 425, 360] },
        { id: 'body', type: 'text', label: '主文本', rect: [98, 604, 440, 158], align: 'center', size: 30, lh: 1.5, color: '#2f2438', hint: '在这里写卡牌正文' },
        { id: 'name', type: 'text', label: '名牌', rect: [200, 772, 238, 40], align: 'center', size: 26, lh: 1.1, color: '#2f2438', nowrap: true, hint: '名字' },
        { id: 'i1', type: 'icon', label: '左上图标', shape: 'circle', rect: [50, 105, 100, 100] },
        { id: 'i2', type: 'icon', label: '左下图标', shape: 'circle', rect: [40, 740, 120, 120] },
        { id: 'i3', type: 'icon', label: '右下图标', shape: 'circle', rect: [460, 730, 120, 120] }
      ]
    },
    {
      id: 'c',
      art: 'c',
      name: '圆环',
      desc: '正圆开窗，适合头像与特写',
      artShape: 'circle',
      slots: [
        { id: 'art', type: 'art', label: '插画开口', shape: 'circle', rect: [130, 112, 385, 390] },
        { id: 'body', type: 'text', label: '主文本', rect: [100, 634, 435, 140], align: 'center', size: 30, lh: 1.5, color: '#2f2438', hint: '在这里写卡牌正文' },
        { id: 'name', type: 'text', label: '名牌', rect: [200, 776, 235, 44], align: 'center', size: 26, lh: 1.1, color: '#2f2438', nowrap: true, hint: '名字' },
        { id: 'i1', type: 'icon', label: '左上图标', shape: 'circle', rect: [46, 96, 108, 108] },
        { id: 'i2', type: 'icon', label: '左下图标', shape: 'circle', rect: [46, 742, 118, 118] },
        { id: 'i3', type: 'icon', label: '右下图标', shape: 'circle', rect: [462, 746, 118, 118] }
      ]
    },
    {
      id: 'd',
      art: 'd',
      name: '六角',
      desc: '六边形开窗，视觉更硬朗',
      artShape: 'hex',
      slots: [
        { id: 'art', type: 'art', label: '插画开口', shape: 'hex', rect: [120, 78, 410, 422] },
        { id: 'body', type: 'text', label: '主文本', rect: [98, 618, 440, 158], align: 'center', size: 30, lh: 1.5, color: '#2f2438', hint: '在这里写卡牌正文' },
        { id: 'name', type: 'text', label: '名牌', rect: [198, 780, 242, 40], align: 'center', size: 26, lh: 1.1, color: '#2f2438', nowrap: true, hint: '名字' },
        { id: 'i1', type: 'icon', label: '左上图标', shape: 'circle', rect: [36, 90, 98, 98] },
        { id: 'i2', type: 'icon', label: '左下图标', shape: 'circle', rect: [42, 742, 118, 118] },
        { id: 'i3', type: 'icon', label: '右下图标', shape: 'circle', rect: [462, 738, 118, 118] }
      ]
    }
  ];

  /* 图标位可直填的符号，按「战斗 / 元素 / 其他」排布，方便新手一键选 */
  PX.CARD_GLYPHS = [
    { group: '战斗', items: ['⚔', '剑', '刀', '盾', '弓', '拳'] },
    { group: '元素', items: ['火', '冰', '雷', '毒', '风', '土'] },
    { group: '其他', items: ['丹', '符', '蛊', '医', '商', '侠'] }
  ];
})(window.PX = window.PX || {});
