/* ===========================================================
   data/palettes.js — 内置复古调色板（纯色值数据）
   =========================================================== */
(function (PX) {
  'use strict';

  var P = {};

  P['gameboy4'] = {
    label: 'Game Boy 4 色',
    colors: ['#0f380f', '#306230', '#8bac0f', '#9bbc0f']
  };

  P['pico8'] = {
    label: 'PICO-8',
    colors: [
      '#000000', '#1d2b53', '#7e2553', '#008751',
      '#ab5236', '#5f574f', '#c2c3c7', '#fff1e8',
      '#ff004d', '#ffa300', '#ffec27', '#00e436',
      '#29adff', '#83769c', '#ff77a8', '#ffccaa'
    ]
  };

  P['sweetie16'] = {
    label: 'Sweetie 16',
    colors: [
      '#1a1c2c', '#5d275d', '#b13e53', '#ef7d57',
      '#ffcd75', '#a7f070', '#38b764', '#257179',
      '#29366f', '#3b5dc9', '#41a6f6', '#73eff7',
      '#f4f4f4', '#94b0c2', '#566c86', '#333c57'
    ]
  };

  P['db16'] = {
    label: 'DawnBringer 16',
    colors: [
      '#140c1c', '#442434', '#30346d', '#4e4a4e',
      '#854c30', '#346524', '#d04648', '#757161',
      '#597dce', '#d27d2c', '#8595a1', '#6daa2c',
      '#d2aa99', '#6dc2ca', '#dad45e', '#deeed6'
    ]
  };

  P['db32'] = {
    label: 'DawnBringer 32',
    colors: [
      '#000000', '#222034', '#45283c', '#663931',
      '#8f563b', '#df7126', '#d9a066', '#eec39a',
      '#fbf236', '#99e550', '#6abe30', '#37946e',
      '#4b692f', '#524b24', '#323c39', '#3f3f74',
      '#306082', '#5b6ee1', '#639bff', '#5fcde4',
      '#cbdbfc', '#ffffff', '#9badb7', '#847e87',
      '#696a6a', '#595652', '#76428a', '#ac3232',
      '#d95763', '#d77bba', '#8f974a', '#8a6f30'
    ]
  };

  P['nes55'] = {
    label: 'NES 55 色',
    colors: [
      '#7c7c7c', '#0000fc', '#0000bc', '#4428bc', '#940084', '#a80020', '#a81000', '#881400',
      '#503000', '#007800', '#006800', '#005800', '#004058', '#000000', '#bcbcbc', '#0078f8',
      '#0058f8', '#6844fc', '#d800cc', '#e40058', '#f83800', '#e45c10', '#ac7c00', '#00b800',
      '#00a800', '#00a844', '#008888', '#000000', '#f8f8f8', '#3cbcfc', '#6888fc', '#9878f8',
      '#f878f8', '#f85898', '#f87858', '#fca044', '#f8b800', '#b8f818', '#58d854', '#58f898',
      '#00e8d8', '#787878', '#fcfcfc', '#a4e4fc', '#b8b8f8', '#d8b8f8', '#f8b8f8', '#f8a4c0',
      '#f0d0b0', '#fce0a8', '#f8d878', '#d8f878', '#b8f8b8', '#b8f8d8', '#00fcfc', '#f8d8f8'
    ]
  };

  P['cga16'] = {
    label: 'CGA 16 色',
    colors: [
      '#000000', '#0000aa', '#00aa00', '#00aaaa',
      '#aa0000', '#aa00aa', '#aa5500', '#aaaaaa',
      '#555555', '#5555ff', '#55ff55', '#55ffff',
      '#ff5555', '#ff55ff', '#ffff55', '#ffffff'
    ]
  };

  P['c64'] = {
    label: 'Commodore 64',
    colors: [
      '#000000', '#ffffff', '#880000', '#aaffee',
      '#cc44cc', '#00cc55', '#0000aa', '#eeee77',
      '#dd8855', '#664400', '#ff7777', '#333333',
      '#777777', '#aaff66', '#0088ff', '#bbbbbb'
    ]
  };

  P['zx15'] = {
    label: 'ZX Spectrum',
    colors: [
      '#000000', '#002dbf', '#bf0000', '#bf00bf',
      '#00bf00', '#00bfbf', '#bfbf00', '#bfbfbf',
      '#000000', '#0000ff', '#ff0000', '#ff00ff',
      '#00ff00', '#00ffff', '#ffff00', '#ffffff'
    ]
  };

  P['apple2'] = {
    label: 'Apple II',
    colors: [
      '#000000', '#d35cff', '#5cf2a2', '#ffffff',
      '#000000', '#ff9d3d', '#2caaff', '#c5c5c5'
    ]
  };

  P['bw1'] = {
    label: '1-bit 黑白',
    colors: ['#000000', '#ffffff']
  };

  P['sepia4'] = {
    label: 'Sepia 4 色',
    colors: ['#2b1d0e', '#5c4326', '#a3814e', '#e8d5b7']
  };

  P['pastel8'] = {
    label: 'Pastel 8 色',
    colors: [
      '#2d2a37', '#f5c6d6', '#f6e2b3', '#b8e0d2',
      '#a8d8ea', '#c3b1e1', '#f0a3a3', '#fdfcf7'
    ]
  };

  // 有序调色板 ID 列表（下拉框顺序）
  var ORDER = [
    'gameboy4', 'pico8', 'sweetie16', 'db16', 'db32', 'nes55',
    'cga16', 'c64', 'zx15', 'apple2', 'bw1', 'sepia4', 'pastel8'
  ];

  PX.palettes = P;
  PX.paletteOrder = ORDER;
})(window.PX = window.PX || {});
