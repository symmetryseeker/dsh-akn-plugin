"""Render pre-specified contrasts from the paired audit."""
from pathlib import Path
import json
from html import escape

HERE=Path(__file__).resolve().parent
s=json.loads((HERE/'summary.json').read_bytes())
d=s['all']['paired']
plot=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1090 606" width="1090" height="606" role="img" aria-labelledby="title desc">',
      '<title id="title">Study 78 · Entity review</title>',
      '<desc id="desc">All three primary contrasts pass. Mixed sources beat private retries. Peer review fails to beat direct retrieval. Three receiver safeguards fail.</desc>',
      '<rect width="1090" height="606" rx="20" fill="#f7fafb"/>',
      '<g font-family="DejaVu Sans, Arial, sans-serif" fill="#172e44">']
def label(x,y,value,size=16,color='#172e44',weight=400,align='start'):
    plot.append(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{weight}" text-anchor="{align}" fill="{color}">{escape(value)}</text>')
def line(x,y,a,b,color,width=1,dash=''):
    plot.append(f'<line x1="{x}" x2="{a}" y1="{y}" y2="{b}" stroke="{color}" stroke-width="{width}" {dash}/>')
def scale(v):
    return round(347+(v+50)*2.47,2)
teal,red,muted='#007569','#ae471d','#516879'
label(34,36,'AEN   /   78     •     HELM   /   ENTITY MATCHING + IMPUTATION',15,teal,700)
label(34,78,'Do other models add value to historical advice?',31,weight=700)
label(34,110,'844 test items   /   405 connected groups   /   10 fixed models   /   paired 95% intervals',18,muted)
line(34,131,1053,131,'#cdd9e1')
label(34,161,'PRE-REGISTERED CONTRAST',14,muted,700)
label(1052,161,'UTILITY DIFFERENCE   [95% CI]',14,muted,700,'end')
for value in [-40,0,40,80,120]:
    x=scale(value)
    line(x,182,x,472,'#a3b3c2' if value==0 else '#dbe4ed',2 if value==0 else 1)
    label(x,495,str(value),14,muted,400,'middle')
x=scale(10)
line(x,178,x,472,red,1.5,'stroke-dasharray="5 4"')
label(x+8,161,'+10 threshold',14,red,700)
for i,(pair,name) in enumerate([('A-D','vs. hard checks alone'),('A-M','vs. majority vote'),('A-O','vs. keeping the first answer'),
                              ('mixed-private','Mixed vs. private retries¹'),('A-F','vs. filtered source ranking'),('A-T','vs. direct retrieval²')]):
    y=205+46*i+(14 if i>=3 else 0)
    if i==3:
        line(34,y-32,325,y-32,'#bccbd4')
    m,l,u=d[pair]
    color=teal if l>10 else red
    label(34,y+6,name,18,weight=600 if i==3 else 400)
    line(scale(l),y,scale(u),y,color,3)
    for v in (l,u):
        line(scale(v),y-6,scale(v),y+6,color,2)
    plot.append(f'<circle cx="{scale(m)}" cy="{y}" r="7" fill="{color}" stroke="white" stroke-width="1.4"/>')
    label(1052,y+6,f'{m:+.2f}   [{l:+.2f}, {u:+.2f}]',17,color,700,'end')
line(34,515,1054,515,'#cdd9e1')
label(34,543,'¹ Five models with matched prompt trials. All other rows compare the ten-model review policy.',16,muted)
label(34,570,'² Direct retrieval can supply an unseen answer. Three of ten receiver safeguards also failed.',16,muted)
plot.extend(['</g>','</svg>'])
with (HERE.parents[2]/'assets/neighbor-78.svg').open('w',encoding='utf8',newline='\n') as f:
    f.write('\n'.join(plot)+'\n')
