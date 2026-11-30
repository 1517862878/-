#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
make_icons_green.py — 把应用图标（build/icons/*）的蓝青渐变重着色为墨绿

原理：原图标是「蓝 → 青 → 绿」的斜向渐变。按 x 轴比例重建同一条渐变，
      换成墨绿端点，其余（圆角底板、留白、网格排布）完全保留。

用法：python build/make_icons_green.py
"""
import io
import os
import sys

try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ICON_DIR = os.path.join(ROOT, 'build', 'icons')

# 墨绿渐变端点（暗 → 亮），与界面 --accent / --accent-2 同族
DARK = (28, 111, 86)     # #1c6f56
LIGHT = (58, 168, 127)   # #3aa87f

# 判定「彩色像素」：蓝青绿系且不透明
def is_color(px):
    r, g, b, a = px
    if a < 200:
        return False
    return b > r + 15 or g > r + 15


def recolor(path):
    im = Image.open(path).convert('RGBA')
    W, H = im.size
    px = im.load()

    # 找出彩色像素的 x 范围，作为渐变参数轴
    xs = [x for x in range(W)
          for y in range(H) if is_color(px[x, y])]
    if not xs:
        print('  跳过（无彩色像素）: %s' % os.path.basename(path))
        return False
    x0, x1 = min(xs), max(xs)
    span = max(1, x1 - x0)

    for x in range(W):
        t = 0.0 if span == 0 else min(1.0, max(0.0, (x - x0) / span))
        nr = int(round(DARK[0] + (LIGHT[0] - DARK[0]) * t))
        ng = int(round(DARK[1] + (LIGHT[1] - DARK[1]) * t))
        nb = int(round(DARK[2] + (LIGHT[2] - DARK[2]) * t))
        for y in range(H):
            r, g, b, a = px[x, y]
            if is_color((r, g, b, a)):
                px[x, y] = (nr, ng, nb, a)

    im.save(path)
    print('  ✓ %-16s %dx%d' % (os.path.basename(path), W, H))
    return True


def main():
    print('把应用图标重着色为墨绿：')
    pngs = sorted(f for f in os.listdir(ICON_DIR) if f.endswith('.png'))
    for f in pngs:
        recolor(os.path.join(ICON_DIR, f))

    # icon.ico 由多张 PNG 合成，同样需要重着色后再打包
    ico_path = os.path.join(ICON_DIR, 'icon.ico')
    if os.path.isfile(ico_path):
        ico = Image.open(ico_path)
        frames = []
        try:
            for i in range(getattr(ico, 'n_frames', 1)):
                ico.seek(i)
                frames.append(ico.convert('RGBA').copy())
        except EOFError:
            pass
        if frames:
            # 直接用已重着色好的 PNG 组合成 ico
            sizes = []
            for f in pngs:
                sizes.append(os.path.join(ICON_DIR, f))
            base = Image.open(os.path.join(ICON_DIR, 'icon-256.png')).convert('RGBA')
            base.save(ico_path, format='ICO',
                       sizes=[(16, 16), (24, 24), (32, 32), (48, 48),
                              (64, 64), (128, 128), (256, 256)])
            print('  ✓ icon.ico          已按墨绿重建')

    print('\n完成。')


if __name__ == '__main__':
    main()
