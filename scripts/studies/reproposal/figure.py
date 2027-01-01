"""Generate the confidence-interval chart from the verified batch summary."""
import json
from math import ceil, floor
from archive import HERE

states = json.loads((HERE/'summary.json').read_bytes())['states']
labels = dict(R='Top two only', U='Strict majority', F='Fixed fusion', K='Pooled calibration')
rows = [(s,a,x) for s,r in states.items() for a,x in r['contrasts'].items()]
bounds = [v for _,_,x in rows for v in x['test']['ci95'] or [x['deltaPP']]]
low = min(-1,floor(min(bounds)-.1))
high = max(1,ceil(max(bounds)+.1))
left, right = 270, 707
def x(v):
    return round(left+(v-low)/(high-low)*(right-left),2)


ink, dim, paper, accent = '#142b41', '#49627a', '#fbfcff', '#007366'
svg = ['<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="575" viewBox="0 0 1080 575" role="img" aria-labelledby="title desc">',
       '<title id="title">Reopening the candidate set on ImageNet-16H</title>',
       '<desc id="desc">Eight paired comparisons against four controls on the same requests. Whiskers are unadjusted 95 percent intervals. Filled marks meet the adjusted test above 0.25 points.</desc>',
       f'<rect width="1080" height="575" rx="16" fill="{paper}"/>',
       '<g font-family="DejaVu Sans, Arial, sans-serif">']

def text(px,py,label,size=15,color=ink,bold=False,align='start'):
    svg.append(f'<text x="{px}" y="{py}" font-size="{size}" font-weight="{700 if bold else 400}" text-anchor="{align}" fill="{color}">{label}</text>')


def line(x1,y1,x2,y2,color,width=1,dash=''):
    attr = f' stroke-dasharray="{dash}"' if dash else ''
    svg.append(f'<path d="M{x1} {y1} L{x2} {y2}" stroke="{color}" stroke-width="{width}"{attr}/>')


text(27,32,'AEN    /    STUDY 94     •     IMAGENET-16H',14,accent,True)
text(27,69,'When does reopening the candidate set help?',27,ink,True)
text(27,98,'Accuracy change vs. each control (percentage points)   •   100 paired batches per condition',16,dim)
text(730,132,'Change   [95% CI]',14,dim,True)
text(1050,132,'Adj. p',14,dim,True,'end')
for v in range(0,high+1,max(1,ceil((high-low)/9))):
    line(x(v),144,x(v),470,'#d7e1e9')
    text(x(v),132,str(v),14,dim,False,'middle')
line(x(0),144,x(0),470,dim,1.5)
line(x(.25),144,x(.25),470,'#a04b14',2,'5 4')
for i,(s,a,pair) in enumerate(rows):
    y = 190 + 35*i + (31 if i>=4 else 0)
    if i%4==0:
        text(27,y-27,s.upper(),14,accent,True)
    test = pair['test']
    d,ci,passed,p = pair['deltaPP'],test['ci95'],test['passed'],test['adjustedP']
    color = accent if passed else '#516497'
    text(38,y+5,labels[a],16)
    if ci:
        line(x(ci[0]),y,x(ci[1]),y,color,3)
    fill = color if passed else paper
    svg.append(f'<circle cx="{x(d)}" cy="{y}" r="5.8" fill="{fill}" stroke="{color}" stroke-width="2.5"/>')
    interval = f'[{ci[0]:+.2f}, {ci[1]:+.2f}]' if ci else 'unavailable'
    text(730,y+5,f'{d:+.3f}   {interval}',15,ink,passed)
    text(1050,y+5,'n/a' if p is None else ('&lt;0.001' if p<.001 else f'{p:.3f}'),15,color,passed,'end')
line(27,489,1053,489,'#d7e1e9')
text(27,518,'Filled marks pass the one-sided test above +0.25 pp (dashed line), Bonferroni corrected across eight tests.',15,ink)
text(27,548,'Intervals are unadjusted. The same 1,000 images underlie both conditions and all four perturbation levels.',14,dim)
svg.append('</g></svg>')
(HERE.parents[2]/'assets'/'reproposal-94.svg').write_text('\n'.join(svg)+'\n',encoding='utf8',newline='\n')
