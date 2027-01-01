"""Render all registered contrasts. The hindsight limit is a distinct quantity."""
import json
from base import HERE

summary = json.loads((HERE/'summary.json').read_bytes())['overall']
pairs = summary['comparisons']
ink,dim,teal,rust,blue = '#152e44','#465e75','#007465','#a33f1b','#255783'
svg = ['<svg xmlns="http://www.w3.org/2000/svg" width="1110" height="676" viewBox="0 0 1110 676" role="img" aria-labelledby="title desc">',
       '<title id="title">Shared experience and whole-script selection</title>',
       '<desc id="desc">Three of seven comparisons pass. Gains over matched private experience are near zero. Even perfect choice among 27 scripts cannot deliver a one percent improvement over the best fixed operator.</desc>',
       '<rect width="1110" height="676" rx="16" fill="#f8fbfe"/>',
       '<g font-family="DejaVu Sans, Arial, sans-serif">']


def label(x,y,value,size=15,color=ink,bold=False,anchor='start'):
    weight = 700 if bold else 400
    svg.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{color}" font-weight="{weight}" text-anchor="{anchor}">{value}</text>')


def line(x,y,u,v,color,width=1,dash='none'):
    svg.append(f'<line x1="{x}" y1="{y}" x2="{u}" y2="{v}" stroke="{color}" stroke-width="{width}" stroke-dasharray="{dash}"/>')


def x(value):
    return round(324+102*value,2)


label(32,35,'AEN   /   STUDY 100      •      DEVELOPMENT REPLAY',14,teal,True)
label(32,78,'Joint repair is strong even without shared history',29,ink,True)
label(32,110,'160 reused job shops   •   Same initial schedule   •   18 edits per policy   •   Positive = shorter completion time',16,dim)
for px,title in [(32,'Comparison'),(262,'Mean reduction (%)'),(696,'Mean  [95% CI]'),(930,'Ceiling'),(1023,'Test')]:
    label(px,156,title,15,dim,True)
for t in [0,1,2,3]:
    color = rust if t==1 else dim if t==0 else '#cfdae6'
    line(x(t),173,x(t),490,color,1.5 if t in [0,1] else 1,'5 4' if t==1 else 'none')
    label(x(t),514,str(t),14,rust if t==1 else dim,t==1,'middle')
for j,(a,title) in enumerate([('P','Private experience'),('F','Fixed from history'),('C','First-stage feedback'),
                                ('A','Adjacent swap'),('I','Block insertion'),('R','Joint repair'),('G','Greedy search')]):
    rec = pairs[a]
    mu,cap = rec['mean'],rec['ceiling']
    lo,hi = rec['ci95']
    color = teal if rec['passed'] else rust if hi<0 else blue
    y = 194+46*j
    label(32,y+6,title,17,ink,True)
    line(x(lo),y,x(hi),y,color,3)
    for z in (lo,hi):
        line(x(z),y-6,x(z),y+6,color,2)
    svg.append(f'<circle cx="{x(mu)}" cy="{y}" r="5" fill="{color}"/>')
    label(696,y+6,f'{mu:+.2f}  [{lo:.2f}, {hi:.2f}]',16,color,True)
    label(960,y+6,f'{cap:.2f}%',16,ink,True,'middle')
    label(1043,y+6,'Pass' if rec['passed'] else 'Fail',15,teal if rec['passed'] else dim,True,'middle')
svg.append('<rect x="25" y="536" width="1060" height="118" rx="10" fill="#e6eff6"/>')
label(46,570,'The ceiling assumes perfect hindsight over all 27 scripts. Against private experience it is only 0.74%.',17,ink,True)
label(46,603,'Dashed line = 1% margin. Seven one-sided tests with Bonferroni correction. Intervals are unadjusted.',15,dim)
label(46,629,'Fixed selection always chose joint repair. Equal graph-check counts allow different numbers of machine edits.',15,dim)
svg.append('</g></svg>')
(HERE.parents[2]/'assets/block-100.svg').write_text('\n'.join(svg)+'\n',encoding='utf8',newline='\n')
