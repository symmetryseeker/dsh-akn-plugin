"""Render both the fixed-panel effect and the matched provider experiment."""
import json
import xml.etree.ElementTree as ET
from pathlib import Path

here = Path(__file__).resolve().parent
s = json.loads((here/'summary.json').read_bytes())
checks, extra = s['primary'], s['secondary']
assert s['passed'] and extra['mixed-private']['status'] == 'pass' and extra['D-F']['status'] == 'fail'


def draw(dark):
    bg, fg, faint, rule, good, warn, alt, band = (
        ('#101e2b', '#f0f7ff', '#bbcee0', '#425970', '#64e0c2', '#ffc581', '#9dc5ff', '#192f42') if dark else
        ('#f7fafc', '#102d44', '#455d72', '#cfdee9', '#006b57', '#984207', '#365d9e', '#e7f1f7'))
    svg = ['<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="690" viewBox="0 0 1120 690">',
           '<title>Study 77. Single surviving answers in HELM Synthetic Reasoning</title>',
           '<desc>All three primary differences passed. With the same verification on both sides, '
           'mixing providers improved mean accuracy but reduced accuracy for BLOOM.</desc>',
           f'<rect width="1120" height="690" rx="16" fill="{bg}"/>',
           '<g font-family="Arial, Helvetica, sans-serif">']

    def label(x, y, text, size=16, color=fg, weight=400, align='start'):
        svg.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{color}" '
                   f'font-weight="{weight}" text-anchor="{align}">{text}</text>')

    def line(x, y, u, v, color=rule, w=1):
        svg.append(f'<line x1="{x:.2f}" y1="{y}" x2="{u:.2f}" y2="{v}" stroke="{color}" stroke-width="{w}"/>')

    def dot(x, y, color):
        svg.append(f'<circle cx="{x:.2f}" cy="{y}" r="6" fill="{color}" stroke="{bg}"/>')

    label(34, 35, 'AEN   /   77     •     HELM Synthetic Reasoning', 16, good, 700)
    label(1086, 35, '10 models    /    1,545 questions    /    515 paired groups', 16, faint, 400, 'end')
    label(34, 77, 'One surviving answer can correct a failed vote', 30, fg, 700)
    base, selected = s['arms']['M']['accuracy'], s['arms']['D']['accuracy']
    label(34, 109, f'Using the same three answers, accuracy rose from {base:.2%} for majority voting to {selected:.2%} with rule checks.', 17, faint)
    line(34, 129, 1086, 129)
    label(34, 159, 'Same initial answer', 19, fg, 700)
    label(1086, 159, 'Net utility difference    /    95% interval', 16, faint, 600, 'end')
    axis = lambda x: 360+2.56*x
    for x in [0, 10, 75, 150]:
        color = warn if x == 10 else faint if x == 0 else rule
        line(axis(x), 190, axis(x), 332, color)
        label(axis(x), 182, str(x), 14, warn if x == 10 else faint, 400, 'middle')
    for i, (name, d) in enumerate([('vs. veto only', checks['G']), ('vs. majority vote', checks['M']),
                                   ('vs. initial answer', checks['O']), ('vs. filtered historical rank', extra['D-F'])]):
        y = 206+37*i
        color = good if d['low'] > 10 else warn
        label(34, y+5, name, 17)
        lo, hi = axis(d['low']), axis(d['high'])
        line(lo, y, hi, y, color, 4)
        for x in [lo, hi]:
            line(x, y-6, x, y+6, color, 2)
        dot(axis(d['delta']), y, color)
        label(890, y+6, f"{d['delta']:+.2f}", 18, color, 700, 'end')
        label(1086, y+6, f"[{d['low']:+.2f}, {d['high']:+.2f}]", 16, fg, 400, 'end')
    line(34, 349, 1086, 349)
    label(34, 381, 'Same checks and three prompts, different providers', 20, fg, 700)
    label(1086, 381, 'Five-model matched comparison', 16, faint, 400, 'end')
    label(34, 417, 'Receiver', 16, faint, 600)
    label(858, 417, 'Private', 16, alt, 700, 'end')
    label(968, 417, 'Shared', 16, good, 700, 'end')
    label(1086, 417, 'Change', 16, faint, 600, 'end')
    at = lambda x: 235+2070*(x-.10)
    for x in [.10, .15, .20, .25, .30, .35]:
        line(at(x), 430, at(x), 604)
        label(at(x), 417, f'{x:.0%}', 14, faint, 400, 'middle')
    for i, (agent, name) in enumerate(zip(list(s['agents'].values())[5:],
                                          ['GPT-J 6B', 'GPT-NeoX 20B', 'BLOOM', 'OPT 66B', 'OPT 175B'])):
        y = 448+35*i
        own, peer = agent['private']['accuracy'], agent['mixed']['accuracy']
        label(34, y+6, name, 17)
        line(at(own), y, at(peer), y, faint, 2)
        dot(at(own), y, alt)
        dot(at(peer), y, good)
        label(858, y+6, f'{own:.2%}', 16, alt, 600, 'end')
        label(968, y+6, f'{peer:.2%}', 16, good, 600, 'end')
        label(1086, y+6, f'{100*(peer-own):+.2f} pp', 16, good if peer > own else warn, 700, 'end')
    svg.append(f'<rect x="23" y="620" width="1074" height="51" rx="8" fill="{band}"/>')
    d = extra['mixed-private']
    private, mixed = s['arms']['private']['accuracy'], s['arms']['mixed']['accuracy']
    label(40, 652, f'Mean accuracy    {private:.2%}  to  {mixed:.2%}', 17, fg, 700)
    label(1068, 652, f"Shared minus private    {d['delta']:+.2f} utility    [{d['low']:+.2f}, {d['high']:+.2f}]",
          17, fg, 600, 'end')
    svg.append('</g></svg>')
    content = '\n'.join(svg)+'\n'
    ET.fromstring(content)
    target = here.parents[2]/'assets'/('dissent-77-dark.svg' if dark else 'dissent-77.svg')
    with target.open('w', encoding='utf8', newline='\n') as f:
        f.write(content)


draw(False)
draw(True)
