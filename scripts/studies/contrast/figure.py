"""Rebuild the registered contrasts and receiver-level display from summary.json."""
import json
from pathlib import Path
from xml.etree import ElementTree as ET

root = Path(__file__).resolve().parent
report = json.loads((root/'summary.json').read_text(encoding='utf8'))


def plot(dark):
    bg, ink, soft, grid, green, blue, amber = (
        ('#111e2d','#f3f7fb','#c0cee0','#304256','#5ce1bc','#95c1ff','#ffbf74') if dark else
        ('#f8fafc','#132b43','#486078','#d7e2eb','#006952','#295eac','#984506'))
    out = ['<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="520" viewBox="0 0 1120 520">',
           '<title>Study 66. Which HellaSwag comparisons cleared the registered threshold?</title>',
           '<desc>Peer review improved over reliability voting and local answers. '
           'A length-aware four-tier vote stopped the testing sequence.</desc>',
           f'<rect width="1120" height="520" rx="16" fill="{bg}"/>',
           '<g font-family="Arial, Helvetica, sans-serif">']

    def text(x,y,value,size=16,color=ink,bold=400,align='start'):
        out.append(f'<text x="{x}" y="{y}" font-weight="{bold}" font-size="{size}" '
                   f'text-anchor="{align}" fill="{color}">{value}</text>')

    def line(x1,y1,x2,y2,color=grid,stroke=1,dash='none'):
        out.append(f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{color}" '
                   f'stroke-width="{stroke}" stroke-dasharray="{dash}"/>')

    def dot(x,y,r,color):
        out.append(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{color}"/>')

    text(34,42,'How much does richer peer evidence add?',28,ink,700)
    text(1087,40,'AEN   /   66     HELLASWAG',15,green,700,'end')
    text(34,77,'7,114 held-out items   ·   5 receivers   ·   132 activity categories   ·   archived judgments',18,soft)
    line(34,100,1086,100)
    text(34,137,'Net utility gain per 1,000 decisions',20,ink,700)
    text(34,166,'Category-weighted mean and 95% interval',16,soft)
    text(739,137,'Accuracy by receiver',20,ink,700)
    text(739,166,'Item-weighted, raw acc (%)',16,soft)
    line(713,117,713,433)
    def axis(value):
        return round(289+value*2.9,2)
    for tick in [-20,0,10,40,70,100]:
        color = amber if tick == 10 else soft if tick == 0 else grid
        line(axis(tick),214,axis(tick),395,color,1.6 if tick==10 else 1,'5 4' if tick==10 else 'none')
        text(axis(tick),419,('+' if tick>0 else '')+str(tick),14,amber if tick==10 else soft,400,'middle')
    text(34,201,'A vs. comparator',15,soft,700)
    text(682,201,'Gain',15,soft,700,'end')
    rows = [('H','Reliability vote'),('L','Local answer'),('K','Four-tier vote')]
    for i,(name,title) in enumerate(rows):
        r = report['contrasts'][name]
        ok = r['status']=='pass'
        color = green if ok else amber
        y = 239+i*66
        text(34,y,title,17,ink,700)
        text(34,y+19,'Passed' if ok else 'Stopped here',14,color,700)
        lo,mid,hi = [axis(r[k]) for k in ['lower','delta','upper']]
        line(lo,y,hi,y,color,3)
        for end in [lo,hi]:
            line(end,y-7,end,y+7,color,2)
        dot(mid,y,6,color)
        text(682,y+6,f"{r['delta']:+.2f}",19,color,700,'end')
    text(739,201,'Model',15,soft,700)
    text(956,201,'Local',15,blue,700,'end')
    text(1086,201,'Review',15,green,700,'end')
    for j,name in enumerate(['Llama 3','Qwen1.5','Mistral','Gemma','Phi-3','All five']):
        y = 234+j*37
        if j == 5:
            line(739,395,1086,395)
        row = report['receivers'][j] if j<5 else report['arms']
        text(739,y,name,17,ink,700 if j==5 else 400)
        for col,key,color in [(956,'L',blue),(1086,'A',green)]:
            text(col,y,f"{row[key]['micro_pct']:.2f}",18,color,700,'end')
    line(34,449,1086,449)
    text(34,479,'Passing requires a lower bound above +10 and a positive item-weighted gain.',17,ink,700)
    text(34,504,'The four-tier vote also uses length evidence. The data do not establish an advantage over that control.',16,soft)
    out.append('</g></svg>')
    contents = '\n'.join(out)+'\n'
    ET.fromstring(contents)
    target = root.parents[2]/'assets'/('contrast-66-dark.svg' if dark else 'contrast-66.svg')
    target.write_text(contents,encoding='utf8',newline='\n')


plot(False)
plot(True)
