#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
build/pixelize_type.py — 把 CSS 字号/字距归一到像素栅格

像素字体在非整数倍字号下会被插值，边缘发糊；小数 letter-spacing 也会把字推到半像素上。
本脚本把字号映射到 10 / 12 / 24 / 36 / 48 这些栅格倍数，并清掉小数字距。

一次性脚本：改完即可删除（保留在仓库里是为了说明字号映射的来由）。
"""
import io
import re
import sys

ROOT = r'E:\项目二 游戏\像素'
CSS = ROOT + r'\css\app.css'

# 选择器 -> 目标 font-size
SIZE = {
    '.logo': '24px',
    '.brand-txt h1': '12px',
    '.brand-txt h1 em': '10px',
    '.brand-txt p': '10px',
    '.btn': '12px',
    '.btn.tiny': '10px',
    '.mini': '10px',
    '.panel-head h2': '12px',
    '.panel-head h2 .sub': '10px',
    '.badge': '10px',
    '.dz-icon': '24px',
    '.dz-main': '12px',
    '.dz-sub': '10px',
    '.item-name': '12px',
    '.item-sub': '10px',
    '.item-x': '12px',
    '#progress-txt': '10px',
    '.hint': '10px',
    '.hint.tiny': '10px',
    '.seg > button': '12px',
    '.mini-sel': '12px',
    '.chk.mini': '12px',
    '.canvas-box .tag': '10px',
    '.stage-empty .se-icon': '48px',
    '.stage-empty p': '12px',
    '.stage-empty .se-sub': '12px',
    '.stage-info': '12px',
    '.grp > summary': '12px',
    '.grp > summary::before': '10px',
    '.field > label': '12px',
    '.field > label b': '10px',
    'select, input[type="text"], .txt': '12px',
    '.chk': '12px',
    '.slider-num > input.num': '12px',
    '.chip': '12px',
    '.tiny-note': '10px',
    '.preset-row .btn': '12px',
    '.version-btn': '12px',
    '.toast': '12px',
    '.announce-badge': '12px',
    '.announce-head h3': '12px',
    '.announce-x': '24px',
    '.announce-body': '12px',
    '.an-howto b': '12px',
    '.an-howto p': '12px',
    '.an-ver b': '12px',
    '.an-date': '10px',
    '.an-tagline': '12px',
    '.an-sep': '10px',
    '.an-glabel': '10px',
    '.upd-from': '12px',
    '.upd-arrow': '12px',
    '.upd-to': '24px',
    '.upd-status': '12px',
    '.upd-error': '12px',
    '.crop-info': '12px',
    '.layer-tools .btn': '10px',
    '.layer-row': '12px',
    '.layer-btn': '12px',
    '.layer-op-val': '10px',
    '.history-item': '12px',
    '.hist-count': '10px',
    '.pc-name': '12px',
    '.pc-desc': '10px',
    '.grp-desc': '10px',
    '.adv-hint': '10px',
    '.stage-empty .se-step': '12px',
    '.stage-empty .se-step b': '10px',
    '.welcome-close': '24px',
    '.welcome-hero': '36px',
    '.welcome-title': '24px',
    '.welcome-lead': '12px',
    '.welcome-steps li > b': '12px',
    '.welcome-steps strong': '12px',
    '.welcome-steps span': '10px',
    '.welcome-foot': '10px',
}

# 负字距会破坏像素栅格对齐（方块图标本该严丝合缝），一律清零
KEEP_LS = set()

# 走 10px 栅格的选择器
SMALL = [
    '.hint', '.tiny-note', '.dz-sub', '.item-sub', '.badge', '.pc-desc',
    '.grp-desc', '.adv-hint', '.welcome-foot', '.an-sep', '.an-date',
    '.an-glabel', '.hist-count', '.layer-op-val', '.canvas-box .tag',
    '.brand-txt h1 em', '.brand-txt p', '.hint.tiny', '#progress-txt',
    '.panel-head h2 .sub', '.layer-tools .btn', '.mini', '.btn.tiny',
    '.field > label b', '.stage-empty .se-step b', '.welcome-steps span',
    '.grp > summary::before',
]


def norm_sel(raw):
    """规范化选择器：去掉前置注释、合并空白"""
    s = re.sub(r'/\*.*?\*/', ' ', raw, flags=re.S)
    return ' '.join(s.split())


def main():
    src = io.open(CSS, encoding='utf-8').read()
    out = []
    pos = 0
    changed = []
    for m in re.finditer(r'([^{}]+)\{([^{}]*)\}', src):
        sel = norm_sel(m.group(1))
        body = m.group(2)
        if sel in SIZE:
            new_body, n = re.subn(r'font-size:\s*[^;]+;', 'font-size: %s;' % SIZE[sel], body)
            if n:
                changed.append(sel)
                body = new_body
        # 清小数字距
        if sel not in KEEP_LS:
            body2 = re.sub(r'letter-spacing:\s*[^;]+;', 'letter-spacing: 0;', body)
            body = body2
        out.append(src[pos:m.start()])
        out.append(m.group(1) + '{' + body + '}')
        pos = m.end()
    out.append(src[pos:])
    text = ''.join(out)

    # 追加 10px 栅格字体族规则（幂等：先清掉上次追加的块）
    marker = '/* ===========================================================\n   10px 栅格小字'
    i = text.find(marker)
    if i >= 0:
        text = text[:i].rstrip() + '\n'

    small_rules = '\n'.join(
        '%s {\n  font-family: "Pixel10", "Microsoft YaHei", system-ui, sans-serif;\n}'
        % s for s in SMALL)
    text += ('\n/* ===========================================================\n'
             '   10px 栅格小字（辅助说明 / 标签 / 状态）\n'
             '   =========================================================== */\n'
             + small_rules + '\n')

    io.open(CSS, 'w', encoding='utf-8', newline='\n').write(text)
    print('已调整 %d 个选择器的字号' % len(changed))
    miss = [s for s in SIZE if s not in changed]
    if miss:
        print('未匹配到（检查选择器是否变化）：%s' % ' | '.join(miss))


if __name__ == '__main__':
    main()
