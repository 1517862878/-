#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
make_icon.py — 生成应用图标（PNG 多尺寸 + Windows .ico）

设计思路：左侧平滑渐变 → 右侧离散像素块，
用一张图直观表达"图片转像素图"。

按 4 倍超采样绘制再缩小，保证小尺寸下边缘依然锐利。
"""
import math
import os
import io

from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.join(ROOT, 'build', 'icons')

# 配色与软件界面保持一致
BG_TOP = (0x1a, 0x1e, 0x28)
BG_BOT = (0x0e, 0x10, 0x15)
BLUE = (0x2b, 0x7f, 0xd4)
TEAL = (0x3e, 0xcf, 0x8e)
WHITE = (0xdf, 0xe3, 0xec)

SS = 4          # 超采样倍数
GRID = 8        # 像素块数量（每边）


def lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def rounded_mask(size, radius):
    m = Image.new('L', (size, size), 0)
    d = ImageDraw.Draw(m)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)
    return m


def draw_icon(size):
    """绘制单个尺寸的图标（含超采样）"""
    S = size * SS
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    radius = int(S * 0.22)

    # ---- 背景：竖向渐变 + 圆角 ----
    bg = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    bd = ImageDraw.Draw(bg)
    for y in range(S):
        t = y / max(1, S - 1)
        bd.line([(0, y), (S, y)], fill=lerp(BG_TOP, BG_BOT, t) + (255,))
    bg.putalpha(rounded_mask(S, radius))
    img.alpha_composite(bg)

    # ---- 像素网格区域 ----
    pad = int(S * 0.16)
    area = S - pad * 2
    cell = area / GRID

    # 左半边：真正的平滑渐变（代表"原图"）
    # 逐行绘制，每行做横向插值，得到无台阶的连续过渡
    left_x0 = pad
    left_x1 = pad + area * 0.5
    left_w = left_x1 - left_x0
    for y in range(int(pad), int(pad + area)):
        ty = (y - pad) / area
        row = Image.new('RGB', (max(1, int(left_w)), 1))
        px = row.load()
        for x in range(int(left_w)):
            tx = x / max(1, left_w - 1)
            t = tx * 0.5 + ty * 0.5
            px[x, 0] = lerp(BLUE, TEAL, max(0.0, min(1.0, t)))
        img.paste(row.resize((max(1, int(left_w)), 1)), (int(left_x0), y))

    # 右半边：逐格离散的大像素块，块间留缝 —— 体现"像素化"
    for gy in range(GRID):
        for gx in range(GRID // 2, GRID):
            x0 = pad + gx * cell
            y0 = pad + gy * cell
            x1 = x0 + cell
            y1 = y0 + cell

            cx = (gx + 0.5) / GRID
            cy = (gy + 0.5) / GRID
            t = cx * 0.5 + cy * 0.5
            # 越往右下越亮，形成扫描般的层次
            boost = 0.10 * ((gx - GRID // 2) + gy) / (GRID * 1.2)
            c = lerp(BLUE, TEAL, max(0.0, min(1.0, t + boost)))

            gap = cell * 0.12
            d.rectangle([x0 + gap, y0 + gap, x1 - gap, y1 - gap],
                        fill=c + (255,))

    # ---- 中间分隔：一条竖向细线，强化"转换"的语义 ----
    mid_x = pad + area * 0.5
    lw = max(1, int(S * 0.006))
    d.rectangle([mid_x - lw / 2, pad, mid_x + lw / 2, pad + area],
                fill=WHITE + (70,))

    # ---- 外描边：让图标在深色/浅色背景上都有轮廓 ----
    stroke = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    sd = ImageDraw.Draw(stroke)
    sw = max(2, int(S * 0.012))
    sd.rounded_rectangle([sw // 2, sw // 2, S - 1 - sw // 2, S - 1 - sw // 2],
                         radius=radius, outline=(255, 255, 255, 34), width=sw)
    img.alpha_composite(stroke)

    # 缩小回目标尺寸（LANCZOS 高质量重采样）
    return img.resize((size, size), Image.LANCZOS)


def main():
    if not os.path.isdir(OUT_DIR):
        os.makedirs(OUT_DIR)

    sizes = [16, 24, 32, 48, 64, 128, 256, 512]
    images = {}

    # 先画一张大的，其余从大图缩，保证一致性
    master = draw_icon(512)
    images[512] = master
    master.save(os.path.join(OUT_DIR, 'icon-512.png'))

    for s in sizes:
        if s == 512:
            continue
        im = master.resize((s, s), Image.LANCZOS)
        images[s] = im
        im.save(os.path.join(OUT_DIR, 'icon-%d.png' % s))

    # ---- 生成 .ico：必须包含多尺寸，Windows 会按 DPI 选合适的那张 ----
    ico_path = os.path.join(OUT_DIR, 'icon.ico')
    ico_sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
    master.save(ico_path, format='ICO', sizes=ico_sizes)
    print('✓ icon.ico  (%d 字节)' % os.path.getsize(ico_path))

    # ---- 打包用 256x256 PNG ----
    images[256].save(os.path.join(OUT_DIR, 'icon.png'))
    print('✓ icon.png  (256x256)')

    for s in sorted(images):
        p = os.path.join(OUT_DIR, 'icon-%d.png' % s)
        print('  %-14s %6d 字节' % ('icon-%d.png' % s, os.path.getsize(p)))

    return images[512]


if __name__ == '__main__':
    main()
