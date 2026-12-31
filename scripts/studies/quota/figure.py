"""Render the registered interval, task admission and the cost of fallback."""
from pathlib import Path
import json
import xml.etree.ElementTree as ET

here = Path(__file__).resolve().parent
data = json.loads((here/'summary.json').read_bytes())
ledger = json.loads((here/'admission.json').read_bytes())
impact = data['effects']['V']
assert impact['protected'] and impact['status'] == 'fail' and 0 < impact['low'] < 10
assert sum(map(sum, data['admitted'])) == 5


def draw(dark):
    bg, fg, muted, rule, teal, rust, shade = (
        ('#101e2b', '#f0f7ff', '#bbcee0', '#425970', '#64e0c2', '#ffc581', '#182e43') if dark else
        ('#f7fafc', '#102d44', '#455d72', '#d2e0e8', '#006b57', '#9b440b', '#e6eff5'))
    svg = ['<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="580" viewBox="0 0 1120 580">',
           '<title>Study 75. Assigning two follow-up prompts across models</title>',
           '<desc>Five out of twenty-five task and receiver pairs passed admission. The lower limit '
           'of the overall 95% interval was 9.70, below the required 10.</desc>',
           f'<rect width="1120" height="580" rx="16" fill="{bg}"/>',
           '<g font-family="Arial, Helvetica, sans-serif">']

    def text(x, y, s, size=16, color=fg, weight=400, align='start'):
        svg.append(f'<text x="{x}" y="{y}" fill="{color}" font-size="{size}" '
                   f'font-weight="{weight}" text-anchor="{align}">{s}</text>')

    def line(x, y, u, v, color=rule, w=1):
        svg.append(f'<line x1="{x}" y1="{y}" x2="{u}" y2="{v}" stroke="{color}" stroke-width="{w}"/>')

    text(34, 36, 'AEN    /    75      •      HELM Classic', 16, teal, 700)
    text(1086, 36, '5 tasks    /    2,744 questions    /    2,256 groups', 16, muted, 400, 'end')
    text(34, 79, 'Only 5 of 25 task and receiver pairs qualified for sharing', 30, fg, 700)
    text(34, 113, 'Net utility vs. private majority', 18, fg, 700)
    text(34, 150, f"{impact['delta']:+.2f}", 30, fg, 700)
    text(155, 147, f"95% CI   [{impact['low']:+.2f}, {impact['high']:+.2f}]", 17, muted)
    axis = lambda v: round(445+26*v, 3)
    line(445, 134, 1069, 134)
    for tick in [0, 5, 10, 15, 20]:
        x = axis(tick)
        line(x, 130, x, 146)
        text(x, 166, str(tick), 15, muted, 400, 'middle')
    line(axis(impact['low']), 134, axis(impact['high']), 134, teal, 4)
    for k in ['low', 'high']:
        x = axis(impact[k])
        line(x, 125, x, 143, teal, 2)
    svg.append(f'<circle cx="{axis(impact["delta"])}" cy="134" r="6" fill="{teal}"/>')
    line(axis(10), 117, axis(10), 148, rust, 2)
    text(axis(10), 109, 'Required lower bound', 15, rust, 700, 'middle')
    line(34, 185, 1086, 185)
    text(34, 218, 'Who could share?', 19, fg, 700)
    text(1086, 218, 'Utility difference by task', 17, fg, 700, 'end')
    for i, label in enumerate(['GPT-J', 'NeoX', 'BLOOM', 'OPT 66B', 'OPT 175B']):
        text(240+109*i, 253, label, 15, muted, 600, 'middle')
    text(893, 253, 'vs. private', 16, muted, 600, 'end')
    text(1085, 253, 'vs. ungated', 16, muted, 600, 'end')
    names = ['BoolQ', 'IMDb', 'LegalSupport', 'LSAT', 'bAbI']
    for t, (key, row) in enumerate(ledger.items()):
        y = 282+t*42
        text(34, y+6, names[t], 17, fg, 600)
        for i, entry in enumerate(row.values()):
            x = 240+109*i
            opened = entry['reason'] == 'open'
            color = teal if opened else shade
            svg.append(f'<rect x="{x-48}" y="{y-15}" width="96" height="30" rx="5" fill="{color}"/>')
            text(x, y+5, 'Open' if opened else 'Private', 15, bg if opened else muted, 600 if opened else 400, 'middle')
        for x, arm in [(893, 'V'), (1085, 'N')]:
            v = data['effects'][arm]['by_task'][key]
            text(x, y+6, f'{v:+.2f}' if v else '0.00', 18, teal if v > 0 else rust if v < 0 else muted, 700, 'end')
    line(34, 486, 1086, 486)
    text(34, 519, 'Follow-up assignments', 18, fg, 700)
    text(1086, 519, 'Share of 41,160 starting positions', 16, muted, 400, 'end')
    for x, (k, name) in zip([34, 400, 761], enumerate(['Both private', 'One peer', 'Two peers'])):
        text(x, 554, name, 17, muted)
        text(x+139, 554, f"{data['usage'][str(k)]/41160:.2%}", 21, fg, 700)
    svg.append('</g></svg>')
    s = '\n'.join(svg)+'\n'
    ET.fromstring(s)
    path = here.parents[2]/'assets'/('quota-75-dark.svg' if dark else 'quota-75.svg')
    with path.open('w', encoding='utf8', newline='\n') as f:
        f.write(s)


draw(False)
draw(True)
