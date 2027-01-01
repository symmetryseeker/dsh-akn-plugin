"""Study 105. Display all prespecified tests and separate the two retrospective limits."""
from learn import HERE,load

s = load(HERE/'summary.json')
pairs = s['overall']['contrasts']
ink,sub,blue,teal = '#102e45','#486177','#235e88','#006e65'
parts = ['<svg xmlns="http://www.w3.org/2000/svg" width="1110" height="708" viewBox="0 0 1110 708" role="img" aria-labelledby="title desc">',
         '<title id="title">Transfer from M4 to M3 falls short of the registered targets</title>',
         '<desc id="desc">No comparison passes. Against private history the gain is minus 0.005 points. Even the best assignment to the four leaves can gain only 0.0084 points.</desc>',
         '<rect width="1110" height="708" rx="16" fill="#f7fafc"/>',
         '<g font-family="DejaVu Sans, Arial, sans-serif">']


def text(x,y,value,size=15,c=ink,bold=False,anchor='start'):
    weight = 700 if bold else 400
    parts.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{c}" font-weight="{weight}" text-anchor="{anchor}">{value}</text>')


def line(x,y,u,v,c,w=1,dash='none'):
    parts.append(f'<line x1="{x}" y1="{y}" x2="{u}" y2="{v}" stroke="{c}" stroke-width="{w}" stroke-dasharray="{dash}"/>')


def pos(value):
    return round(420+1650*value,2)


def signed(value):
    return f'{value:+.3f}'.replace('-','−') if value else '0.000'


text(40,39,'AEN    /    STUDY 105      •      M4 TO M3',15,blue,True)
text(1070,39,'1,912 M3 series     /     239 networks',15,sub,True,'end')
text(40,82,'No clear gain over private history on M3',31,ink,True)
text(40,115,'Improvement in sMAPE points. Positive values favor the learned selector. Bars show unadjusted 95% intervals.',16,sub)
text(40,160,'COMPARATOR',14,sub,True)
text(pos(.10),160,'0.10 margin',14,blue,True,'middle')
text(946,160,'MEAN',14,sub,True,'end')
text(1068,160,'ADJ. p',14,sub,True,'end')
for i in range(6):
    line(40,175+47*i,1070,175+47*i,'#d7e2ea')
for x in [-.05,0,.1,.2]:
    line(pos(x),175,pos(x),410,sub if x==0 else '#d7e2ea',1.5 if x==0 else 1)
    text(pos(x),431,str(x).replace('-','−'),14,sub,False,'middle')
line(pos(.10),169,pos(.10),410,blue,1.5,'4 4')
for i,(key,name) in enumerate(zip('PHDFT',['Private history','Pooled nearest four','Match private action','Fixed delivery','Before calibration'])):
    v=pairs[key]
    y=199+i*47
    text(40,y+5,name,17,ink,True)
    if v['ci95']:
        a,b=map(pos,v['ci95'])
        line(a,y,b,y,blue,3)
        for x in a,b:
            line(x,y-6,x,y+6,blue,2)
    else:
        text(449,y+5,'Identical decisions',15,sub)
    parts.append(f'<circle cx="{pos(v["mean"])}" cy="{y}" r="5" fill="{blue}"/>')
    text(946,y+6,signed(v['mean']),18,ink,True,'end')
    p=v['adjustedP']
    text(1068,y+5,'N/A' if p is None else f'{p:.3f}',16,sub,False,'end')
text(40,465,'No test passes the one-sided 0.10-point threshold after Bonferroni correction. Identical decisions have no test.',15,sub)
parts.append('<rect x="26" y="488" width="1058" height="197" rx="13" fill="#e8f0f5"/>')
text(46,524,'How much could the choice of source change?',21,ink,True)
for i,(key,name) in enumerate([('mean','Observed vs. private'),('leafCeiling','Best route per leaf'),('individualCeiling','Best route per series')]):
    x=201+353*i
    text(x,578,f'{pairs["P"][key]:+.4f}'.replace('-','−'),28,ink if not i else teal,True,'middle')
    text(x,607,name,16,sub,True,'middle')
    if i<2:
        line(x+177,541,x+177,618,'#c1d2de')
text(46,653,'The two upper limits use outcomes in hindsight. Neither is a deployable result.',16,sub)
parts.append('</g></svg>')
(HERE.parents[2]/'assets/deferral-105.svg').write_text('\n'.join(parts)+'\n',encoding='utf8',newline='\n')
