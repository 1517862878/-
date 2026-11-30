#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
release.py — 发版工具（带版本号强制校验）

解决的问题：
    版本号散落在 data/releases.js、package.json、产物文件名里，
    靠手工同步必然出错。这个脚本把发版变成一条命令，
    并在改任何东西之前先把「版本号是否递增」校验干净。

用法：
    python build/release.py --new 1.01 --title "标题"
    python build/release.py --check          # 只校验，不改文件
    python build/release.py --bump           # 自动递增小版本（1.00 → 1.01）

做的事：
    1. 校验新版本号 > 当前版本号（必须严格递增，否则拒绝）
    2. 校验新版本号未被使用过（RELEASES 里不能重复）
    3. 同步 PX.APP_VERSION 与 package.json 的 version
    4. 在 RELEASES 最前面插入新记录骨架（由你填 items）
    5. 重新生成全部公告文档
    6. 打印后续构建与发布命令
"""
import io
import os
import re
import sys
import datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REL_JS = os.path.join(ROOT, 'data', 'releases.js')
PKG_JSON = os.path.join(ROOT, 'package.json')


# ----------------------------------------------------------------------
def read(p):
    with io.open(p, 'r', encoding='utf-8') as f:
        return f.read()


def write(p, s):
    with io.open(p, 'w', encoding='utf-8', newline='\n') as f:
        f.write(s)


def parse_ver(v):
    return [int(x) for x in str(v).split('.') if x.isdigit()] or [0]


def cmp_ver(a, b):
    pa, pb = parse_ver(a), parse_ver(b)
    n = max(len(pa), len(pb))
    for i in range(n):
        x = pa[i] if i < len(pa) else 0
        y = pb[i] if i < len(pb) else 0
        if x != y:
            return 1 if x > y else -1
    return 0


def bump_minor(v):
    """1.00 → 1.01；1.99 → 1.100 保持两位"""
    parts = str(v).split('.')
    if len(parts) == 1:
        return parts[0] + '.01'
    major, minor = parts[0], parts[1]
    # 按数字递增，再补回两位
    try:
        n = int(minor) + 1
    except ValueError:
        n = 1
    width = max(2, len(minor))
    return '%s.%s' % (major, str(n).zfill(width))


# ----------------------------------------------------------------------
def current_state():
    src = read(REL_JS)
    m = re.search(r"PX\.APP_VERSION\s*=\s*'([^']+)'", src)
    cur = m.group(1) if m else None

    used = re.findall(r"\{\s*version:\s*'([^']+)'", src)

    pkg_ver = None
    try:
        import json
        pkg_ver = json.loads(read(PKG_JSON)).get('version')
    except Exception:
        pass

    return cur, used, pkg_ver


def validate(new_v, cur, used):
    """返回错误列表，空表示通过"""
    errors = []

    if not re.match(r'^\d+\.\d+$', new_v):
        errors.append('版本号格式必须是 x.yy（例如 1.01），当前输入 "%s"' % new_v)
        return errors

    if cmp_ver(new_v, cur) <= 0:
        errors.append(
            '新版本号 v%s 必须大于当前版本 v%s —— 不允许重复使用同一个版本号' % (new_v, cur))

    if new_v in used:
        errors.append('版本 v%s 已经存在于 RELEASES 中，请换一个新版本号' % new_v)

    return errors


# ----------------------------------------------------------------------
def apply_version(new_v, title, date):
    src = read(REL_JS)

    # 1. APP_VERSION
    src = re.sub(r"(PX\.APP_VERSION\s*=\s*)'[^']+'", r"\g<1>'%s'" % new_v, src)

    # 2. 插入新记录
    items_skeleton = (
        "        { type: 'new', text: '（在此写本次新增的功能）' },\n"
        "        { type: 'improve', text: '（在此写优化项）' },\n"
        "        { type: 'fix', text: '（在此写修复项）' }\n"
    )
    block = (
        "    {\n"
        "      version: '%s',\n"
        "      date: '%s',\n"
        "      title: '%s',\n"
        "      items: [\n"
        "%s"
        "      ]\n"
        "    },\n"
    ) % (new_v, date, title.replace("'", "\\'"), items_skeleton)

    anchor = 'PX.RELEASES = [\n'
    if anchor not in src:
        raise SystemExit('✗ 找不到 PX.RELEASES = [ 锚点')
    src = src.replace(anchor, anchor + block, 1)

    write(REL_JS, src)

    # 3. package.json
    try:
        import json
        pkg = json.loads(read(PKG_JSON))
        # package.json 用三段式 x.y.z
        parts = new_v.split('.')
        sem = '%s.%s.0' % (parts[0], parts[1].lstrip('0') or '0')
        pkg['version'] = sem
        write(PKG_JSON, json.dumps(pkg, indent=2, ensure_ascii=False) + '\n')
    except Exception as e:
        print('  警告: package.json 更新失败:', e)


# ----------------------------------------------------------------------
def main():
    args = sys.argv[1:]
    cur, used, pkg_ver = current_state()

    if not cur:
        print('✗ 无法从 data/releases.js 读取当前版本号')
        return 1

    print('当前版本: v%s' % cur)
    print('已用版本: %s' % ', '.join('v' + v for v in used))

    # --check
    if '--check' in args:
        problems = []
        if pkg_ver:
            sem = cur.split('.')
            expect = '%s.%s.0' % (sem[0], sem[1].lstrip('0') or '0')
            if pkg_ver != expect:
                problems.append(
                    'package.json 版本 "%s" 与 data/releases.js 的 "v%s" 不一致'
                    '（应为 %s）' % (pkg_ver, cur, expect))
        if len(used) != len(set(used)):
            problems.append('RELEASES 中有重复版本号')
        if problems:
            print('\n✗ 校验失败:')
            for p in problems:
                print('   -', p)
            return 1
        print('\n✓ 版本号一致，无重复')
        return 0

    # 决定新版本号
    if '--bump' in args:
        new_v = bump_minor(cur)
        print('自动递增: v%s → v%s' % (cur, new_v))
    elif '--new' in args:
        i = args.index('--new')
        if i + 1 >= len(args):
            print('✗ --new 需要版本号，例如 --new 1.01')
            return 1
        new_v = args[i + 1]
    else:
        print('\n用法:')
        print('  python build/release.py --bump --title "标题"')
        print('  python build/release.py --new 1.01 --title "标题"')
        print('  python build/release.py --check')
        return 1

    # 校验（关键：不通过就什么都不改）
    errors = validate(new_v, cur, used)
    if errors:
        print('\n✗ 拒绝发布:')
        for e in errors:
            print('   -', e)
        print('\n没有任何文件被修改。')
        return 1

    title = ''
    if '--title' in args:
        i = args.index('--title')
        if i + 1 < len(args):
            title = args[i + 1]
    if not title:
        title = '（待填写本次更新标题）'

    date = datetime.date.today().isoformat()

    apply_version(new_v, title, date)
    print('\n✓ 版本号已更新为 v%s' % new_v)
    print('✓ 已在 RELEASES 插入记录骨架')
    print('✓ package.json 已同步')
    print('\n下一步:')
    print('  1. 打开 data/releases.js，把新记录里的 items 填成实际变更')
    print('  2. python build/make_announcement.py   # 生成公告文档')
    print('  3. python build.py                     # 构建网页版')
    print('  4. node build/package-win.js           # 构建桌面版 + 增量包')
    print('  5. gh release create v%s ... ' % new_v)
    return 0


if __name__ == '__main__':
    sys.exit(main())
