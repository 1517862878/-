#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
build/make_font_subset.py — 生成像素字体子集（fonts/pixel-12px.woff2 / pixel-10px.woff2）

字体来源：Fusion Pixel Font（TakWolf，https://github.com/TakWolf/fusion-pixel-font）
授权：SIL Open Font License 1.1（可自由使用/嵌入/再分发，随软件附带许可证即可）

为什么用子集：
  完整 12px 简体中文版有 38213 个字形、近 1MB。全应用实际只用到 ~900 个字符，
  裁剪后 12px 版 156KB、10px 版 133KB，体积和加载速度都更友好。

用法：
    python build/make_font_subset.py            # 需要网络（首次会下载原始字体）
    python build/make_font_subset.py --offline  # 只用 build/.fontcache 里的缓存
"""
import os
import re
import io
import sys
import glob
import zipfile
import shutil
import base64
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, 'build', '.fontcache')
OUT = os.path.join(ROOT, 'fonts')
RELEASE = '2026.11.10'
BASE = ('https://github.com/TakWolf/fusion-pixel-font/releases/download/%s/'
        'fusion-pixel-font-%s-proportional-ttf.woff2-v%s.zip')

# 应用源码目录（用于收集实际用到的字符）
SRC_GLOBS = ['index.html', 'css/app.css', 'manifest.json', 'sw.js',
             'js/**/*.js', 'data/*.js']

# 额外的符号字形：源码里出现但字体子集要额外补上的
EXTRA = '▦◆◇'

# 不进入子集的字符（emoji 走系统字体回退；但我们已用像素符号替换）
SKIP = set('\r\n\t')


def log(msg):
    print(msg)


def download(url, dest):
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    req = urllib.request.Request(url, headers={'User-Agent': 'pixelizer-build'})
    with urllib.request.urlopen(req, timeout=300) as r, open(dest, 'wb') as f:
        shutil.copyfileobj(r, f)


def fetch_full_font(px, offline=False):
    """取回 12px / 10px 的简体中文 proportional woff2，返回本地路径"""
    os.makedirs(CACHE, exist_ok=True)
    out = []
    for size in (12, 10):
        name = 'fusion-pixel-%dpx-proportional-zh_hans.ttf.woff2' % size
        cached = os.path.join(CACHE, name)
        if not os.path.exists(cached):
            if offline:
                raise SystemExit('缺少缓存字体：%s（去掉 --offline 联网下载）' % cached)
            zpath = os.path.join(CACHE, 'fusion%d.zip' % size)
            if not os.path.exists(zpath):
                url = BASE % (size, size, RELEASE)
                log('下载：%s' % url)
                download(url, zpath)
            with zipfile.ZipFile(zpath) as z:
                with z.open('fusion-pixel-%dpx-proportional-zh_hans.ttf.woff2' % size) as src:
                    data = src.read()
            with open(cached, 'wb') as f:
                f.write(data)
        out.append(cached)
    return out


def collect_chars():
    """收集应用里真正用到的字符"""
    chars = set()
    for pat in SRC_GLOBS:
        for path in glob.glob(os.path.join(ROOT, pat), recursive=True):
            if not os.path.isfile(path):
                continue
            with io.open(path, encoding='utf-8') as f:
                s = f.read()
            for ch in s:
                if ch in SKIP:
                    continue
                if ord(ch) < 0x20:
                    continue
                chars.add(ch)
    # 基础 ASCII 可打印字符全部保留
    for c in range(0x20, 0x7F):
        chars.add(chr(c))
    # 常用中文标点/符号
    chars.update('　·—…×÷±°′″§№©®™←→↑↓↔↕※¥¢£€‰′″‰')
    chars.update(EXTRA)
    return chars


def subset(src_woff2, dst_woff2, chars):
    from fontTools.ttLib import TTFont
    from fontTools import subset

    font = TTFont(src_woff2)
    opts = subset.Options()
    opts.desubroutinize = True
    opts.layout_features = ['*']
    opts.name_IDs = ['*']
    opts.name_legacy = True
    opts.notdef_outline = True
    opts.recalc_bounds = True
    opts.drop_tables += ['DSIG']
    opts.hinting = True
    opts.glyph_names = False

    subsetter = subset.Subsetter(options=opts)
    subsetter.populate(text=''.join(sorted(chars)))
    subsetter.subset(font)

    font.flavor = 'woff2'
    font.save(dst_woff2)

    # 覆盖率自检
    font2 = TTFont(dst_woff2)
    cmap = {}
    for t in font2['cmap'].tables:
        cmap.update(t.cmap)
    missing = sorted(c for c in chars if ord(c) not in cmap)
    return len(cmap), missing


def main():
    try:
        sys.stdout.reconfigure(encoding='utf-8')
    except Exception:
        pass
    offline = '--offline' in sys.argv
    chars = collect_chars()
    log('应用实际字符：%d 个' % len(chars))

    srcs = fetch_full_font(12, offline)
    if not os.path.isdir(OUT):
        os.makedirs(OUT)

    jobs = [(srcs[0], os.path.join(OUT, 'pixel-12px.woff2'), 12),
            (srcs[1], os.path.join(OUT, 'pixel-10px.woff2'), 10)]

    for src, dst, px in jobs:
        n, missing = subset(src, dst, chars)
        size = os.path.getsize(dst)
        log('%dpx 子集：%d 字形  %.1f KB  →  %s'
            % (px, n, size / 1024.0, os.path.relpath(dst, ROOT).replace('\\', '/')))
        if missing:
            log('  ⚠ 字体未覆盖 %d 个字符：%s'
                % (len(missing), ''.join(c for c in missing if c.isprintable())))

    # 许可证
    lic = os.path.join(CACHE, 'OFL.txt')
    dst_lic = os.path.join(OUT, 'LICENSE-OFL.txt')
    if os.path.exists(lic):
        shutil.copyfile(lic, dst_lic)
        log('许可证：%s' % os.path.relpath(dst_lic, ROOT).replace('\\', '/'))
    else:
        log('⚠ 未找到 OFL.txt，请手动把字体许可证放进 fonts/')


if __name__ == '__main__':
    main()
