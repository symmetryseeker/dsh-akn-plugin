"""Render the registered series-level endpoint aggregated over independent networks."""
from common import HERE,load

s=load(HERE/'summary.json')
effects=s['overall']['contrasts']
ink,muted,teal,rust,blue='#112f43','#496578','#006f60','#a13a18','#265786'
parts=['<svg xmlns="http://www.w3.org/2000/svg" width="1110" height="717" viewBox="0 0 1110 717" role="img" aria-labelledby="title desc">',
       '<title id="title">M4 transfer across 2,135 eight-series networks</title>',
       '<desc id="desc">Two of five registered contrasts pass. Peer correction loses to private history and pooled retrieval. The private disadvantage remains when any single frequency is removed.</desc>',
       '<rect width="1110" height="717" rx="16" fill="#f7fafc"/>',
       '<g font-family="DejaVu Sans, Arial, sans-serif">']


def text(x,y,value,size=15,c=ink,bold=False,anchor='start'):
    w = 700 if bold else 400
    parts.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{c}" font-weight="{w}" text-anchor="{anchor}">{value}</text>')


def line(x,y,u,v,c,w=1,dash='none'):
    parts.append(f'<line x1="{x}" y1="{y}" x2="{u}" y2="{v}" stroke="{c}" stroke-width="{w}" stroke-dasharray="{dash}"/>')


def pos(value):
    return round(435+245*value,2)


def signed(value):
    return f'{value:+.3f}'.replace('-','−')


text(40,39,'AEN    /    STUDY 102      •      M4 FORECASTING',15,blue,True)
text(1070,39,'17,080 series     /     2,135 networks',15,muted,True,'end')
text(40,82,'Peer corrections fall short of private history',33,ink,True)
text(40,114,'Change in sMAPE, percentage points. Positive values favor sharing. Bars show unadjusted 95% intervals.',17,muted)
text(40,160,'COMPARATOR',14,muted,True)
text(360,160,'0.10 margin',14,blue,True)
text(726,160,'Sharing better   →',14,teal,True)
text(955,160,'MEAN',14,muted,True,'end')
text(1068,160,'TEST',14,muted,True,'end')
for i in range(6):
    line(40,175+47*i,1070,175+47*i,'#d7e2ea')
for x in [-.4,0,.5,1,1.5]:
    line(pos(x),175,pos(x),410,muted if x==0 else '#d7e2ea',1.5 if x==0 else 1)
    text(pos(x),431,str(x).replace('-','−'),14,muted,False,'middle')
line(pos(.10),169,pos(.10),410,blue,1.5,'4 4')
for i,(key,name) in enumerate(zip('PHFEN',['Private history','Pooled nearest four','Fixed delivery','Uniform average','Last value'])):
    v=effects[key]
    y=199+i*47
    color=teal if v['passed'] else rust if v['mean']<0 else muted
    text(40,y+5,name,17,ink,True)
    a,b=map(pos,v['ci95'])
    line(a,y,b,y,color,3)
    for x in a,b:
        line(x,y-6,x,y+6,color,2)
    parts.append(f'<circle cx="{pos(v["mean"])}" cy="{y}" r="6" fill="{color}"/>')
    text(955,y+6,signed(v['mean']),18,color,True,'end')
    text(1068,y+5,'Pass' if v['passed'] else 'Miss',16,color,True,'end')
text(40,466,'One-sided tests above 0.10 points, Bonferroni adjusted across five comparisons.',15,muted)
parts.append('<rect x="26" y="492" width="1058" height="202" rx="13" fill="#e8f0f5"/>')
text(46,525,'Against private history by frequency',21,ink,True)
text(1061,524,'Descriptive estimates',15,muted,False,'end')
for j,(f,batch) in enumerate(s['frequencies'].items()):
    x=124+172*j
    gain=batch['contrasts']['P']['mean']
    text(x,561,f,16,muted,True,'middle')
    text(x,599,signed(gain),24,rust if gain<0 else teal,True,'middle')
    text(x,626,str(batch['n']//8)+' networks',14,muted,False,'middle')
    if j!=5:
        line(x+86,543,x+86,633,'#cddae4')
drop=effects['P']['without'].values()
text(46,670,'Dropping any one frequency leaves the overall difference between '+signed(min(drop))+' and '+signed(max(drop))+' points.',16,ink)
parts.append('</g></svg>')
(HERE.parents[2]/'assets/forecast-102.svg').write_text('\n'.join(parts)+'\n',encoding='utf8',newline='\n')
