#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
build.py — 把多文件工程内联为单个 HTML（便于分发）

用法：
    python build.py                 # 输出 dist/pixelizer-1.00.html
    python build.py --version 1.00  # 指定版本号

单文件版与多文件版共用同一套源码，功能完全一致：
CSS 内联为 <style>，所有 JS 内联为 <script>，按原顺序拼接。
"""
import os
import re
import sys
import io

ROOT = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(ROOT, 'dist')


def read(path):
    with io.open(path, 'r', encoding='utf-8') as f:
        return f.read()


def inline_fonts(css, css_dir):
    """把 CSS 里的 url(...woff2) 换成 base64 data URI

    单文件发行版必须自带字体，否则会退回系统字体、丢掉像素风格。
    """
    import base64

    def repl(m):
        url = m.group(2).strip().strip('\'"')
        if url.startswith('data:'):
            return m.group(0)
        path = os.path.normpath(os.path.join(ROOT, css_dir, url))
        if not os.path.isfile(path):
            print('提示: 找不到字体 %s，跳过内联' % url)
            return m.group(0)
        with open(path, 'rb') as f:
            b64 = base64.b64encode(f.read()).decode('ascii')
        return 'url("data:font/woff2;base64,%s")' % b64

    return re.sub(r'(url\()([^)]*?)(\))', repl, css)


def main():
    version = '1.00'
    args = sys.argv[1:]
    if '--version' in args:
        i = args.index('--version')
        if i + 1 < len(args):
            version = args[i + 1]

    # 版本号唯一来源：data/releases.js
    rel_src = read(os.path.join(ROOT, 'data', 'releases.js'))
    m = re.search(r"PX\.APP_VERSION\s*=\s*'([^']+)'", rel_src)
    if m:
        app_version = m.group(1)
        if app_version != version:
            print('提示: 使用 data/releases.js 中的版本号 v%s（命令行传入 v%s 已忽略）'
                  % (app_version, version))
        version = app_version

    html = read(os.path.join(ROOT, 'index.html'))

    # ---- 1. 内联 CSS ----
    def css_repl(m):
        href = m.group(1)
        css = read(os.path.join(ROOT, href))
        # 防御：CSS 里不能出现 </style>
        css = css.replace('</style', '<\\/style')
        # 字体文件内联成 data URI，保证单文件版也能显示像素字体
        css = inline_fonts(css, os.path.dirname(href))
        return '<style>\n/* ===== ' + href + ' ===== */\n' + css + '\n</style>'

    html, n_css = re.subn(
        r'<link\s+rel="stylesheet"\s+href="([^"]+)"\s*/>',
        css_repl, html)
    if n_css != 1:
        raise SystemExit('期望内联 1 个 CSS，实际 %d 个' % n_css)

    # ---- 2. 内联 JS（按原顺序） ----
    inlined = []

    def js_repl(m):
        src = m.group(1)
        code = read(os.path.join(ROOT, src))
        # 防御：脚本里不能出现 </script>，否则会提前闭合
        if '</script' in code.lower():
            code = code.replace('</script', '<\\/script')
        inlined.append(src)
        return '<script>\n/* ===== ' + src + ' ===== */\n' + code + '\n</script>'

    html, n_js = re.subn(r'<script\s+src="([^"]+)"></script>', js_repl, html)
    if n_js == 0:
        raise SystemExit('没有找到可内联的 <script src>')

    # ---- 3. 注入版本信息 ----
    html = html.replace(
        '<title>像素工坊 Pixelizer — 批量图片转像素图</title>',
        '<title>像素工坊 Pixelizer v%s — 批量图片转像素图</title>' % version)
    banner = (
        '<!--\n'
        '  像素工坊 Pixelizer v%s\n'
        '  单文件发行版（由 build.py 从多文件源码内联生成）\n'
        '  https://github.com/1517862878/-\n'
        '  零依赖 · 离线可用 · 双击即运行\n'
        '-->\n' % version)
    html = html.replace('<!DOCTYPE html>', '<!DOCTYPE html>\n' + banner, 1)

    # ---- 4. 写出 ----
    if not os.path.isdir(DIST):
        os.makedirs(DIST)

    out_name = 'pixelizer-%s.html' % version
    out_path = os.path.join(DIST, out_name)
    with io.open(out_path, 'w', encoding='utf-8', newline='\n') as f:
        f.write(html)

    size = os.path.getsize(out_path)
    print('内联 CSS : 1 个')
    print('内联 JS  : %d 个' % n_js)
    for s in inlined:
        print('           - ' + s)
    print('输出     : dist/%s  (%.1f KB)' % (out_name, size / 1024.0))
    print('版本     : v%s' % version)


if __name__ == '__main__':
    main()
