"""Show both the shared-versus-private comparison and the path ceiling."""
import json
from dataset import HERE

summary = json.loads((HERE/'summary.json').read_bytes())
overall = summary['overall']
pairs = overall['contrasts']
ink,dim,teal,rust,blue = '#142e40','#476278','#007266','#a74219','#255a89'
svg = ['<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="665" viewBox="0 0 1100 665" role="img" aria-labelledby="title desc">',
       '<title id="title">Can shared evidence improve local repairs?</title>',
       '<desc id="desc">Across 160 reused development tasks, repair improves on the draft. Matched shared evidence trails private evidence. None of the five comparisons pass.</desc>',
       '<rect width="1100" height="665" rx="16" fill="#f8fbfe"/>',
       '<g font-family="DejaVu Sans, Arial, sans-serif">']


def label(x,y,value,size=15,color=ink,bold=False,anchor='start'):
    weight = 700 if bold else 400
    svg.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{color}" font-weight="{weight}" text-anchor="{anchor}">{value}</text>')


def line(x,y,u,v,color,width=1,dash='none'):
    svg.append(f'<line x1="{x}" y1="{y}" x2="{u}" y2="{v}" stroke="{color}" stroke-width="{width}" stroke-dasharray="{dash}"/>')


label(32,37,'AEN   /   STUDY 99      •      DEVELOPMENT REPLAY',14,teal,True)
label(32,79,'Shared repair advice did not beat private experience',29,ink,True)
label(32,110,'160 reused job shops   •   Four receivers   •   Six checked edits   •   Positive values mean shorter completion time',16,dim)
svg.append('<rect x="28" y="134" width="1044" height="132" rx="10" fill="#e6eff6"/>')
for x,title,value,note in [
    (49,'From initial draft',pairs['I']['mean'],'Descriptive gain after editing'),
    (385,'Over private evidence',pairs['P']['mean'],'Same number of cards and edits'),
    (730,'Best possible over private',pairs['P']['ceiling'],'Full hindsight over allowed paths')]:
    label(x,164,title,17,ink,True)
    label(x,208,f'{value:+.3f}%',30,rust if value<0 else blue,True)
    label(x,242,note,15,dim)
for x,title in [(40,'Comparison'),(407,'Mean (%)'),(633,'95% interval'),(850,'Ceiling (%)'),(1007,'Test')]:
    label(x,311,title,16,dim,True,'start' if x==40 else 'middle')
for j,(a,title) in enumerate([('P','Private experience'),('F','Fixed peer advice'),('A','Local estimate'),('G','Two edits per step'),('B','Best rule + local search')]):
    d = pairs[a]
    line(34,325+47*j,1065,325+47*j,'#d7e1eb')
    y = 356+47*j
    label(40,y,title,17,ink,True)
    lo,hi = d['ci95']
    for x,s,c in [(407,f"{d['mean']:+.3f}",rust if d['mean']<0 else blue),
                  (633,f'[{lo:.3f}, {hi:.3f}]',dim),(850,f"{d['ceiling']:+.3f}",ink),
                  (1007,'Pass' if d['passed'] else 'Fail',teal if d['passed'] else dim)]:
        label(x,y,s,17,c,True if x in [407,850] else False,'middle')
line(34,559,1065,559,'#d7e1eb')
label(36,594,'The ceiling grants a perfect choice of path, but each path still returns its best forecast. Only G allows testing two',15,dim)
label(36,617,'edits from the current draft for each receiver. B delegates that search to the historically strongest rule.',15,dim)
label(36,646,'Required mean gain above 1%   •   Five one-sided tests at 0.01 each   •   Unadjusted two-sided 95% intervals',15,dim)
svg.append('</g></svg>')
(HERE.parents[2]/'assets/repair-99.svg').write_text('\n'.join(svg)+'\n',encoding='utf8',newline='\n')
