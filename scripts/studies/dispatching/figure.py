"""Render the complete registered family, with no subgroup filtering."""
import json
from project import HERE

summary = json.loads((HERE/'summary.json').read_bytes())
controls = dict(P='Four private attempts',N='Reject new adjacencies',F='Fixed peer pair',M='One plan per rule',B='Best historical rule')
rows = [(v,summary['network']['pairs'][k]) for k,v in controls.items()]
rows.extend((name,summary['families'][family]['pairs']['P']) for family,name in [('ta','Taillard'),('dmu','Demirkol et al.')])
low, high = -1, 8
left, right = 280, 697
def x(v):
    return round(left+(v-low)/(high-low)*(right-left),2)


ink, dim, paper, accent = '#142b41', '#49627a', '#fbfcff', '#007366'
svg = ['<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="565" viewBox="0 0 1080 565" role="img" aria-labelledby="title desc">',
       '<title id="title">Forecast-based plan exchange in job shops</title>',
       '<desc id="desc">Four of seven comparisons pass. Relative to four private retries, completion time drops by 6.10 percent. Gains over fixed and diverse portfolios are below one percent.</desc>',
       f'<rect width="1080" height="565" rx="16" fill="{paper}"/>',
       '<g font-family="DejaVu Sans, Arial, sans-serif">']

def text(px,py,label,size=15,color=ink,bold=False,align='start'):
    svg.append(f'<text x="{px}" y="{py}" font-size="{size}" font-weight="{700 if bold else 400}" text-anchor="{align}" fill="{color}">{label}</text>')


def line(x1,y1,x2,y2,color,width=1,dash=''):
    attr = f' stroke-dasharray="{dash}"' if dash else ''
    svg.append(f'<path d="M{x1} {y1} L{x2} {y2}" stroke="{color}" stroke-width="{width}"{attr}/>')


text(27,32,'AEN    /    STUDY 97     •     JOB SHOPS    /    BUCKETED TIME ESTIMATES',14,accent,True)
text(27,69,'Which comparisons show shorter schedules?',27,ink,True)
text(27,99,'Mean makespan reduction (%)   •   160 held-out instances   •   Four rule-based dispatchers',16,dim)
text(730,133,'Reduction %   [95% CI]',14,dim,True)
text(1050,133,'Adj. p',14,dim,True,'end')
for v in range(low,high+1):
    line(x(v),145,x(v),457,'#d7e1e9')
    text(x(v),133,str(v),14,dim,False,'middle')
line(x(0),145,x(0),457,dim,1.5)
line(x(1),145,x(1),457,'#a04b14',2,'5 4')
text(27,163,'NETWORK VS. CONTROL',14,accent,True)
text(27,379,'VS. PRIVATE BY FAMILY',14,accent,True)
for i,(label,row) in enumerate(rows):
    y = 191 + 37*i + (33 if i>=5 else 0)
    test = row['test']
    d,ci,passed,p = row['reductionPct'],test['ci95'],test['passed'],test['adjustedP']
    assert low<ci[0]<=d<=ci[1]<high
    color = accent if passed else '#516497'
    text(37,y+5,label,16)
    line(x(ci[0]),y,x(ci[1]),y,color,3)
    fill = color if passed else paper
    svg.append(f'<circle cx="{x(d)}" cy="{y}" r="5.8" fill="{fill}" stroke="{color}" stroke-width="2.5"/>')
    text(730,y+5,f'{d:+.3f}   [{ci[0]:+.3f}, {ci[1]:+.3f}]',14,ink,passed)
    text(1050,y+5,'&lt;0.001' if p<.001 else f'{p:.3f}',15,color,passed,'end')
line(27,479,1053,479,'#d7e1e9')
text(27,508,'Filled marks pass the one-sided test above 1% (dashed line), Bonferroni corrected across seven tests.',15,ink)
text(27,537,'Intervals are unadjusted. Plans use rounded times and are evaluated with original durations after selection.',14,dim)
svg.append('</g></svg>')
(HERE.parents[2]/'assets'/'dispatching-97.svg').write_text('\n'.join(svg)+'\n',encoding='utf8',newline='\n')
