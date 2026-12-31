"""Rebuild the joint comparisons and refusal accounting from the offline audit."""
from pathlib import Path
from xml.etree import ElementTree as ET
import json

here = Path(__file__).resolve().parent
data = json.loads((here/'summary.json').read_text())['raw']
arms, events = data['arms'],data['events']


def draw(dark):
    bg, fg, muted, rule, accent, blue, warn = (
        ('#101e2b','#f0f7ff','#bbcee0','#344961','#64e0c2','#9cc3ff','#ffc581') if dark else
        ('#f7fafc','#102d44','#455d72','#d4e1e9','#006b57','#315f9e','#9b440b'))
    svg = ['<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="542" viewBox="0 0 1120 542">',
           '<title>Study 73. Selective adoption of QuAC answers</title>',
           '<desc>The gate avoided 136 regressions and missed 94 improvements. The net gain '
           'over the calibrated single model did not meet the joint target.</desc>',
           f'<rect width="1120" height="542" rx="16" fill="{bg}"/>',
           '<g font-family="Arial, Helvetica, sans-serif">']
    def label(x,y,text,size=16,color=fg,weight=400,align='start'):
        svg.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{color}" '
                   f'font-weight="{weight}" text-anchor="{align}">{text}</text>')

    def line(x,y,u,v,color=rule,width=1):
        svg.append(f'<line x1="{x:.2f}" y1="{y}" x2="{u:.2f}" y2="{v}" '
                   f'stroke="{color}" stroke-width="{width}"/>')

    label(34,36,'AEN   /   STUDY 73     •     QuAC',15,accent,700)
    label(1084,36,'5 models    /    552 original questions    /    397 article groups',15,muted,400,'end')
    label(34,80,'Selective adoption avoided losses but missed useful answers',29,fg,700)
    line(34,101,1086,101)
    label(34,137,'Net utility of selective adoption against two baselines',20,fg,700)
    label(1084,137,'Group mean and 95% interval',16,muted,600,'end')
    x=lambda v: 311+4.1*(v+15)
    for tick in [0,10,50,100]:
        color = warn if tick==10 else muted
        line(x(tick),163,x(tick),252,color if tick in (0,10) else rule,1.5)
        label(x(tick),274,'+10' if tick==10 else str(tick),14,color,600,'middle')
    for i,(arm,title,color) in enumerate([('C','Always adopt the review',blue),('S','Use the best on calibration',warn)]):
        y=183+49*i
        test=data['tests'][arm]
        label(34,y+5,title,17,fg,600)
        lo,hi=x(test['lower']),x(test['upper'])
        line(lo,y,hi,y,color,4)
        for edge in (lo,hi):
            line(edge,y-9,edge,y+9,color,3)
        svg.append(f'<circle cx="{x(test["delta"]):.2f}" cy="{y}" r="7" fill="{color}"/>')
        label(1085,y+6,f"{test['delta']:+.2f}    [{test['lower']:+.2f}, {test['upper']:+.2f}]",17,color,600,'end')
    label(34,306,'Both lower bounds had to exceed +10. The single-model comparison fell short.',17,warn,600)
    line(34,328,1086,328)
    label(34,365,'What happened when the review differed from the first choice?',20,fg,700)
    label(1084,365,f"{events['same']['n']} other cases agreed",15,muted,500,'end')
    for j,(key,name,words) in enumerate([('accept','Accepted',['gains','regressions','ties']),
                                          ('veto','Rejected',['missed gains','avoided losses','ties'])]):
        y=405+42*j
        e=events[key]
        label(34,y,f"{name}   {e['n']}",17,fg,600)
        for k,field in enumerate(['up','down','tie']):
            good=(field=='up')==(key=='accept')
            c=muted if field=='tie' else accent if good else warn
            label([300,600,945][k],y,f"{e[field]} {words[k]}",18,c,600)
    line(34,471,1086,471)
    label(34,509,f"Token F1 rose from {arms['S']['f1']:.2f} to {arms['A']['f1']:.2f}. Reading five answers incurred 4.5 extra simulated cost units per question.",16,muted,500)
    svg.append('</g></svg>')
    text='\n'.join(svg)+'\n'
    ET.fromstring(text)
    filename='adoption-73-dark.svg' if dark else 'adoption-73.svg'
    (here.parents[2]/'assets'/filename).write_text(text,encoding='utf8',newline='\n')


for mode in [False,True]:
    draw(mode)
