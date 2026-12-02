#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把内置卡牌素材压缩后内嵌为 data/card-art.js（base64 data URI）。

为什么要内嵌：像素工坊的单文件版（dist/pixelizer-x.xx.html）、Electron 桌面版
与 PWA 都要求零外部依赖，`<img src="assets/...">` 会破坏单文件版。

用法：
    python build/pack_card_art.py                # 从 ../素材/内置 读取原始 PNG
    python build/pack_card_art.py --src 其他目录
    python build/pack_card_art.py --check        # 只检查是否已最新，不写文件

输出：data/card-art.js，形如
    PX.cardArt = { a: 'data:image/webp;base64,...', c: ..., d: ... };
"""
import argparse
import base64
import io
import os
import sys

try:
    from PIL import Image
except ImportError:  # pragma: no cover
    sys.stderr.write('需要 Pillow：python -m pip install Pillow\n')
    raise

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from card_sources import CARD_SOURCES  # noqa: E402  卡牌键 → 源文件名

DEFAULT_SRC = os.path.join(os.path.dirname(ROOT), '素材', '内置')
OUT = os.path.join(ROOT, 'data', 'card-art.js')

WIDTH = 1000
HEIGHT = 1500
QUALITY = 82


def build_entry(path, w=WIDTH, h=HEIGHT, q=QUALITY):
    im = Image.open(path)
    if im.mode in ('RGBA', 'LA'):
        bg = Image.new('RGB', im.size, (12, 14, 20))
        bg.paste(im, mask=im.split()[-1])
        im = bg
    else:
        im = im.convert('RGB')
    im = im.resize((w, h), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, 'WEBP', quality=q, method=6)
    return base64.b64encode(buf.getvalue()).decode('ascii')


def render(src_dir):
    parts = []
    for key, fname in CARD_SOURCES:
        path = os.path.join(src_dir, fname)
        if not os.path.exists(path):
            raise SystemExit('缺少素材：%s' % path)
        b64 = build_entry(path)
        parts.append("    %s: 'data:image/webp;base64,%s'" % (key, b64))
        sys.stdout.write('  %-10s %-22s %6.1f KB\n' % (key, fname, len(b64) * 0.75 / 1024))
    body = ',\n'.join(parts)
    return (
        '/* data/card-art.js —— 内置卡牌底图（WEBP / base64 内嵌）。\n'
        ' * 由 build/pack_card_art.py 生成，请勿手改。\n'
        ' * 源素材：素材/内置/ 下的 5120x7680 卡框原图。\n'
        ' */\n'
        '(function (PX) {\n'
        '  \'use strict\';\n'
        '  PX.cardArt = {\n'
        '%s\n'
        '  };\n'
        '})(window.PX = window.PX || {});\n' % body
    )


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', default=DEFAULT_SRC, help='卡框原图目录')
    ap.add_argument('--check', action='store_true', help='只校验，不写文件')
    args = ap.parse_args()

    try:
        sys.stdout.reconfigure(encoding='utf-8')
    except Exception:
        pass

    if not os.path.isdir(args.src):
        raise SystemExit('找不到素材目录：%s' % args.src)

    sys.stdout.write('打包卡牌底图 → data/card-art.js\n')
    text = render(args.src)
    old = ''
    if os.path.exists(OUT):
        with open(OUT, 'r', encoding='utf-8') as f:
            old = f.read()
    if args.check:
        if old != text:
            sys.stdout.write('✗ data/card-art.js 不是最新，请重新生成\n')
            return 1
        sys.stdout.write('✓ data/card-art.js 已是最新（%d KB）\n' % (len(text) / 1024))
        return 0
    with open(OUT, 'w', encoding='utf-8', newline='\n') as f:
        f.write(text)
    sys.stdout.write('✓ 写入 data/card-art.js（%.0f KB）\n' % (len(text) / 1024))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
