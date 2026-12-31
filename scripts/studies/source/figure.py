"""Generate the README figure from audited estimates."""
import json
from pathlib import Path
import xml.etree.ElementTree as ET

here = Path(__file__).resolve().parent
data = json.loads((here/'summary.json').read_bytes())
arms, effects = data['arms'], data['contrasts']
assert effects['P']['status'] == effects['H']['status'] == 'pass'
assert not data['safe'] and effects['G']['status'] == 'fail'


def draw(dark):
    bg, ink, muted, line, teal, orange, panel = (
        ('#101e2b', '#f0f7ff', '#bbcee0', '#425970', '#64e0c2', '#ffc581', '#172b3e') if dark else
        ('#f7fafc', '#102d44', '#455d72', '#cbd9e3', '#006b57', '#9b440b', '#eaf2f7'))
    svg = ['<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="612" viewBox="0 0 1120 612">',
           '<title>Study 74. Equal-budget sharing on WikiFact</title>',
           '<desc>Both average comparisons passed. The receiver safety check failed for BLOOM. '
           'Reviewing every source lost to a single recommendation with veto.</desc>',
           f'<rect width="1120" height="612" rx="16" fill="{bg}"/>',
           '<g font-family="Arial, Helvetica, sans-serif">']

    def label(x, y, s, size=16, color=ink, weight=400, anchor='start'):
        svg.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{color}" '
                   f'font-weight="{weight}" text-anchor="{anchor}">{s}</text>')

    def rule(x, y, x2, y2, color=line, width=1, dashed=False):
        dash = ' stroke-dasharray="4 4"' if dashed else ''
        svg.append(f'<line x1="{x}" y1="{y}" x2="{x2}" y2="{y2}" '
                   f'stroke="{color}" stroke-width="{width}"{dash}/>')

    def mark(y, d, ok):
        color = teal if ok else orange
        at = lambda v: round(425+6.75*v, 2)
        lo, hi, delta = (at(d[k]) for k in ['low', 'high', 'delta'])
        rule(lo, y, hi, y, color, 3)
        for end in [lo, hi]:
            rule(end, y-6, end, y+6, color, 2)
        svg.append(f'<circle cx="{delta}" cy="{y}" r="6" fill="{color}" stroke="{bg}" stroke-width="1"/>')
        label(915, y+6, f"{d['delta']:+.2f}", 18, color, 700, 'end')
        label(1086, y+6, f"[{d['low']:+.2f}, {d['high']:+.2f}]", 16, ink, 400, 'end')

    label(34, 37, 'AEN    /    74      •      WikiFact', 16, teal, 700)
    label(1086, 37, '5 models    /    7,459 questions    /    7,449 entity groups', 16, muted, 400, 'end')
    label(34, 79, 'Sharing five answers improved average utility, with uneven gains', 29, ink, 700)
    label(34, 110, 'Each model saw the same prompt. Review used five draws from one model or one draw from each of five models.', 17, muted)
    rule(34, 130, 1086, 130)
    label(34, 160, 'Shared review vs. baseline', 18, ink, 700)
    label(1086, 160, 'Net utility difference     /     95% interval', 16, muted, 600, 'end')
    for n, x in [(0, 425), (10, 492.5)]:
        label(x, 161, '0' if not n else '+10 target', 14, muted, 400, 'middle')
        rule(x, 171, x, 283, muted, 1, bool(n))
    for i, (code, name) in enumerate([('P', 'Private review, same policy'), ('H', 'Private HELM ranking'),
                                      ('G', 'Shared top choice with veto')]):
        y = 190 + 39*i
        label(34, y+6, name, 17)
        mark(y, effects[code], effects[code]['status'] == 'pass')
    rule(34, 297, 1086, 297)
    label(34, 328, 'Shared vs. private review', 18, ink, 700)
    label(1086, 328, 'By receiver     /     adjusted intervals', 16, muted, 600, 'end')
    label(357.5, 328, '-10 floor', 14, muted, 400, 'middle')
    label(425, 328, '0', 14, muted, 400, 'middle')
    rule(357.5, 340, 357.5, 513, muted, 1, True)
    rule(425, 340, 425, 513, muted)
    for i, (d, name) in enumerate(zip(data['receivers'].values(),
                                      ['GPT-J 6B', 'GPT-NeoX 20B', 'BLOOM', 'OPT 66B', 'OPT 175B'])):
        y = 358+35*i
        label(34, y+6, name, 17)
        mark(y, d, d['low'] >= -10)
    svg.append(f'<rect x="24" y="533" width="1072" height="60" rx="8" fill="{panel}"/>')
    label(40, 570, 'Answer accuracy', 17, ink, 700)
    for x, name, code in [(235, 'Private review', 'P'), (487, 'Shared review', 'A'), (753, 'Shared plurality', 'U')]:
        label(x, 570, name, 17, muted)
        label(x+145, 570, f"{arms[code]['accuracy']:.2%}", 18, ink, 700)
    svg.append('</g></svg>')
    s = '\n'.join(svg)+'\n'
    ET.fromstring(s)
    file = here.parents[2]/'assets'/('source-74-dark.svg' if dark else 'source-74.svg')
    with file.open('w', encoding='utf8', newline='\n') as f:
        f.write(s)


draw(False)
draw(True)
