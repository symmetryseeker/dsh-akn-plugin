"""Render the descriptive F1 comparison and the registered utility contrast."""
import json
from pathlib import Path
from xml.etree import ElementTree as ET

root = Path(__file__).resolve().parent
summary = json.loads((root / 'summary.json').read_text())
arms = summary['arms']
test = summary['tests']['U']
logs = summary['logs']['direct']


def render(dark):
    bg, fg, muted, rule, accent, second, warn = (
        ('#101e2b', '#f0f7ff', '#bbcee0', '#344961', '#64e0c2', '#9cc3ff', '#ffc581') if dark else
        ('#f7fafc', '#102d44', '#455d72', '#d4e1e9', '#006b57', '#315f9e', '#9b440b'))
    lines = ['<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="532" viewBox="0 0 1120 532">',
             '<title>Study 70. A change in routing for just one receiver and question type</title>',
             '<desc>Natural Questions archive. Frontier only changed the Phi receiver in the direct '
             'stratum. Its interval against rotation stayed below the target.</desc>',
             f'<rect width="1120" height="532" rx="16" fill="{bg}"/>',
             '<g font-family="Arial, Helvetica, sans-serif">']

    def label(x, y, text, size=16, color=fg, weight=400, align="start"):
        lines.append(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{weight}" '
                     f'fill="{color}" text-anchor="{align}">{text}</text>')

    def line(x1, y1, x2, y2, color=rule, width=1):
        lines.append(f'<line x1="{x1:.2f}" y1="{y1}" x2="{x2:.2f}" y2="{y2}" '
                     f'stroke="{color}" stroke-width="{width}"/>')

    label(36, 37, 'AEN   /   STUDY 70     •     NATURAL QUESTIONS', 15, accent, 700)
    label(1082, 37, 'HELM Lite    /    523 held-out questions    /    519 clusters', 15, muted, 400, 'end')
    label(36, 79, 'Only one receiver changed its choice in one question group', 29, fg, 700)
    line(36, 99, 1084, 99)
    line(542, 120, 542, 319)
    label(36, 136, 'Token F1 by answer source', 20, fg, 700)
    label(36, 160, 'Mean across all question and receiver pairs', 15, muted)
    for i, (key, name, color) in enumerate([
            ('C', 'Self, closed book', muted), ('P', 'Self with passage', second),
            ('A', 'Frontier with passage', accent), ('S', 'Best on calibration', second)]):
        y = 194 + 35*i
        score = arms[key]['f1_points']
        label(36, y, name, 16)
        line(219, y-5, 442, y-5, rule, 11)
        line(219, y-5, 219+2.23*score, y-5, color, 11)
        label(516, y, f'{score:.2f}', 17, color, 700, 'end')
    label(576, 136, 'Net utility against rotation', 20, fg, 700)
    label(576, 160, 'Same 178 probes per method   ·   Stratified 95% interval', 15, muted)
    label(576, 205, f"{test['delta']:+.2f}", 32, accent, 700)
    label(682, 203, f"[{test['lower']:.2f}, {test['upper']:+.2f}]", 20, fg, 600)
    scale = lambda v: 590 + (v + 2)*34
    line(590, 249, 1066, 249, rule, 3)
    for v in (0, 5, 10):
        color = warn if v == 10 else muted
        line(scale(v), 232, scale(v), 265, color, 2)
        label(scale(v), 288, '+10 target' if v == 10 else str(v), 15, color, 600, 'middle')
    lo, hi = scale(test['lower']), scale(test['upper'])
    line(lo, 249, hi, 249, accent, 5)
    for x in (lo, hi):
        line(x, 239, x, 259, accent, 3)
    lines.append(f'<circle cx="{scale(test["delta"]):.2f}" cy="249" r="8" fill="{accent}"/>')
    label(576, 314, 'The entire interval falls below the minimum useful gain.', 15, warn, 600)
    line(36, 339, 1084, 339)
    label(36, 375, 'When Phi used Gemma on direct questions', 20, fg, 700)
    label(1084, 374, 'Simulated time   /   461 clusters', 15, muted, 400, 'end')
    for j, (a, title, color) in enumerate([('U', 'Rotation', muted), ('D', 'Distance', second),
                                            ('A', 'Frontier', accent)]):
        y = 401 + j*33
        label(36, y+6, title, 16, color, 600)
        line(157, y, 868, y, rule, 3)
        if logs[a]['events']:
            start, end = logs[a]['events']
            line(157+711*start[0]/461, y, 157+711*end[0]/461, y, color, 10)
            label(1084, y+6, f'Ticks {start[0]} to {end[0]-1}', 16, color, 600, 'end')
        else:
            label(1084, y+6, 'Never', 16, color, 600, 'end')
    n = arms['A']['different_from_U']
    better = arms['A']['improved'] - arms['U']['improved']
    worse = arms['A']['worse'] - arms['U']['worse']
    label(36, 509, f'Frontier changed {n} choices relative to rotation. F1 rose on {better}, fell on {worse} '
          f'and tied on {n-better-worse}.', 17, fg, 600)
    lines.append('</g></svg>')
    svg = '\n'.join(lines)+'\n'
    ET.fromstring(svg)
    filename = 'frontier-70-dark.svg' if dark else 'frontier-70.svg'
    (root.parents[2] / 'assets' / filename).write_text(svg, encoding='utf8', newline='\n')


for dark in (False, True):
    render(dark)
