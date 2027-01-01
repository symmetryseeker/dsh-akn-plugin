"""Render every registered contrast and distinguish the post-hoc certificate."""
import json
from inputs import HERE

summary = json.loads((HERE/'summary.json').read_bytes())
caps = json.loads((HERE/'limits.json').read_bytes())
cert = json.loads((HERE/'certificate.json').read_bytes())
ink,dim,teal,rust,blue = '#142e40','#476278','#007266','#a74219','#255a89'
svg = ['<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="662" viewBox="0 0 1100 662" role="img" aria-labelledby="title desc">',
       '<title id="title">Does routing outperform strong fixed sources?</title>',
       '<desc id="desc">Only the comparison to private retries passes. Against the best historical rule, even perfect selection from all sixteen proposals cannot pass the registered test.</desc>',
       '<rect width="1100" height="662" rx="16" fill="#f8fbfe"/>',
       '<g font-family="DejaVu Sans, Arial, sans-serif">']


def label(x,y,value,size=15,color=ink,bold=False,anchor='start'):
    weight = 700 if bold else 400
    svg.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{color}" font-weight="{weight}" text-anchor="{anchor}">{value}</text>')


def line(x,y,u,v,color,width=1,dash='none'):
    svg.append(f'<line x1="{x}" y1="{y}" x2="{u}" y2="{v}" stroke="{color}" stroke-width="{width}" stroke-dasharray="{dash}"/>')


def x(v):
    return round(269+59*(v+1),2)


label(32,35,'AEN   /   STUDY 98      •      JOB SHOP SCHEDULING',14,teal,True)
label(32,76,'Adaptive allocation beats private retries by 5.36%',29,ink,True)
label(32,107,'900 new instances across 36 sizes   •   Four plans per decision   •   Positive values mean shorter completion time',16,dim)
label(32,150,'Comparison',15,dim,True)
label(268,150,'Mean reduction (%)',15,dim,True)
label(866,150,'Mean  [95% CI]',15,dim,True,'middle')
label(1032,150,'Test',15,dim,True,'middle')
for t in [-1,0,1,2,3,4,5,6,7]:
    color = rust if t==1 else dim if t==0 else '#d7e1eb'
    line(x(t),174,x(t),398,color,1.5 if t in [0,1] else 1,'5 4' if t==1 else 'none')
    label(x(t),421,str(t),14,rust if t==1 else dim,t==1,'middle')
for i,(a,title) in enumerate([('P','Private retries'),('M','One plan per rule'),('F','Fixed allocation'),
                                         ('S','Size only'),('B','Best historical rule')]):
    t = summary['tests'][a]
    y = 191+47*i
    mu = t['mean']
    lo,hi = t['ci95']
    color = teal if t['passed'] else rust if mu<0 else blue
    label(32,y+6,title,17,ink,True)
    line(x(lo),y,x(hi),y,color,3)
    for j in (lo,hi):
        line(x(j),y-7,x(j),y+7,color,2)
    svg.append(f'<circle cx="{x(mu)}" cy="{y}" r="5" fill="{color}"/>')
    label(866,y+6,f'{mu:+.2f}  [{lo:.2f}, {hi:.2f}]',16,color,True,'middle')
    label(1032,y+6,'Pass' if t['passed'] else 'Fail',15,teal if t['passed'] else dim,True,'middle')
label(32,455,'Dashed line = 1% margin. Five one-sided tests at 0.01 each. Two-sided 95% intervals are unadjusted.',15,dim)
svg.append('<rect x="25" y="479" width="1050" height="158" rx="10" fill="#e6eff6"/>')
label(47,511,'EXPLORATORY LIMITS   /   AGAINST THE BEST HISTORICAL RULE',14,blue,True)
for pos,value,title,note in [
    (48,caps['sharedMenu']['percent'],'Four-slot allocation','Best mean with one local slot'),
    (385,caps['allCandidates']['percent'],'All 16 plans','Best mean with full hindsight'),
    (713,cert['upperOnLowerEndpoint'],'Test cannot pass','Upper bound on the 99% lower limit')]:
    label(pos,556,f'{value:.3f}%',28,ink,True)
    label(pos,586,title,17,ink,True)
    label(pos,613,note,15,dim)
svg.append('</g></svg>')
(HERE.parents[2]/'assets/portfolio-98.svg').write_text('\n'.join(svg)+'\n',encoding='utf8',newline='\n')
