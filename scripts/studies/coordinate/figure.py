"""Compare matched answers, sequential reads and the separate utility test."""
import json
from pathlib import Path
from xml.etree import ElementTree as ET

here = Path(__file__).resolve().parent
result = json.loads((here/'summary.json').read_text())
arms = result['arms']
quality = result['quality']['S']
saving = result['efficiency']['F']
extra = result['efficiency']['Q']


def draw(dark):
    bg, fg, muted, rule, accent, blue, warn = (
        ('#101e2b','#f0f7ff','#bbcee0','#344961','#64e0c2','#9cc3ff','#ffc581') if dark else
        ('#f7fafc','#102d44','#455d72','#d4e1e9','#006b57','#315f9e','#9b440b'))
    svg = ['<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="532" viewBox="0 0 1120 532">',
           '<title>Study 72. Fewer reads on NarrativeQA with identical selections</title>',
           '<desc>Coordinate stopping saves 405 of 1775 reads. Net utility against the best '
           'calibrated single model is uncertain.</desc>',
           f'<rect width="1120" height="532" rx="16" fill="{bg}"/>',
           '<g font-family="Arial, Helvetica, sans-serif">']

    def label(x,y,text,size=16,color=fg,weight=400,align='start'):
        svg.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{color}" '
                   f'font-weight="{weight}" text-anchor="{align}">{text}</text>')

    def line(x,y,u,v,color=rule,width=1):
        svg.append(f'<line x1="{x:.2f}" y1="{y}" x2="{u:.2f}" y2="{v}" '
                   f'stroke="{color}" stroke-width="{width}"/>')

    label(34,36,'AEN   /   STUDY 72     •     NARRATIVEQA',15,accent,700)
    label(1084,36,'5 models    /    355 held-out questions    /    354 groups',15,muted,400,'end')
    saved = arms['F']['reads']-arms['A']['reads']
    label(34,81,f'{saved} fewer reads with the same source selected on every question',29,fg,700)
    line(34,102,1086,102)
    label(34,139,'Reads across the full test set',20,fg,700)
    label(827,139,'Reads',16,muted,600,'end')
    label(973,139,'Bytes',16,muted,600,'end')
    label(1085,139,'F1',16,muted,600,'end')
    for k,(a,name,c) in enumerate([('F','Read all five',muted),('Q','Identical sets',blue),
                                    ('A','Coordinate rule',accent)]):
        y=170+k*40
        row=arms[a]
        label(34,y+5,name,17,c,600)
        line(208,y,720,y,rule,16)
        line(208,y,208+512*row['reads']/arms['F']['reads'],y,c,16)
        label(827,y+5,f"{row['reads']:,}",18,c,700,'end')
        label(973,y+5,f"{row['bytes']:,}",17,fg,500,'end')
        label(1085,y+5,f"{row['f1']:.2f}",17,fg,500,'end')
    line(34,280,1086,280)
    line(551,301,551,489)
    label(34,321,'Read savings vs. full review',20,fg,700)
    label(34,367,f"{saving['delta']:.2f}%",32,accent,700)
    label(191,364,f"97.5% CI   [{saving['lower']:.2f}%, {saving['upper']:.2f}%]",17,fg,600)
    label(34,404,'The lower bound cleared the 5% target.',16,accent,600)
    label(34,440,f"Against identical sets, another {extra['fewer']} reads were saved.",16)
    label(34,469,f"Lower bound of {extra['lower']:.2f} pp fell short of the 1 pp target.",16,warn,600)
    label(584,321,'Net utility vs. calibrated best model',20,fg,700)
    label(584,367,f"{quality['delta']:+.2f}",32,warn,700)
    label(714,364,f"97.5% CI   [{quality['lower']:.2f}, {quality['upper']:+.2f}]",17,fg,600)
    label(584,404,f"Token F1 rose from {arms['S']['f1']:.2f} to {arms['A']['f1']:.2f}.",16,fg,600)
    label(584,440,f"{quality['improved']} gains and {quality['worse']} regressions against Gemma.",16)
    label(584,469,'The quality test did not clear the +10 target.',16,warn,600)
    label(34,512,'Intervals weight groups equally. Counts and F1 weight individual questions equally. Bytes cover response text only.',15,muted)
    svg.append('</g></svg>')
    text='\n'.join(svg)+'\n'
    ET.fromstring(text)
    filename='coordinate-72-dark.svg' if dark else 'coordinate-72.svg'
    (here.parents[2]/'assets'/filename).write_text(text, encoding='utf8', newline='\n')


for mode in [False,True]:
    draw(mode)
