"""One observed sweep per dot, with a shared logarithmic time axis."""
import json
from math import log10
from pathlib import Path
from xml.etree import ElementTree as ET

here = Path(__file__).resolve().parent
summary = json.loads((here / 'summary.json').read_text(encoding='utf8'))
runs = json.loads((here / 'timings.json').read_text(encoding='utf8'))['blocks']


def draw(dark):
    bg, fg, subtle, grid, accent, other = (
        ('#101e2c','#f0f6fc','#afc1d4','#34485d','#52e0c0','#9fbdf9') if dark else
        ('#f8fafc','#102942','#445e78','#d5dfe8','#00715c','#456cb0'))
    out = ['<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="468" viewBox="0 0 1120 468">',
           '<title>Study 65. Local SQLite replay, 4,375 receiver decisions per sweep.</title>',
           '<desc>Ten processes per condition. The prepared scheduler beats checked full reads '
           'but loses to a trusted direct read without receipt checks.</desc>',
           f'<rect width="1120" height="468" rx="15" fill="{bg}"/>',
           '<g font-family="Arial, Helvetica, sans-serif">']

    def label(x, y, s, size=16, color=fg, weight=400, align='start'):
        out.append(f'<text x="{x}" y="{y}" text-anchor="{align}" fill="{color}" '
                   f'font-size="{size}" font-weight="{weight}">{s}</text>')

    def line(x1, y1, x2, y2, color=grid, width=1):
        out.append(f'<line x1="{x1}" x2="{x2}" y1="{y1}" y2="{y2}" '
                   f'stroke="{color}" stroke-width="{width}"/>')

    label(34, 44, 'How much does selective reading cost?', 28, fg, 700)
    label(1084, 42, 'AEN   /   65     WINOGRANDE', 15, accent, 700, 'end')
    label(34, 75, 'Time for 4,375 decisions in memory   ·   10 processes per condition   ·   log scale in ms   ·   lower is faster', 18, subtle)
    names = [('B','General scheduler'),('U','Rebuild each time'),('C','Prepared scheduler'),
             ('P','Checked full read'),('F','Direct full read*')]
    for i, (arm, name) in enumerate(names):
        label(34, 162+i*47, arm, 17, accent if arm=='C' else subtle, 700)
        label(66, 162+i*47, name, 17, accent if arm=='C' else fg, 700 if arm=='C' else 400)
    for start, mode, title in [(286,'shared','Same-task cache'),(713,'isolated','Isolated reads')]:
        def pos(v):
            return start+round(284*log10(v/10)/log10(50), 2)

        label(start, 119, title, 19, fg, 700)
        label(start+368, 119, 'Median', 15, subtle, 400, 'end')
        for value in [10,20,50,100,200,500]:
            x = pos(value)
            line(x, 136, x, 366)
            label(x, 389, value, 14, subtle, 400, 'middle')
        for i, (arm, _) in enumerate(names):
            cell = arm+'_'+mode
            y = 156+i*47
            mid = summary['cells'][cell]['elapsed_ms'][1]
            color = accent if arm=='C' else other
            for j, block in enumerate(runs):
                v = next(r['wall_ns'] for r in block if r['cell']==cell)/1e6
                out.append(f'<circle cx="{pos(v)}" cy="{y+(j%5-2)*4}" r="3.4" fill="{color}" opacity="0.63"/>')
            line(pos(mid), y-13, pos(mid), y+13, accent if arm=='C' else fg, 2)
            label(start+368, y+6, f'{mid:.2f}', 18, accent if arm=='C' else fg, 700, 'end')
    line(34, 407, 1085, 407)
    label(34, 439, '* Direct reads skip receipt checks. Dots show individual sweeps, ticks mark medians. No model inference.', 17, subtle)
    out.append('</g></svg>')
    content = '\n'.join(out)+'\n'
    ET.fromstring(content)
    path = here.parents[2] / 'assets' / ('planning-65-dark.svg' if dark else 'planning-65.svg')
    path.write_text(content, encoding='utf8', newline='\n')


draw(False)
draw(True)
