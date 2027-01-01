"""Task-level effects. The two right columns separate the controls."""
from pathlib import Path
from html import escape
import json

HERE=Path(__file__).resolve().parent
read=lambda f:json.loads((HERE/f).read_bytes())
summary=read('summary.json')
tasks=read('inputs.json')['datasets']
a=read('accounting.json')
ink,muted,teal,rust,grid='#142e46','#526779','#00746b','#b84423','#d4dfe7'
svg=['<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="665" viewBox="0 0 1200 665" role="img" aria-labelledby="title desc">',
     '<title id="title">AEN study 81. Complementary observations and governance</title>',
     '<desc id="desc">Seven of eight tasks cleared both main thresholds. Weighting reduced net utility relative to equal weights on six tasks.</desc>',
     '<rect width="1200" height="665" rx="18" fill="#f7fafb"/>',
     '<g font-family="DejaVu Sans, Arial, sans-serif">']
def text(x,y,t,size=17,c=ink,w=400,anchor='start'):
    svg.append(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{w}" text-anchor="{anchor}" fill="{c}">{escape(t)}</text>')
def line(x,y,u,v,c=grid,width=1):
    svg.append(f'<line x1="{x}" y1="{y}" x2="{u}" y2="{v}" stroke="{c}" stroke-width="{width}"/>')
def bar(x,y,d,scale):
    z=x+d*scale
    col=teal if d>0 else rust if d<0 else muted
    if d:
        svg.append(f'<rect x="{min(x,z):.2f}" y="{y-8}" width="{abs(z-x):.2f}" height="16" rx="3" fill="{col}"/>')
    else:
        line(x-2,y,x+2,y,muted,4)
text(34,37,'AEN   /   81       •       8 DATASETS     /     35 RECEIVING VIEWS     /     2,814 HELD-OUT ITEMS',15,teal,700)
text(34,82,'New observations helped more than learned weights',33,ink,700)
text(34,116,'Net utility differences. Both primary contrasts cleared +10 on seven datasets. The protocol required eight.',18,muted)
line(34,141,1166,141)
columns=[('total','vs. private review','Two other views vs. same view',234,284,1.12,616),
         ('sources','Peer selection','Selected vs. cyclic, equal weights',650,666,4.6,877),
         ('weight','Reweighting','Same peers, learned vs. equal',909,1038,4.6,1166)]
text(34,181,'Dataset',18,ink,700)
for k,title,detail,left,x,scale,end in columns:
    text(left,178,title,19,ink,700)
    text(left,201,detail,13,muted)
    line(x,218,x,537,'#9aafbf')
for x in [630,893]: line(x,158,x,588)
for i,t in enumerate(tasks):
    y=238+40*i
    name=t['name']
    text(34,y+6,name,18)
    for k,title,detail,left,x,scale,end in columns:
        d=a['tasks'][name]['terms'][k]
        bar(x,y,d,scale)
        text(end,y+6,f'{d:+.2f}' if d else '0.00',16,teal if d>0 else rust if d<0 else muted,600,'end')
line(34,545,1166,545)
text(34,578,'Mean',19,ink,700)
for k,_,_,left,x,scale,end in columns:
    m=a['means'][k]
    text(end,578,f'{m:+.2f}',21,teal if m>0 else rust,700,'end')
text(34,615,'Bar scales differ by column. The two right columns are descriptive and do not sum to the private contrast.',16,muted)
text(34,640,'The primary test failed. Equal-weight review used exactly the same reports as the learned weighting rule.',16,muted)
svg.extend(['</g>','</svg>'])
with (HERE.parents[2]/'assets/multiview-81.svg').open('w',encoding='utf8',newline='\n') as f:
    f.write('\n'.join(svg)+'\n')
