"""Render the registered contrast separately from descriptive cost comparisons."""
from pathlib import Path
from xml.etree import ElementTree as ET
import json

here = Path(__file__).resolve().parent
result = json.loads((here/'summary.json').read_text())
arms = result['arms']
primary = result['tests']['D']


def draw(dark):
    bg, fg, muted, rule, accent, blue, warn = (
        ('#101e2b','#f0f7ff','#bbcee0','#344961','#64e0c2','#9cc3ff','#ffc581') if dark else
        ('#f7fafc','#102d44','#455d72','#d4e1e9','#006b57','#315f9e','#9b440b'))
    svg = ['<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="530" viewBox="0 0 1120 530">',
           '<title>Study 71. Matched probe budgets on WMT14</title>',
           '<desc>Multi-step allocation changed only French and Hindi selections against distance. '
           'Its net gain did not clear the registered target. Optional spending is descriptive.</desc>',
           f'<rect width="1120" height="530" rx="16" fill="{bg}"/>',
           '<g font-family="Arial, Helvetica, sans-serif">']

    def label(x,y,text,size=16,color=fg,weight=400,align='start'):
        svg.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{color}" '
                   f'font-weight="{weight}" text-anchor="{align}">{text}</text>')

    def line(x,y,u,v,color=rule,width=1):
        svg.append(f'<line x1="{x:.2f}" y1="{y}" x2="{u:.2f}" y2="{v}" '
                   f'stroke="{color}" stroke-width="{width}"/>')

    label(34,36,'AEN   /   STUDY 71     •     WMT14',15,accent,700)
    label(1084,36,'5 source languages    /    245 document groups    /    1,499 sentences',15,muted,400,'end')
    label(34,80,'Multi-step feedback changed choices in two translation directions',28,fg,700)
    line(34,100,1086,100)
    line(563,121,563,317)
    label(34,137,'Net utility against distance priority',20,fg,700)
    label(34,164,'398 paired probes per method   ·   95% interval',16,muted)
    label(34,210,f"{primary['delta']:+.2f}",35,accent,700)
    label(151,207,f"[{primary['lower']:.2f}, {primary['upper']:+.2f}]",20,fg,600)
    x = lambda v: 45 + (v+2)*34
    line(45,251,521,251,rule,3)
    for v in (0,5,10):
        c = warn if v==10 else muted
        line(x(v),235,x(v),266,c,2)
        label(x(v),291,'+10 target' if v==10 else str(v),16,c,600,'middle')
    a,b = x(primary['lower']), x(primary['upper'])
    line(a,251,b,251,accent,5)
    for edge in (a,b):
        line(edge,241,edge,261,accent,3)
    svg.append(f'<circle cx="{x(primary["delta"]):.2f}" cy="251" r="8" fill="{accent}"/>')
    label(591,137,'Selections changed relative to distance',20,fg,700)
    for j,(lang,name) in enumerate(zip(['cs','de','fr','hi','ru'],['Czech','German','French','Hindi','Russian'])):
        y = 173+j*33
        n = result['languages'][lang]['T']['changed_D']
        label(591,y,name,16)
        line(687,y-5,1017,y-5,rule,11)
        if n:
            line(687,y-5,687+n,y-5,blue,11)
        label(1084,y,n,16,blue if n else muted,600,'end')
    line(34,332,1086,332)
    label(34,365,'Descriptive comparison',19,fg,700)
    for pos,text in [(462,'Probe pairs'),(656,'Net utility'),(874,'Corpus chrF2'),(1084,'Corpus BLEU')]:
        label(pos,365,text,16,muted,700,'end')
    for j,(key,name) in enumerate([('T','Multi-step'),('R','Optional spending'),('S','Best on calibration')]):
        y = 397+j*32
        row = arms[key]
        label(34,y,name,17,accent if key=='T' else fg,600)
        values = [int(row['fee']/3.25),f"{row['net']:+.2f}",f"{row['chrf']:.2f}",f"{row['bleu']:.2f}"]
        for pos,v in zip([462,656,874,1084],values):
            label(pos,y,v,17,fg,500,'end')
    line(34,479,1086,479)
    label(34,508,'The optional policy used fewer probes. The study did not test equivalence or real inference costs.',16,muted,600)
    svg.append('</g></svg>')
    text='\n'.join(svg)+'\n'
    ET.fromstring(text)
    filename='horizon-71-dark.svg' if dark else 'horizon-71.svg'
    (here.parents[2]/'assets'/filename).write_text(text, encoding='utf8', newline='\n')


for mode in [False,True]:
    draw(mode)
