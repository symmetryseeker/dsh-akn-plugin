"""Display registered transfer costs with the fixed and per-session ceilings separate."""
from html import escape
from pathlib import Path
import json
HERE=Path(__file__).resolve().parent
s=json.loads((HERE/'summary.json').read_bytes())
ink,muted,teal,rust,grid='#193248','#4b6075','#006f64','#a44724','#ccdae3'
svg=['<svg xmlns="http://www.w3.org/2000/svg" width="1230" height="861" viewBox="0 0 1230 861" role="img" aria-labelledby="t d">',
     '<title id="t">Study 85. Savings over serial review versus gains from switching.</title>',
     '<desc id="d">Adaptive dispatch saved over ten percent against serial on thirteen tasks. None saved over one percent against the best fixed route by receiver. Perfect switching could clear that target in only four tasks.</desc>',
     '<rect width="1230" height="861" rx="17" fill="#f6fafb"/>','<g font-family="DejaVu Sans, Arial, sans-serif">']


def text(x,y,t,size=17,color=ink,bold=400,anchor='start'):
    svg.append(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{bold}" fill="{color}" text-anchor="{anchor}">{escape(t)}</text>')


def line(x,y,u,v,col=grid,width=1,attr=''):
    svg.append(f'<line x1="{x}" y1="{y}" x2="{u}" y2="{v}" stroke="{col}" stroke-width="{width}" {attr}/>')


def pos(r):
    return round(361+433*r,3)


text(32,36,'AEN   /   STUDY 85       UCR TIME SERIES    •    17 TASK FAMILIES',15,teal,700)
text(32,78,'Progressive review saved bytes. Switching rarely helped.',31,ink,700)
text(32,115,'Each comparison required 13 families above its margin. Decisions matched full review in all 15,870 cases.',18,muted)
line(31,138,1196,138)
text(31,179,'Task family',18,ink,700)
text(321,170,'Against serial review',18,ink,700)
text(321,194,'13 / 17 above 10%',16,teal,700)
text(861,170,'Against best fixed per receiver',18,ink,700)
text(904,194,'0 / 17 above 1%',16,rust,700,'middle')
text(1116,194,'4 / 17 above 1%',16,muted,700,'middle')
text(904,219,'Actual savings',15,muted,400,'middle')
text(1116,219,'Perfect switching',15,muted,400,'middle')
for k in (0,10,30,50,70):
    x=pos(k/100)
    text(x,219,f'{k}%',14,teal if k==10 else muted,400,'middle')
    line(x,228,x,723,teal if k==10 else muted if k==0 else grid,1,'stroke-dasharray="4 4"' if k==10 else '')
rows=[(n,d['total']) for n,d in s['tasks'].items()]
for j,(name,t) in enumerate(sorted(rows,key=lambda v:v[1]['A']/v[1]['E'])):
    y=245+j*29
    a,b,c=1-t['A']/t['E'],1-t['A']/t['H'],1-t['I']/t['H']
    col=teal if a>.1 else rust if a<0 else muted
    text(31,y+5,name,16)
    line(pos(0),y,pos(a),y,col,9)
    text(772,y+6,f'{a:.2%}',16,col,700,'end')
    text(904,y+6,f'{b:.2%}',16,rust if b<0 else muted,700 if b<0 else 400,'middle')
    text(1116,y+6,f'{c:.2%}',16,teal if c>.01 else muted,700 if c>.01 else 400,'middle')
line(31,732,1196,732)
text(31,765,'Family mean',18,ink,700)
for x,k in [(772,'AE'),(904,'AH'),(1116,'IH')]:
    text(x,765,f"{s['effects'][k]['mean']:.2%}",19,ink,700,'end' if x==772 else 'middle')
text(31,806,'The fixed comparator picks one route per receiver in hindsight. Perfect switching picks the cheaper route per session.',16,muted)
text(31,835,'Local serialized requests and replies only. No online traffic, latency or task accuracy was measured.',16,muted)
svg.append('</g></svg>')
(HERE.parents[2]/'assets'/'dispatch-85.svg').write_text('\n'.join(svg)+'\n',encoding='utf8',newline='\n')
