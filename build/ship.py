#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
ship.py — 一键发版流水线（版本号自动递增）

解决的问题：
    以前发版要手工跑 5 条命令，容易漏步骤或忘改版本号。
    这个脚本把「改版本号 → 生成公告 → 构建 → 测试」串成一条命令，
    并且在推送和发行之前**停下来等确认**。

用法：
    python build/ship.py --title "本次更新标题"          # 准备（不推送）
    python build/ship.py --title "..." --bump-to 3.02   # 指定版本号
    python build/ship.py --title "..." --push           # 准备 + 推送 + 发行

不带 --push 时只做到「本地构建完成、测试全绿」，
然后打印待执行的推送命令，由你确认后手动执行（或加 --push 重跑）。
"""
import io
import os
import re
import sys
import subprocess
import datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REL_JS = os.path.join(ROOT, 'data', 'releases.js')
PKG_JSON = os.path.join(ROOT, 'package.json')
DIST = os.path.join(ROOT, 'dist')

# Windows 控制台默认 GBK，统一用 UTF-8 输出避免 UnicodeEncodeError
try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass


def read(p):
    with io.open(p, 'r', encoding='utf-8') as f:
        return f.read()


def write(p, s):
    with io.open(p, 'w', encoding='utf-8', newline='\n') as f:
        f.write(s)


def run(cmd, check=True, capture=False):
    """执行子命令，返回 (ok, output)"""
    print('\n$ ' + ' '.join(cmd))
    try:
        r = subprocess.run(
            cmd, cwd=ROOT,
            stdout=subprocess.PIPE if capture else None,
            stderr=subprocess.STDOUT if capture else None,
            text=True, encoding='utf-8', errors='replace',
        )
    except FileNotFoundError as e:
        print('✗ 命令不存在: %s' % e)
        return False, ''
    out = r.stdout or ''
    if capture and out:
        print(out.rstrip())
    ok = r.returncode == 0
    if not ok and check:
        print('✗ 命令失败（退出码 %d）' % r.returncode)
    return ok, out


def find_python():
    return sys.executable or 'python'


def find_node():
    """优先用 PATH 里的 node；找不到就回退到 DSH 自带运行时。"""
    for exe in ('node', 'node.exe'):
        try:
            r = subprocess.run([exe, '--version'], capture_output=True, text=True)
            if r.returncode == 0:
                return exe
        except FileNotFoundError:
            continue
    # DSH 自带 Node 运行时（Windows 桌面版没有系统级 node）
    home = os.path.expanduser('~')
    candidates = [
        os.path.join(home, '.dsh', 'dsh-runtimes', 'dsh-primary-runtime',
                     'dependencies', 'node', 'bin', 'node.exe'),
        os.path.join(os.environ.get('LOCALAPPDATA', ''), '.dsh', 'dsh-runtimes',
                     'dsh-primary-runtime', 'dependencies', 'node', 'bin', 'node.exe'),
    ]
    for c in candidates:
        if os.path.isfile(c):
            return c
    return 'node'


def current_version():
    src = read(REL_JS)
    m = re.search(r"PX\.APP_VERSION\s*=\s*'([^']+)'", src)
    return m.group(1) if m else None


def count_release_items():
    """统计最新版本的条目数（判断骨架是否还没填）"""
    src = read(REL_JS)
    start = src.index('PX.RELEASES')
    body = src[start:]
    m = re.search(r"\{\s*version:\s*'([^']+)'", body)
    if not m:
        return 0, None
    ver = m.group(1)
    nxt = re.search(r"\{\s*version:\s*'", body[m.end():])
    end = m.end() + nxt.start() if nxt else len(body)
    return len(re.findall(r"\{\s*type:\s*'", body[m.start():end])), ver


def main():
    args = sys.argv[1:]
    title = ''
    if '--title' in args:
        i = args.index('--title')
        if i + 1 < len(args):
            title = args[i + 1]
    bump_to = ''
    if '--bump-to' in args:
        i = args.index('--bump-to')
        if i + 1 < len(args):
            bump_to = args[i + 1]
    do_push = '--push' in args
    do_resume = '--resume' in args or '--no-bump' in args

    py = find_python()
    node = find_node()

    print('=' * 56)
    print(' 像素工坊 · 一键发版流水线')
    print('=' * 56)

    cur = current_version()
    print('\n当前版本: v%s' % cur)

    # ---------- 1. 递增版本号 ----------
    # 已经在上一轮准备好（版本已递增、条目已填、tag 已打）时，
    # --push 不应该再递增一次，否则会凭空多出一个空版本。
    # 判定：最新记录没有占位条目，且本地已存在同名 tag → 视为「续跑」。
    if '--push' in args and not do_resume:
        n_items, ver = count_release_items()
        placeholder = '（在此写本次新增的功能）'
        already = (placeholder not in read(REL_JS)) and ver \
            and os.path.isdir(os.path.join(ROOT, '.git')) \
            and subprocess.run(['git', 'tag', '-l', 'v' + ver],
                               cwd=ROOT, capture_output=True).stdout.decode().strip()
        if already:
            do_resume = True
            print('\n检测到 v%s 已准备就绪，--push 将直接续跑发布。' % ver)

    if do_resume:
        print('\n[1/6] 递增版本号   （--resume：沿用当前版本 v%s）' % cur)
    else:
        print('\n[1/6] 递增版本号')
        cmd = [py, os.path.join('build', 'release.py')]
        if bump_to:
            cmd += ['--new', bump_to]
        else:
            cmd += ['--bump']
        if title:
            cmd += ['--title', title]
        ok, _ = run(cmd)
        if not ok:
            print('\n✗ 版本号递增失败，流水线中止（未做任何后续改动）')
            return 1
    new_v = current_version()
    print('→ 新版本: v%s' % new_v)

    # ---------- 2. 提示填写变更条目 ----------
    n_items, ver = count_release_items()
    placeholder = '（在此写本次新增的功能）'
    if placeholder in read(REL_JS):
        print('\n[2/6] 变更条目检查')
        print('⚠ data/releases.js 里还有占位条目没填。')
        print('  请打开 data/releases.js，把 v%s 记录里的 items 改成实际变更，' % new_v)
        print('  然后重新运行本脚本并加 --resume（沿用已递增的版本号，不会再加一次）。')
        return 2
    print('\n[2/6] 变更条目检查   ✓ 共 %d 条' % n_items)

    # ---------- 3. 生成公告文档 ----------
    print('\n[3/6] 生成公告文档')
    ok, _ = run([py, os.path.join('build', 'make_announcement.py')])
    if not ok:
        return 1

    # ---------- 4. 构建产物 ----------
    print('\n[4/6] 构建产物')
    ok, _ = run([py, 'build.py'])
    if not ok:
        return 1
    ok, _ = run([node, os.path.join('build', 'package-win.js')])
    if not ok:
        return 1
    # 源码包
    src_zip = os.path.join('dist', 'pixelizer-v%s-source.zip' % new_v)
    ok, _ = run(['git', 'archive', 'HEAD', '-o', src_zip,
                 '--prefix=pixelizer-v%s/' % new_v])
    if not ok:
        print('⚠ 源码包生成失败（不影响后续，可稍后手动生成）')

    # ---------- 5. 测试门禁 ----------
    print('\n[5/6] 测试门禁')
    test_files = sorted(
        os.path.join('test', f) for f in os.listdir(os.path.join(ROOT, 'test'))
        if f.endswith('.test.js'))
    failed = []
    for tf in test_files:
        ok, out = run([node, tf], check=False, capture=True)
        if not ok:
            failed.append(os.path.basename(tf))
    if failed:
        print('\n✗ 以下测试未通过：' + ', '.join(failed))
        print('  修复后重新运行本脚本。')
        return 1
    print('→ 全部 %d 个测试文件通过' % len(test_files))

    # ---------- 6. 提交 / 推送 / 发行 ----------
    print('\n[6/6] 提交与发布')
    ok, _ = run(['git', 'add', '-A'])
    if not ok:
        return 1
    msg = 'release: v%s%s' % (new_v, (' ' + title) if title else '')
    ok, _ = run(['git', 'commit', '-m', msg], check=False)
    if not ok:
        print('（没有新改动可提交，继续）')
    ok, _ = run(['git', 'tag', '-a', 'v' + new_v, '-m', msg], check=False)

    if not do_push:
        print('\n' + '=' * 56)
        print(' 准备完成，等待确认后才推送')
        print('=' * 56)
        print('\n以下产物已就绪（本地）：')
        for f in sorted(os.listdir(DIST)):
            if new_v in f:
                size = os.path.getsize(os.path.join(DIST, f))
                print('  dist/%-40s %8.1f KB' % (f, size / 1024.0))
        print('\n确认无误后，执行以下任一条：')
        print('  python build/ship.py --title "%s" --push' % (title or '发布说明'))
        print('  或手动：')
        print('    git push origin main && git push origin v%s' % new_v)
        print('    gh release create v%s --title "像素工坊 Pixelizer v%s" \\' % (new_v, new_v))
        print('      --notes-file dist/release-notes.md --latest \\')
        print('      dist/pixelizer-app-v%s.zip dist/pixelizer-v%s-win-x64.zip \\' % (new_v, new_v))
        print('      dist/pixelizer-%s.html dist/pixelizer-v%s-source.zip' % (new_v, new_v))
        return 0

    # ---- 推送 ----
    ok, _ = run(['git', 'push', 'origin', 'main'])
    if not ok:
        print('\n✗ 推送 main 失败（多为网络问题，稍后重试即可）')
        return 1
    ok, _ = run(['git', 'push', 'origin', 'v' + new_v])
    if not ok:
        print('\n✗ 推送 tag 失败')
        return 1

    # ---- Release 正文 ----
    notes = os.path.join('dist', 'release-notes.md')
    run([py, os.path.join('build', 'make_announcement.py'), '--release'],
        capture=True)
    # --release 走 stdout，这里重新写一份文件版
    try:
        r = subprocess.run(
            [py, os.path.join('build', 'make_announcement.py'), '--release'],
            cwd=ROOT, capture_output=True, text=True,
            encoding='utf-8', errors='replace')
        with io.open(os.path.join(ROOT, notes), 'w', encoding='utf-8', newline='\n') as f:
            f.write(r.stdout)
    except Exception as e:
        print('⚠ Release 正文生成失败: %s' % e)

    # ---- 创建 Release ----
    assets = [
        os.path.join('dist', 'pixelizer-app-v%s.zip' % new_v),
        os.path.join('dist', 'pixelizer-v%s-win-x64.zip' % new_v),
        os.path.join('dist', 'pixelizer-%s.html' % new_v),
        os.path.join('dist', 'pixelizer-v%s-source.zip' % new_v),
    ]
    assets = [a for a in assets if os.path.isfile(os.path.join(ROOT, a))]
    cmd = ['gh', 'release', 'create', 'v' + new_v,
           '--title', '像素工坊 Pixelizer v%s' % new_v,
           '--notes-file', notes, '--latest'] + assets
    ok, _ = run(cmd)
    if not ok:
        print('\n✗ 创建 Release 失败')
        return 1

    print('\n' + '=' * 56)
    print(' ✓ v%s 已发布' % new_v)
    print(' https://github.com/1517862878/-/releases/tag/v%s' % new_v)
    print('=' * 56)
    return 0


if __name__ == '__main__':
    sys.exit(main())
