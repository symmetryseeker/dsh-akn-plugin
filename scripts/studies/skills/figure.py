"""All registered comparisons and the information available at each ceiling."""
from engine import HERE,read

summary = read(HERE/'summary.json')['overall']
pairs = summary['contrasts']
ink,dim,teal,rust,blue = '#142e43','#496078','#007264','#9f421c','#255780'
svg = ['<svg xmlns="http://www.w3.org/2000/svg" width="1110" height="686" viewBox="0 0 1110 686" role="img" aria-labelledby="title desc">',
       '<title id="title">Do peer-discovered rules improve job shops?</title>',
       '<desc id="desc">Two of five comparisons pass. Sharing improves over matched private rules by 0.145 percent on average. The mixed library cannot clear the one percent margin against those private rules.</desc>',
       '<rect width="1110" height="686" rx="16" fill="#f8fbfe"/>',
       '<g font-family="DejaVu Sans, Arial, sans-serif">']


def label(x,y,value,size=15,color=ink,bold=False,anchor='start'):
    weight = 700 if bold else 400
    svg.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{color}" font-weight="{weight}" text-anchor="{anchor}">{value}</text>')


def line(x,y,u,v,color,width=1,dash='none'):
    svg.append(f'<line x1="{x}" y1="{y}" x2="{u}" y2="{v}" stroke="{color}" stroke-width="{width}" stroke-dasharray="{dash}"/>')


def x(value):
    return round(294+100*value,2)


label(32,35,'AEN   /   STUDY 101      •      DEVELOPMENT REPLAY',14,teal,True)
label(32,78,'Peer rules give a small gain over matched private rules',28,ink,True)
label(32,110,'160 reused job shops   •   Four discovery nodes   •   Six rules per matched library   •   Positive = shorter time',16,dim)
for px,title in [(32,'Comparison'),(267,'Mean reduction (%)'),(742,'Mean  [95% CI]'),(1014,'Test')]:
    label(px,156,title,15,dim,True)
for t in range(5):
    color = rust if t==1 else dim if t==0 else '#d2dde8'
    line(x(t),173,x(t),392,color,1.5 if t in [0,1] else 1,'5 4' if t==1 else 'none')
    label(x(t),416,str(t),14,rust if t==1 else dim,t==1,'middle')
for j,(a,title) in enumerate([('P','Private rules'),('F','Fixed portfolio'),('H','Full pooled library'),('K','Four private attempts'),('R','One strong plan')]):
    rec = pairs[a]
    mu,passed = rec['mean'],rec['passed']
    lo,hi = rec['ci95']
    color = teal if passed else blue
    y = 192+46*j
    label(32,y+6,title,17,ink,True)
    line(x(lo),y,x(hi),y,color,3)
    for z in (lo,hi):
        line(x(z),y-6,x(z),y+6,color,2)
    svg.append(f'<circle cx="{x(mu)}" cy="{y}" r="5" fill="{color}"/>')
    label(742,y+6,f'{mu:+.3f}  [{lo:.3f}, {hi:.3f}]',16,color,True)
    label(1034,y+6,'Pass' if passed else 'Fail',15,teal if passed else dim,True,'middle')
label(32,450,'Dashed line = 1% margin. Five one-sided tests with Bonferroni correction. Two-sided intervals are unadjusted.',15,dim)
svg.append('<rect x="25" y="478" width="1060" height="183" rx="10" fill="#e6eff6"/>')
label(47,511,'BEST POSSIBLE GAIN OVER PRIVATE RULES   /   HINDSIGHT ONLY',14,blue,True)
for px,key,title,subtitle in [
    (47,'personal','Private library','Six rules from one node'),
    (395,'mixed','Mixed library','Three local and three peer rules'),
    (747,'pooled','Full pooled library','All thirteen distinct rules')]:
    label(px,558,f"{pairs['P']['ceiling'][key]:.3f}%",29,ink,True)
    label(px,589,title,17,ink,True)
    label(px,615,subtitle,15,dim)
label(47,642,'Each bound chooses the best legal triple after seeing outcomes. The final plan is still selected by forecast.',15,dim)
svg.append('</g></svg>')
(HERE.parents[2]/'assets/skills-101.svg').write_text('\n'.join(svg)+'\n',encoding='utf8',newline='\n')
