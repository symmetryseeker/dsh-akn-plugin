"""Draw the registered comparator and all receivers without hiding silent policies."""
import json
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parent
report = json.loads((ROOT/'summary.json').read_text())
audit = json.loads((ROOT/'calibration.json').read_text())


def draw(dark):
    bg,ink,muted,rule,teal,blue,warn = (
        ('#0e1e2b','#f1f7ff','#bed1e4','#304659','#59e6be','#9ec6ff','#ffc28b') if dark else
        ('#f8fafc','#152f46','#455d73','#d8e2eb','#006951','#215f9e','#92430f'))
    a = ['<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="492" viewBox="0 0 1120 492">',
         '<title>Study 68. When should a receiver skip peer review?</title>',
         '<desc>Two receivers were admitted. Three kept every answer. The policy met the harm floor '
         'but failed to outperform the single model selected before testing.</desc>',
         f'<rect width="1120" height="492" rx="16" fill="{bg}"/>',
         '<g font-family="Arial, Helvetica, sans-serif">']

    def label(x,y,s,size=16,color=ink,bold=400,align='start'):
        a.append(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{bold}" '
                 f'text-anchor="{align}" fill="{color}">{s}</text>')

    def line(x,y,u,v,c=rule,w=1,dash='none'):
        a.append(f'<line x1="{x}" y1="{y}" x2="{u}" y2="{v}" stroke="{c}" '
                 f'stroke-width="{w}" stroke-dasharray="{dash}"/>')

    label(32,44,'Which receivers benefit from peer review?',28,ink,700)
    label(1088,42,'AEN   /   68     HELM LITE',15,teal,700,'end')
    label(32,76,'MedQA   ·   614 held-out items   ·   590 text clusters   ·   3,070 receiver decisions',18,muted)
    line(32,96,1088,96)
    label(32,132,'Accuracy by receiver (%)',21,ink,700)
    label(589,132,'Admission vs. single model',21,ink,700)
    line(561,116,561,382)
    label(32,169,'Receiver',15,muted,700)
    for x,h in [(235,'Local'),(330,'Gated'),(430,'Reads'),(534,'Action')]:
        label(x,169,h,15,muted,700,'end')
    for j,name in enumerate(['Llama 3.1','Qwen 2.5','Mistral','Gemma 2','Phi-3','All five']):
        y = 202+j*34
        data = report['receivers'][j] if j<5 else report['arms']
        if j==5:
            line(32,y-23,534,y-23)
        label(32,y,name,17,ink,700 if j==5 else 400)
        label(235,y,f"{data['L']['micro_pct']:.2f}",17,blue,700,'end')
        label(330,y,f"{data['A']['micro_pct']:.2f}",17,teal,700,'end')
        label(430,y,f"{data['A']['reads']:,}",17,ink,400,'end')
        action = ('Review' if audit['validation'][j][-1] else 'Keep') if j<5 else '2 of 5'
        label(534,y,action,16,teal if action=='Review' else muted,700,'end')
    primary = report['contrasts']['S']
    label(589,169,'Net utility difference per 1,000 decisions',16,muted)
    label(589,204,f"{primary['mean']:+.2f}  ·  95% interval [{primary['lower']:.2f}, {primary['upper']:.2f}]",20,ink,700)
    def pos(v):
        return round(838+v*5.6,2)
    line(614,267,1062,267)
    for tick in [-40,-20,0,10,20,40]:
        color = warn if tick==10 else muted
        x = pos(tick)
        line(x,225 if tick in [0,10] else 262,x,283,color,1.4,'4 3' if tick==10 else 'none')
        label(x,304,('+' if tick>0 else '')+str(tick),15,color,400,'middle')
    x1,x2 = pos(primary['lower']),pos(primary['upper'])
    line(x1,245,x2,245,blue,3)
    for x in [x1,x2]:
        line(x,237,x,253,blue,2)
    a.append(f'<circle cx="{pos(primary["mean"])}" cy="245" r="6" fill="{blue}"/>')
    label(589,343,'The lower bound did not clear +10.',18,warn,700)
    label(589,372,'Phi-3 was selected on 386 earlier items.',16,muted)
    line(32,399,1088,399)
    label(32,434,'All five receivers met the harm limit. Three kept every original answer without any peer read.',18,teal,700)
    label(32,465,'Accuracy is item-weighted. Utility uses equal cluster weights. The receiver checks use five 99% intervals.',16,muted)
    a.append('</g></svg>')
    content = '\n'.join(a)+'\n'
    ET.fromstring(content)
    path = ROOT.parents[2]/'assets'/('admission-68-dark.svg' if dark else 'admission-68.svg')
    path.write_text(content,encoding='utf8',newline='\n')


draw(False)
draw(True)
