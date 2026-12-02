#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
make_announcement.py — 从 data/releases.js 生成各类公告文档

单一数据源：所有公告内容都从 data/releases.js 读取，
保证应用内弹窗、仓库文档、GitHub Release 正文三者永不脱节。

用法：
    python build/make_announcement.py              # 生成全部
    python build/make_announcement.py --release    # 只输出 Release 正文到 stdout

产出：
    docs/announcements/v<版本>.md    每个版本的独立公告
    docs/announcements/README.md     公告索引
    CHANGELOG.md                     自动同步的更新日志
    ANNOUNCEMENT.md                  仓库首页可见的「最新更新」
"""
import os
import re
import io
import sys
import json

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ANN_DIR = os.path.join(ROOT, 'docs', 'announcements')

TYPE_LABEL = {
    'new': '新增',
    'improve': '优化',
    'fix': '修复',
    'break': '注意',
}
TYPE_ORDER = ['new', 'improve', 'fix', 'break']

# 应用内弹窗使用 HTML，Markdown 需要转换为等价语法
HTML_TO_MD = [
    (r'<b>(.*?)</b>', r'**\1**'),
    (r'<strong>(.*?)</strong>', r'**\1**'),
    (r'<i>(.*?)</i>', r'*\1*'),
    (r'<em>(.*?)</em>', r'*\1*'),
    (r'<code>(.*?)</code>', r'`\1`'),
]


def md(text):
    """把内置的少量 HTML 标签转换为 Markdown"""
    out = text
    for pat, rep in HTML_TO_MD:
        out = re.sub(pat, rep, out)
    return out


def read(path):
    with io.open(path, 'r', encoding='utf-8') as f:
        return f.read()


def write(path, text):
    d = os.path.dirname(path)
    if d and not os.path.isdir(d):
        os.makedirs(d)
    with io.open(path, 'w', encoding='utf-8', newline='\n') as f:
        f.write(text)


# ----------------------------------------------------------------------
# 解析 data/releases.js（只取结构化字段，不执行 JS）
# ----------------------------------------------------------------------
def parse_releases():
    src = read(os.path.join(ROOT, 'data', 'releases.js'))

    # APP_VERSION
    m = re.search(r"PX\.APP_VERSION\s*=\s*'([^']+)'", src)
    app_version = m.group(1) if m else '1.00'

    # RELEASES 数组：按 version 切块
    start = src.index('PX.RELEASES')
    body = src[start:]

    releases = []
    # 每个块从 { version: '...' 开始
    for m in re.finditer(r"\{\s*version:\s*'([^']+)'", body):
        vstart = m.start()
        # 找到与该块配对的结尾：下一个 { version: 或数组结束
        # 注意：{ 与 version 之间隔着换行，不能用字面量 "{ version:" 匹配，
        # 必须用 \s* 的正则去定位下一个版本块，否则 nxt 恒为 -1，
        # 导致每个版本的 items 累积了后面所有版本的内容。
        nxt_m = re.search(r"\{\s*version:\s*'", body[m.end():])
        nxt = m.end() + nxt_m.start() if nxt_m else -1
        end = body.find("\n  ]", m.end())
        if nxt != -1 and (end == -1 or nxt < end):
            chunk = body[vstart:nxt]
        else:
            chunk = body[vstart:end if end != -1 else len(body)]

        version = re.search(r"version:\s*'([^']+)'", chunk).group(1)
        date = (re.search(r"date:\s*'([^']+)'", chunk) or [None, ''])[1] \
            if re.search(r"date:\s*'([^']+)'", chunk) else ''
        title = (re.search(r"title:\s*'([^']*)'", chunk) or [None, ''])[1] \
            if re.search(r"title:\s*'([^']*)'", chunk) else ''
        update = (re.search(r"update:\s*'([^']*)'", chunk) or [None, None])[1] \
            if re.search(r"update:\s*'([^']*)'", chunk) else None

        items = []
        for im in re.finditer(
                r"\{\s*type:\s*'(\w+)'\s*,\s*text:\s*'((?:[^'\\]|\\.)*)'\s*\}", chunk):
            items.append({'type': im.group(1), 'text': im.group(2).replace("\\'", "'")})

        releases.append({
            'version': version, 'date': date, 'title': title,
            'update': update, 'items': items,
        })

    return app_version, releases


# ----------------------------------------------------------------------
# Markdown 渲染
# ----------------------------------------------------------------------
def render_groups(items):
    """按类型分组输出 Markdown 列表"""
    out = []
    for t in TYPE_ORDER:
        group = [i for i in items if i['type'] == t]
        if not group:
            continue
        out.append('**%s**\n' % TYPE_LABEL.get(t, t))
        for i in group:
            out.append("- %s" % md(i["text"].strip()))
        out.append('')
    return '\n'.join(out)


def render_version_md(rel, is_latest=False):
    lines = []
    head = 'v%s' % rel['version']
    tag = ' — %s' % rel['title'] if rel['title'] else ''
    lines.append('# %s%s\n' % (head, tag))
    lines.append('> 发布日期：%s\n' % (rel['date'] or '未注明'))
    if is_latest:
        lines.append('> 这是当前最新版本。\n')
    lines.append('')

    if rel['update']:
        lines.append('## 如何更新\n')
        lines.append(rel['update'].strip())
        lines.append('')
    elif is_latest:
        lines.append('## 如何更新\n')
        lines.append('解压新的发行包覆盖旧文件即可，参数预设不受影响。')
        lines.append('也可以继续使用网页版单文件，'
                     '[前往下载最新版](https://github.com/1517862878/-/releases/latest)。')
        lines.append('')

    lines.append('## 变更内容\n')
    lines.append(render_groups(rel['items']))
    lines.append('')
    return '\n'.join(lines)


def render_latest_announcement(releases):
    """仓库首页可见的「最新更新」摘要"""
    if not releases:
        return '# 暂无更新\n'
    rel = releases[0]
    lines = []
    lines.append('# 更新公告\n')
    lines.append('**当前版本 v%s** · %s%s\n' % (
        rel['version'], rel['date'],
        (' · ' + rel['title']) if rel['title'] else ''))
    lines.append('[下载最新版](https://github.com/1517862878/-/releases/latest) · '
                 '[完整更新日志](CHANGELOG.md) · '
                 '[历史公告](docs/announcements/README.md)\n')
    lines.append('---\n')

    if rel['update']:
        lines.append('## 如何更新\n')
        lines.append(rel['update'].strip() + '\n')
    else:
        lines.append('## 如何更新\n')
        lines.append('解压新的发行包覆盖旧文件即可，参数预设不受影响。'
                     '也可以继续使用网页版单文件，双击即用。\n')

    lines.append('## 本次更新\n')
    lines.append(render_groups(rel['items']))

    if len(releases) > 1:
        lines.append('---\n')
        lines.append('## 往期版本\n')
        for r in releases[1:]:
            lines.append('- [v%s](docs/announcements/v%s.md) · %s%s' % (
                r['version'], r['version'], r['date'],
                (' · ' + r['title']) if r['title'] else ''))
        lines.append('')
    return '\n'.join(lines)


def render_changelog(releases):
    lines = []
    lines.append('# 更新日志\n')
    lines.append('本项目遵循 [语义化版本](https://semver.org/lang/zh-CN/)。\n')
    lines.append('> 本文件由 `build/make_announcement.py` 从 `data/releases.js` 自动生成，'
                 '请勿手工编辑。\n')
    lines.append('---\n')

    for idx, rel in enumerate(releases):
        lines.append('## [v%s] — %s\n' % (rel['version'], rel['date']))
        if rel['title']:
            lines.append('**%s**\n' % rel['title'])
        lines.append(render_groups(rel['items']))
        if idx == 0:
            lines.append('> 最新版本 · '
                         '[下载](https://github.com/1517862878/-/releases/latest)\n')
        lines.append('---\n')
    return '\n'.join(lines)


def render_index(releases):
    lines = []
    lines.append('# 更新公告归档\n')
    lines.append('每个版本一份独立公告，方便回顾。')
    lines.append('应用内的「更新公告」弹窗与此处内容一致，'
                 '数据源都是 `data/releases.js`。\n')
    lines.append('| 版本 | 日期 | 主题 |')
    lines.append('| --- | --- | --- |')
    for r in releases:
        lines.append('| [v%s](v%s.md) | %s | %s |' % (
            r['version'], r['version'], r['date'], r['title'] or '—'))
    lines.append('')
    return '\n'.join(lines)


def render_release_body(rel):
    """GitHub Release 正文（纯 markdown，含更新方式）"""
    lines = []
    lines.append('## v%s%s\n' % (rel['version'],
                                  (' — ' + rel['title']) if rel['title'] else ''))
    lines.append('> %s\n' % rel['date'])
    lines.append('---\n')
    lines.append('### 如何更新\n')
    if rel['update']:
        lines.append(rel['update'].strip() + '\n')
    else:
        lines.append('**桌面版可以直接在软件内更新**：顶栏点版本号 →「检查更新」'
                     '→「立即更新」，只下载约 220 KB 应用代码，'
                     '自动校验替换并重启，参数预设不受影响。\n')
        lines.append('| 情形 | 做法 |')
        lines.append('| --- | --- |')
        lines.append('| 用桌面版 | 软件内一键更新（推荐），或手动解压新 zip |')
        lines.append('| 用网页版 | 用新的 `pixelizer-*.html` 替换旧文件 |')
        lines.append('| 全新安装 | 直接解压新包，双击 `像素工坊.exe` |')
        lines.append('')
    lines.append('---\n')
    lines.append('### 本次变更\n')
    lines.append(render_groups(rel['items']))
    return '\n'.join(lines)


def main():
    try:
        sys.stdout.reconfigure(encoding='utf-8')
    except Exception:
        pass
    app_version, releases = parse_releases()

    if not releases:
        print('✗ data/releases.js 中没有解析到任何版本记录')
        return 1

    if '--release' in sys.argv:
        # 只输出最新版 Release 正文，供 gh release create 使用
        sys.stdout.write(render_release_body(releases[0]))
        return 0

    if not os.path.isdir(ANN_DIR):
        os.makedirs(ANN_DIR)

    # 1. 每个版本的独立公告
    for i, rel in enumerate(releases):
        p = os.path.join(ANN_DIR, 'v%s.md' % rel['version'])
        write(p, render_version_md(rel, is_latest=(i == 0)))
        print('✓ docs/announcements/v%s.md' % rel['version'])

    # 2. 公告索引
    write(os.path.join(ANN_DIR, 'README.md'), render_index(releases))
    print('✓ docs/announcements/README.md')

    # 3. 仓库首页可见的最新增量
    write(os.path.join(ROOT, 'ANNOUNCEMENT.md'), render_latest_announcement(releases))
    print('✓ ANNOUNCEMENT.md')

    # 4. CHANGELOG
    write(os.path.join(ROOT, 'CHANGELOG.md'), render_changelog(releases))
    print('✓ CHANGELOG.md')

    print('\n当前版本: v%s' % app_version)
    print('版本数  : %d' % len(releases))
    return 0


if __name__ == '__main__':
    sys.exit(main())
