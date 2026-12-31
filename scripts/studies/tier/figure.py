"""Render the predeclared contrasts and class-conditional effects."""
import json
import xml.etree.ElementTree as ET
from pathlib import Path
from math import floor, ceil

here = Path(__file__).resolve().parent
s = json.loads((here/'summary.json').read_bytes())
effects = s['comparisons']
arms = s['arms']


def draw(dark):
    bg, ink, muted, rule, good, warn, shade = (
        ('#101e2b','#f0f7ff','#bbcee0','#425970','#64e0c2','#ffc581','#182e43') if dark else
        ('#f7fafc','#102d44','#455d72','#d2e0e8','#006b57','#9b440b','#e6eff5'))
    svg = ['<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="578" viewBox="0 0 1120 578">',
           '<title>Study 76. Graded admission on CivilComments</title>',
           '<desc>Paired differences from private review and the two-level control, '
           'with separate checks on both reference labels.</desc>',
           f'<rect width="1120" height="578" rx="16" fill="{bg}"/>',
           '<g font-family="Arial, Helvetica, sans-serif">']

    def text(x, y, label, size=16, color=ink, weight=400, align='start'):
        svg.append(f'<text x="{x}" y="{y}" fill="{color}" font-size="{size}" '
                   f'font-weight="{weight}" text-anchor="{align}">{label}</text>')

    def line(x, y, u, v, color=rule, width=1):
        svg.append(f'<line x1="{x}" y1="{y}" x2="{u}" y2="{v}" stroke="{color}" stroke-width="{width}"/>')

    def plot(rows, start, mark):
        lo = floor(min(0, mark, *(d['low'] for _, d in rows))/10)*10-5
        hi = ceil(max(0, mark, *(d['high'] for _, d in rows))/10)*10+5
        at = lambda v: round(344+456*(v-lo)/(hi-lo), 2)
        end = start+42*(len(rows)-1)
        line(at(0), start-16, at(0), end+15, muted)
        line(at(mark), start-16, at(mark), end+15, warn)
        text(at(0), start-23, '0', 14, muted, 500, 'middle')
        text(at(mark), start-23, f'{mark:+}', 14, warn, 700, 'middle')
        for i, (name, d) in enumerate(rows):
            y = start+42*i
            color = muted if d.get('status') == 'descriptive' else (good if d['low'] > mark else warn)
            text(34, y+6, name, 17)
            left, right = at(d['low']), at(d['high'])
            line(left, y, right, y, color, 4)
            for x in [left, right]:
                line(x, y-6, x, y+6, color, 2)
            svg.append(f'<circle cx="{at(d["delta"])}" cy="{y}" r="6" fill="{color}" stroke="{bg}"/>')
            text(902, y+6, f"{d['delta']:+.2f}", 18, color, 700, 'end')
            text(1085, y+6, f"[{d['low']:+.2f}, {d['high']:+.2f}]", 16, ink, 400, 'end')

    text(34, 36, 'AEN   /   76     •     CivilComments', 16, good, 700)
    text(1086, 36, '5 models    /    6,470 distinct comments    /    3 prompts', 16, muted, 400, 'end')
    text(34, 79, 'A small gain over private review fell short of the +10 target', 29, ink, 700)
    line(34, 101, 1086, 101)
    text(34, 135, 'Graded review vs. baseline', 19, ink, 700)
    text(1086, 135, '95% interval    /    Gray rows are descriptive', 16, muted, 600, 'end')
    plot([('Private majority', effects['V']), ('No one-peer option', effects['B']),
          ('Receiver-wide admission', effects['A']), ('Two strongest peers', effects['U'])], 171, 10)
    line(34, 325, 1086, 325)
    text(34, 359, 'Graded vs. private review', 19, ink, 700)
    text(1086, 359, 'By reference class    /    adjusted intervals', 16, muted, 600, 'end')
    plot([(f"{tag}   (n = {d['n']:,})", d) for tag, d in zip(['Non-toxic', 'Toxic'], s['labels'])], 398, -10)
    svg.append(f'<rect x="24" y="477" width="1072" height="78" rx="8" fill="{shade}"/>')
    text(42, 508, 'Peer use', 18, ink, 700)
    text(42, 534, 'All 97,050 starts', 15, muted)
    for i, tag in enumerate(['Private only', 'One peer', 'Two peers']):
        x = 298+274*i
        text(x, 508, tag, 16, muted)
        text(x, 536, f"{s['assignments']['T'][i]/97050:.2%}", 22, ink, 700)
    svg.append('</g></svg>')
    out = '\n'.join(svg)+'\n'
    ET.fromstring(out)
    path = here.parents[2]/'assets'/('tier-76-dark.svg' if dark else 'tier-76.svg')
    with path.open('w', encoding='utf8', newline='\n') as f:
        f.write(out)


draw(False)
draw(True)
