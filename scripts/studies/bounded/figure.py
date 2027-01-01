"""All registered comparisons, including the private and unrestricted alternatives."""
from data import OUT,load

s = load(OUT/'summary.json')['overall']
pairs = s['contrasts']
ink,muted,teal,rust,blue = '#112f43','#496578','#006f60','#9c401f','#265786'
parts = ['<svg xmlns="http://www.w3.org/2000/svg" width="1110" height="711" viewBox="0 0 1110 711" role="img" aria-labelledby="title desc">',
         '<title id="title">Limiting the size of a forecast correction reduces harm</title>',
         '<desc id="desc">The only passing comparison uses identical suggestions without the cap. Compared with matched private history, the estimated improvement is slightly negative.</desc>',
         '<rect width="1110" height="711" rx="16" fill="#f7fafc"/>',
         '<g font-family="DejaVu Sans, Arial, sans-serif">']


def text(x,y,value,size=15,c=ink,bold=False,anchor='start'):
    weight = 700 if bold else 400
    parts.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{c}" font-weight="{weight}" text-anchor="{anchor}">{value}</text>')


def line(x,y,u,v,c,w=1,dash='none'):
    parts.append(f'<line x1="{x}" y1="{y}" x2="{u}" y2="{v}" stroke="{c}" stroke-width="{w}" stroke-dasharray="{dash}"/>')


def pos(value):
    return round(395+1420*value,2)


def signed(value):
    return f'{value:+.3f}'.replace('-','−')


text(40,39,'AEN    /    STUDY 104      •      M4 FORECASTING',15,blue,True)
text(1070,39,'24,576 new series     /     3,072 networks',15,muted,True,'end')
text(40,82,'A cap reduces harm from the same suggestions',32,ink,True)
text(40,115,'Improvement in sMAPE points for bounded sharing. Positive is better. Bars show unadjusted 95% intervals.',17,muted)
text(40,160,'COMPARATOR',14,muted,True)
text(pos(.10),160,'0.10 margin',14,blue,True,'middle')
text(965,160,'MEAN',14,muted,True,'end')
text(1068,160,'TEST',14,muted,True,'end')
for i in range(6):
    line(40,175+47*i,1070,175+47*i,'#d7e2ea')
for x in [-.05,0,.1,.2,.3]:
    line(pos(x),175,pos(x),410,muted if x==0 else '#d7e2ea',1.5 if x==0 else 1)
    text(pos(x),431,str(x).replace('-','−'),14,muted,False,'middle')
line(pos(.10),169,pos(.10),410,blue,1.5,'4 4')
for i,(key,name) in enumerate(zip('PHFBU',['Matched private history','Pooled nearest four','Fixed delivery','Private first forecast','Same advice, no cap'])):
    v=pairs[key]
    y=199+i*47
    color=teal if v['passed'] else muted
    text(40,y+5,name,17,ink,True)
    a,b=map(pos,v['ci95'])
    line(a,y,b,y,color,3)
    for x in a,b:
        line(x,y-6,x,y+6,color,2)
    parts.append(f'<circle cx="{pos(v["mean"])}" cy="{y}" r="5" fill="{color}"/>')
    text(965,y+6,signed(v['mean']),18,color,True,'end')
    text(1068,y+5,'Pass' if v['passed'] else 'Miss',16,color,True,'end')
text(40,465,'One-sided tests above 0.10 points, Bonferroni adjusted across five comparisons.',15,muted)
parts.append('<rect x="26" y="489" width="1058" height="200" rx="13" fill="#e8f0f5"/>')
text(46,525,'What changed relative to the private first forecast?',21,ink,True)
for col,head in [(485,'Gross gain'),(650,'Gross harm'),(805,'Net gain'),(1045,'Worst regression')]:
    text(col,562,head,16,muted,True,'end')
for i,(arm,label) in enumerate([('U','No cap'),('D','5-point cap')]):
    y=597+34*i
    v=s['outputs'][arm]
    text(46,y,label,18,ink,True)
    for col,val,c in [(485,v['gross'],teal),(650,v['harm'],rust),(1045,v['maxHarm'],ink)]:
        text(col,y,f'{val:.3f}',18,c,True,'end')
    net=v['gross']-v['harm']
    text(805,y,signed(net),18,teal if net>0 else rust,True,'end')
text(46,666,'Gross gain and harm average over all series, including forecasts that did not change.',15,muted)
parts.append('</g></svg>')
(OUT.parents[2]/'assets/bounded-104.svg').write_text('\n'.join(parts)+'\n',encoding='utf8',newline='\n')
