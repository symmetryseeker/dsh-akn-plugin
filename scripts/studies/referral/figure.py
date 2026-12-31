"""Draw locked estimates and descriptive attribution on separate scales."""
from html import escape
import json
from pathlib import Path

HERE=Path(__file__).resolve().parent
r=json.loads((HERE/'summary.json').read_bytes())
a=json.loads((HERE/'accounting.json').read_bytes())
ink,gray,teal,rust,grid='#142f47','#53677b','#007268','#ad451c','#d3dde4'
svg=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1100 638" width="1100" height="638" role="img" aria-labelledby="title desc">',
     '<title id="title">Selective referral on HELM BBQ</title>',
     '<desc id="desc">Better than original answers, but no demonstrated gain over local retrieval or private retries. All four active cells reversed sign.</desc>',
     '<rect width="1100" height="638" rx="18" fill="#f7fafb"/>',
     '<g font-family="DejaVu Sans, Arial, sans-serif">']
def text(x,y,s,size=17,fill=ink,weight=400,align='start'):
    svg.append(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{weight}" text-anchor="{align}" fill="{fill}">{escape(s)}</text>')
def line(x,y,u,v,col=grid,width=1):
    svg.append(f'<line x1="{x}" x2="{u}" y1="{y}" y2="{v}" stroke="{col}" stroke-width="{width}"/>')
def dot(x,y,col):
    svg.append(f'<circle cx="{x}" cy="{y}" r="6" stroke="white" stroke-width="1" fill="{col}"/>')
def scale(x):
    return round(352+1.03*x,2)

text(34,37,'AEN   /   79     •     HELM BBQ     /     542 HELD-OUT ITEMS     /     115 GROUPS',15,teal,700)
text(34,82,'Does asking peers improve on local retrieval?',32,ink,700)
text(34,115,'Pre-registered net utility differences, with paired 95% intervals. All three lower limits must exceed +10.',17,gray)
line(34,137,1066,137)
for v in [-50,0,100,200,300,400]:
    x=scale(v)
    line(x,154,x,275,grid if v else gray)
    text(x,297,str(v),14,gray,400,'middle')
line(scale(10),154,scale(10),275,rust,1.5)
for j,(pair,name) in enumerate([('A-B','vs. adaptive retrieval'),('A-O','vs. the initial answer'),('A-P','vs. private retries')]):
    y=173+43*j
    m,l,u=r['all']['paired'][pair]
    color=teal if l>10 else rust
    text(34,y+6,name,18)
    line(scale(l),y,scale(u),y,color,3)
    for k in (l,u):
        line(scale(k),y-6,scale(k),y+6,color,2)
    dot(scale(m),y,color)
    text(1065,y+6,f'{m:+.2f}  [{l:+.2f}, {u:+.2f}]',17,color,700,'end')
line(34,320,1066,320)
text(34,354,'After scoring   /   Forecast and observed utility per referral',22,ink,700)
text(34,383,'Only four receiver / evidence cells triggered requests. The direction reversed in every active cell.',17,gray)
text(892,413,'Forecast',15,teal,700,'end')
text(1064,413,'Observed',15,rust,700,'end')
line(551,415,551,558,gray)
text(551,575,'0',14,gray,400,'middle')
for j,(key,name) in enumerate([('0.0','GPT-J 6B'),('1.0','GPT-NeoX 20B'),('3.1','OPT 66B'),('4.1','OPT 175B')]):
    m=a[key]['predicted_per_call']
    d=a[key]['realized_per_call']
    y=432+38*j
    text(34,y+6,name)
    text(265,y+6,str(a[key]['counts']['calls'])+' calls',15,gray,400,'end')
    line(551+.86*d,y,551+.86*m,y,grid,4)
    dot(551+.86*d,y,rust)
    dot(551+.86*m,y,teal)
    text(892,y+6,f'{m:+.2f}',17,teal,700,'end')
    text(1064,y+6,f'{d:+.2f}',17,rust,700,'end')
line(34,588,1066,588)
text(34,617,'482 referrals across 2,710 recipient decisions. Reused questions count once within each group.',16,gray)
svg.extend(['</g>','</svg>'])
with (HERE.parents[2]/'assets/referral-79.svg').open('w',encoding='utf8',newline='\n') as f:
    f.write('\n'.join(svg)+'\n')
