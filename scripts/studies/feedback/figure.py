"""Rebuild the accuracy decomposition and the separate feedback contrast."""
from pathlib import Path
from xml.etree import ElementTree as ET
import json

here=Path(__file__).resolve().parent
report=json.loads((here/'summary.json').read_text())
arms=report['arms']
primary=report['contrasts']['F']
changed=report['different_gate']


def draw(dark):
    bg,fg,muted,rule,accent,secondary,warn=(
        ('#101e2b','#f0f7ff','#bbcee0','#344961','#63ddc4','#9cc3ff','#ffc581') if dark else
        ('#f7fafc','#102d44','#455d72','#d4e1e9','#006b57','#315f9e','#9b440b'))
    out=['<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="472" viewBox="0 0 1120 472">',
         '<title>Study 69. Format recovery and the incremental effect of delayed feedback</title>',
         '<desc>Invalid-answer fallback accounts for 562 of 595 extra correct responses. '
         'The feedback contrast did not clear the registered threshold.</desc>',
         f'<rect width="1120" height="472" rx="16" fill="{bg}"/>',
         '<g font-family="Arial, Helvetica, sans-serif">']

    def label(x,y,s,size=16,c=fg,weight=400,align='start'):
        out.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{c}" font-weight="{weight}" '
                   f'text-anchor="{align}">{s}</text>')

    def line(x,y,u,v,c=rule,w=1,dash='none'):
        out.append(f'<line x1="{x}" y1="{y}" x2="{u}" y2="{v}" stroke="{c}" '
                   f'stroke-width="{w}" stroke-dasharray="{dash}"/>')

    label(32,44,'Where did the extra correct answers come from?',27,fg,700)
    label(1088,42,'AEN   /   69     LEGALBENCH',15,accent,700,'end')
    label(32,76,'Five tasks   ·   1,081 evaluation items   ·   5,405 receiver decisions   ·   280 separate probe items',18,muted)
    line(32,98,1088,98)
    line(548,118,548,364)
    label(32,136,'Accuracy gain over local answers',20,fg,700)
    label(32,166,'Net additional correct decisions',16,muted)
    gain=arms['A']['correct']-arms['L']['correct']
    recovery=arms['I']['correct']-arms['L']['correct']
    share=recovery/gain
    label(32,213,f'{100*share:.2f}%',33,accent,700)
    label(183,211,'from invalid-answer fallback',18,fg,700)
    mid=round(32+480*share,2)
    line(32,246,mid,246,accent,26)
    line(mid,246,512,246,secondary,26)
    for i,(name,value,color) in enumerate([('Invalid local response',recovery,accent),
                                             ('Valid local response',gain-recovery,secondary)]):
        y=297+i*36
        line(32,y-6,49,y-6,color,9)
        label(60,y,name,17,fg)
        label(512,y,f'{value:+,} of {gain}',17,color,700,'end')
    label(582,136,'Feedback vs. fixed admission',20,fg,700)
    label(582,166,'Paid net utility gain per 1,000 decisions',16,muted)
    label(582,211,f"{primary['delta']:+.2f}  ·  95% interval [{primary['lower']:.2f}, {primary['upper']:.2f}]",21,fg,700)
    def x(v):
        return round(783+v*17,2)
    line(x(-10),275,x(15),275)
    for tick in [-10,-5,0,5,10,15]:
        line(x(tick),229 if tick in [0,10] else 270,x(tick),287,warn if tick==10 else muted,1.4,
             '4 4' if tick==10 else 'none')
        label(x(tick),308,str(tick),15,warn if tick==10 else muted,400,'middle')
    lo,hi=x(primary['lower']),x(primary['upper'])
    line(lo,250,hi,250,secondary,3)
    for p in [lo,hi]:
        line(p,242,p,258,secondary,2)
    out.append(f'<circle cx="{x(primary["delta"])}" cy="250" r="6" fill="{secondary}"/>')
    label(582,345,'The lower bound did not exceed +10.',18,warn,700)
    line(32,383,1088,383)
    label(32,416,f"Feedback changed {changed['different']} answers, prevented {-changed['loss_delta']} new errors and missed {-changed['gain_delta']} corrections.",19,fg,700)
    label(32,447,'Counts are item-weighted. The utility contrast weights tasks equally and charges all probes, including late ones.',16,muted)
    out.append('</g></svg>')
    svg='\n'.join(out)+'\n'
    ET.fromstring(svg)
    target=here.parents[2]/'assets'/('feedback-69-dark.svg' if dark else 'feedback-69.svg')
    target.write_text(svg,encoding='utf8',newline='\n')


draw(False)
draw(True)
