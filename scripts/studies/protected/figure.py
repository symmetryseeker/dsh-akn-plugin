"""Visual separation of observed results and a label-free upper bound."""
import json
from html import escape
from pathlib import Path

HERE=Path(__file__).resolve().parent
s=json.loads((HERE/'summary.json').read_bytes())
d=json.loads((HERE/'accounting.json').read_bytes())
ink,muted,teal,pale,rust,grid='#162f48','#51657a','#006d60','#9bcfc7','#a74320','#d8e1e9'
svg=['<svg xmlns="http://www.w3.org/2000/svg" width="1110" height="622" viewBox="0 0 1110 622" role="img" aria-labelledby="title desc">',
     '<title id="title">Protected review across 23 OpenML tasks</title>',
     '<desc id="desc">On each registered comparison two tasks cleared the useful threshold. The upper limits were eight, nine and eight tasks, all below seventeen.</desc>',
     '<rect width="1110" height="622" rx="18" fill="#f8fafc"/>',
     '<g font-family="DejaVu Sans, Arial, sans-serif">']
def txt(x,y,t,size=17,c=ink,w=400,anchor='start'):
    svg.append(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{w}" text-anchor="{anchor}" fill="{c}">{escape(t)}</text>')
def block(x,y,w,h,c,r=4):
    svg.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{c}"/>')
def line(x,y,u,v,c=grid,width=1):
    svg.append(f'<line x1="{x}" y1="{y}" x2="{u}" y2="{v}" stroke="{c}" stroke-width="{width}"/>')
txt(34,38,'AEN   /   80      •      OPENML-CC18 SUBSET     /     ONE OUTER FOLD     /     FIVE CLASSIFIERS',15,teal,700)
txt(34,84,'Too few decisions could change the result',33,ink,700)
txt(34,119,'Tasks gaining more than 10 net utility units. Each comparison required at least 17 of 23 tasks.',18,muted)
line(34,141,1076,141)
for x,c,label in [(34,teal,'Observed'),(198,pale,'Additional tasks possible at most'),(590,grid,'Out of reach for fixed outputs')]:
    block(x,161,16,16,c,2)
    txt(x+24,175,label,16)
txt(962,175,'Actual / limit',15,muted,700)
for j,(arm,label) in enumerate([('B','Local retrieval'),('P','Tuned private review'),('Q','Same-time private review')]):
    y=218+j*64
    n=s['effects']['A-'+arm]['wins']
    upper=d['max_wins'][arm]
    txt(34,y+23,label,18)
    for i in range(23):
        block(302+27*i,y,22,35,teal if i<n else pale if i<upper else grid)
    txt(1010,y+24,f'{n} / {upper}',21,ink,700,'middle')
x=302+16*27+11
line(x,208,x,389,rust,2)
txt(x,202,'17 required',15,rust,700,'middle')
txt(34,418,'The limit uses all possible common labels for each test example, with predictions and reads held fixed.',16,muted)
line(34,440,1076,440)
txt(34,475,'Where the gain over local retrieval went',21,ink,700)
terms=d['means']
for x,val,c,label in [(34,terms['new_correct'],teal,'New corrections'),(312,-terms['new_wrong'],rust,'New errors'),(566,-terms['extra_cost'],rust,'Review costs'),(828,s['effects']['A-B']['avg'],teal,'Net difference')]:
    txt(x,518,f'{val:+.2f}',28,c,700)
    txt(x,543,label,16,muted)
txt(34,591,'Task-weighted means. The upper bound was calculated after scoring. No threshold was changed.',16,muted)
svg.extend(['</g>','</svg>'])
with (HERE.parents[2]/'assets/protected-80.svg').open('w',encoding='utf8',newline='\n') as f:
    f.write('\n'.join(svg)+'\n')
