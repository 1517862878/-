/* data/cards.js —— 内置卡牌模板定义。
 *
 * 设计空间固定 627x940（卡框原图 4320x6480 的等比缩小值），
 * 渲染时按需缩放，导出用 1000x1500。
 *
 * 槽位（slot）分三类：
 *   art  —— 插画开口，可贴入图片（拖动/缩放/旋转/调色）
 *   text —— 文字槽，可输入内容（字号/颜色/对齐/行距/描边）
 *   icon —— 图标位，可贴入图片、填一个符号，或填 -100~+100 的整数数值
 *
 * rect = [x, y, w, h]；shape 决定裁剪形状：arch 拱门 / circle 正圆 / hex 六边形。
 * 窗口 rect 按「金属内缘」校准，图片默认可盖满整个开口。
 */
(function (PX) {
  'use strict';

  PX.CARD_DESIGN = { w: 627, h: 940, exportScale: 1000 / 627 };

  PX.CARDS = [
    {
      id: 'a',
      art: 'a',
      name: '紫焰拱门',
      desc: '上方拱形开窗，最接近传统卡牌',
      artShape: 'arch',
      slots: [
        { id: 'art', type: 'art', label: '插画开口', shape: 'arch', rect: [127, 95, 381, 401] },
        { id: 'body', type: 'text', label: '主文本', rect: [112, 556, 404, 176], align: 'center', size: 30, lh: 1.5, color: '#f2e9d2', hint: '在这里写卡牌正文' },
        { id: 'name', type: 'text', label: '名牌', rect: [188, 796, 252, 44], align: 'center', size: 26, lh: 1.1, color: '#f2e9d2', nowrap: true, hint: '名字' },
        { id: 'i1', type: 'icon', label: '左上图标', shape: 'circle', rect: [52, 118, 92, 92] },
        { id: 'i2', type: 'icon', label: '左下图标', shape: 'circle', rect: [48, 782, 108, 108] },
        { id: 'i3', type: 'icon', label: '右下图标', shape: 'circle', rect: [470, 776, 108, 108] }
      ]
    },
    {
      id: 'c',
      art: 'c',
      name: '紫瞳圆环',
      desc: '正圆开窗，适合头像与特写',
      artShape: 'circle',
      slots: [
        { id: 'art', type: 'art', label: '插画开口', shape: 'circle', rect: [133, 76, 364, 370] },
        { id: 'body', type: 'text', label: '主文本', rect: [112, 560, 404, 170], align: 'center', size: 30, lh: 1.5, color: '#f2e9d2', hint: '在这里写卡牌正文' },
        { id: 'name', type: 'text', label: '名牌', rect: [188, 800, 252, 44], align: 'center', size: 26, lh: 1.1, color: '#f2e9d2', nowrap: true, hint: '名字' },
        { id: 'i1', type: 'icon', label: '左上图标', shape: 'circle', rect: [52, 118, 92, 92] },
        { id: 'i2', type: 'icon', label: '左下图标', shape: 'circle', rect: [48, 784, 108, 108] },
        { id: 'i3', type: 'icon', label: '右下图标', shape: 'circle', rect: [470, 778, 108, 108] }
      ]
    },
    {
      id: 'd',
      art: 'd',
      name: '藤蔓六角',
      desc: '六边形开窗，视觉更硬朗',
      artShape: 'hex',
      slots: [
        { id: 'art', type: 'art', label: '插画开口', shape: 'hex', rect: [88, 28, 451, 451] },
        { id: 'body', type: 'text', label: '主文本', rect: [112, 560, 404, 170], align: 'center', size: 30, lh: 1.5, color: '#f2e9d2', hint: '在这里写卡牌正文' },
        { id: 'name', type: 'text', label: '名牌', rect: [188, 800, 252, 44], align: 'center', size: 26, lh: 1.1, color: '#f2e9d2', nowrap: true, hint: '名字' },
        { id: 'i1', type: 'icon', label: '左上图标', shape: 'circle', rect: [44, 92, 92, 92] },
        { id: 'i2', type: 'icon', label: '左下图标', shape: 'circle', rect: [44, 784, 108, 108] },
        { id: 'i3', type: 'icon', label: '右下图标', shape: 'circle', rect: [476, 778, 108, 108] }
      ]
    },
    {
      id: 'e',
      art: 'e',
      name: '幽蓝拱门',
      desc: '冷蓝调拱门造型，气质更凛冽',
      artShape: 'arch',
      slots: [
        { id: 'art', type: 'art', label: '插画开口', shape: 'arch', rect: [127, 95, 381, 401] },
        { id: 'body', type: 'text', label: '主文本', rect: [112, 556, 404, 176], align: 'center', size: 30, lh: 1.5, color: '#f2e9d2', hint: '在这里写卡牌正文' },
        { id: 'name', type: 'text', label: '名牌', rect: [188, 796, 252, 44], align: 'center', size: 26, lh: 1.1, color: '#f2e9d2', nowrap: true, hint: '名字' },
        { id: 'i1', type: 'icon', label: '左上图标', shape: 'circle', rect: [52, 118, 92, 92] },
        { id: 'i2', type: 'icon', label: '左下图标', shape: 'circle', rect: [48, 782, 108, 108] },
        { id: 'i3', type: 'icon', label: '右下图标', shape: 'circle', rect: [470, 776, 108, 108] }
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