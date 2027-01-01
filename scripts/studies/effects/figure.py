"""Rebuild the cost and error tradeoff from the public paired counts."""
import json
from pathlib import Path

here = Path(__file__).resolve().parent
result = json.loads((here/'summary.json').read_bytes())
arms = result['network']['arms']
count = result['network']['windows']
ink, dim, teal, orange = '#122d42','#486077','#087568','#b34627'
svg = ['<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="543" viewBox="0 0 1080 543" role="img" aria-labelledby="title desc">',
       '<title id="title">When should a peer change a tool operation?</title>',
       '<desc id="desc">Retrospective replay of 210 tasks. Matching changed operations prevents many regressions but loses corrections. Rejecting any novel call gives the highest sample utility of these four rules.</desc>',
       '<rect width="1080" height="543" rx="16" fill="#fbfcff"/>',
       '<g font-family="DejaVu Sans, Arial, sans-serif">']


def text(x,y,label,size=15,color=ink,bold=False,align='start'):
    svg.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{color}" text-anchor="{align}" font-weight="{700 if bold else 400}">{label}</text>')


def bar(x,y,w,h,color):
    svg.append(f'<rect x="{x:.3f}" y="{y}" width="{w:.3f}" height="{h}" fill="{color}"/>')


text(29,32,'AEN    /    STUDY 96     •     DEVELOPMENT REPLAY    /    τ²-BENCH',14,teal,True)
text(29,71,'Which peer suggestions are worth keeping?',28,ink,True)
text(29,101,'Each correction earns 1 unit. Each regression costs 2. All changes use the same local selection as reference.',15,dim)
text(29,149,'Selection rule',15,ink,True)
text(435,149,'Loss × 2',15,orange,True,'middle')
text(658,149,'Gain',15,teal,True,'middle')
text(897,149,'Net / 100',15,ink,True,'end')
text(1044,149,'Success',15,ink,True,'end')
center = 541
scale = 24
for v in range(-8,9,2):
    x = center+v*scale
    bar(x,164,1,209,'#9aabbb' if v==0 else '#dbe5ec')
    text(x,391,str(v),13,dim,False,'middle')
for i,(key,name) in enumerate([('D','Unrestricted peer selection'),('S','Same operations only'),
                               ('T','Match changed operations'),('N','Reject any novel call')]):
    a = arms[key]
    y = 190+i*51
    text(30,y+6,key,16,dim,True)
    text(59,y+6,name,16)
    loss = 200*a['losses']/count
    gain = 100*a['gains']/count
    assert max(loss,gain)<9
    bar(center-loss*scale,y-10,loss*scale,20,orange)
    bar(center,y-10,gain*scale,20,teal)
    text(897,y+6,f"{a['utility100']:+.2f}",17,ink,True,'end')
    text(1044,y+6,f"{a['successPct']:.2f}%",16,ink,False,'end')
bar(29,410,1022,1,'#dbe5ec')
pair = result['contrasts']['D']
lo,hi = pair['interval']
text(29,444,f"Primary contrast, T vs. D     {pair['delta100']:+.2f} units per 100     •     Adjusted interval [{lo:+.2f}, {hi:+.2f}]",18,ink,True)
text(29,480,'210 paired tasks. Six Bonferroni-adjusted intervals. Prior outcomes were known when designing this replay.',15,dim)
text(29,510,'Review costs excluded. Matching one other model does not establish independent evidence or authorization.',15,dim)
svg.append('</g></svg>')
(here.parents[2]/'assets'/'effects-96.svg').write_text('\n'.join(svg)+'\n',encoding='utf8',newline='\n')
