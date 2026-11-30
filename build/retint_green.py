#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把界面里所有蓝色强调色统一替换为墨绿"""
import io
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CSS = os.path.join(ROOT, 'css', 'app.css')

# 蓝 -> 墨绿 对照表
MAP = [
    # 渐变 / 实色
    ('linear-gradient(180deg, #4fa9ff, #2b7fd4)', 'linear-gradient(180deg, var(--deep-1), var(--deep-2))'),
    ('linear-gradient(180deg, #63b4ff, #3189e0)', 'linear-gradient(180deg, #3ba384, #23775c)'),
    ('linear-gradient(180deg, #6bb6ff, #2b7fd4)', 'linear-gradient(180deg, #46b391, var(--deep-2))'),
    ('linear-gradient(90deg, #3ecf8e,#4fa9ff,#a78bfa,#f0b429,#ff6b6b)',
     'linear-gradient(90deg,#3ecf8e,#35a17c,#a78bfa,#f0b429,#ff6b6b)'),
    ('#4fa9ff', 'var(--accent)'),
    ('#2b7fd4', 'var(--accent-2)'),
    ('#6bb6ff', '#46b391'),
    ('#3189e0', '#23775c'),
    ('#1a5f9e', '#175840'),
    ('#7cc0ff', '#6fc4a5'),
    # rgba 蓝 -> 墨绿 rgba
    ('rgba(79,169,255,.5)', 'rgba(53,161,124,.5)'),
    ('rgba(79,169,255,.45)', 'rgba(53,161,124,.45)'),
    ('rgba(79,169,255,.55)', 'rgba(53,161,124,.55)'),
    ('rgba(79,169,255,.22)', 'rgba(53,161,124,.22)'),
    ('rgba(79,169,255,.95)', 'rgba(53,161,124,.95)'),
    ('rgba(79,169,255,.16)', 'rgba(53,161,124,.16)'),
    ('rgba(79,169,255,.14)', 'rgba(53,161,124,.14)'),
    ('rgba(79,169,255,.13)', 'rgba(53,161,124,.13)'),
    ('rgba(79,169,255,.10)', 'rgba(53,161,124,.10)'),
    ('rgba(79,169,255,.1)', 'rgba(53,161,124,.1)'),
    ('rgba(79,169,255,.07)', 'rgba(53,161,124,.07)'),
    ('rgba(79,169,255,.08)', 'rgba(53,161,124,.08)'),
    ('rgba(79,169,255,0)', 'rgba(53,161,124,0)'),
]

with io.open(CSS, 'r', encoding='utf-8') as f:
    src = f.read()

changed = 0
for a, b in MAP:
    n = src.count(a)
    if n:
        src = src.replace(a, b)
        changed += n
        print('  %-52s -> %s  (%d)' % (a, b, n))

# 「批量导出 ZIP」原本的亮绿改成墨绿，和全站强调色一致
src = src.replace(
    '.btn.accent {\n  background: linear-gradient(180deg, #2fbf83, #1f9567);\n  border-color: #1f9567;',
    '.btn.accent {\n  background: linear-gradient(180deg, var(--deep-1), var(--deep-2));\n  border-color: var(--deep-2);')
src = src.replace(
    '.btn.accent:hover { background: linear-gradient(180deg, #35d492, #23a472); }',
    '.btn.accent:hover { background: linear-gradient(180deg, #3ba384, #23775c); }')

with io.open(CSS, 'w', encoding='utf-8', newline='\n') as f:
    f.write(src)

print('\n共替换 %d 处' % changed)

# 复查：是否还有残留蓝色
rest = re.findall(r'#(?:4fa9ff|2b7fd4|63b4ff|3189e0|6bb6ff|1a5f9e|7cc0ff)\b', src)
rest += re.findall(r'rgba\(79,\s*169,\s*255', src)
print('残留蓝色: %s' % (rest if rest else '无'))
