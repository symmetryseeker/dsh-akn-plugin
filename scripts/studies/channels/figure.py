"""Plot the two registered endpoints and mechanistic diagnostics."""
from pathlib import Path
from html import escape
import json

here=Path(__file__).resolve().parent
data=json.loads((here/'summary.json').read_bytes())
diag=json.loads((here/'diagnostics.json').read_bytes())
ink,muted,teal,orange,border='#163149','#486174','#006e64','#b34025','#cedde4'
svg=['<svg xmlns="http://www.w3.org/2000/svg" width="1220" height="758" viewBox="0 0 1220 758" role="img" aria-labelledby="t d">',
     '<title id="t">UEA channel study. Information gain and peer selection</title>',
     '<desc id="d">Ten families cleared the private review margin. Only seven cleared the random peer margin. The joint criterion failed.</desc>',
     '<rect width="1220" height="758" rx="18" fill="#f5f9fb"/>',
     '<g font-family="DejaVu Sans, Arial, sans-serif">']


def text(x,y,t,size=17,color=ink,weight=400,anchor='start'):
    svg.append(f'<text x="{x}" y="{y}" fill="{color}" font-size="{size}" font-weight="{weight}" text-anchor="{anchor}">{escape(t)}</text>')


def line(x,y,u,v,color=border,width=1,extra=''):
    svg.append(f'<line x1="{x}" y1="{y}" x2="{u}" y2="{v}" stroke="{color}" stroke-width="{width}" {extra}/>')


text(32,35,'AEN    /    STUDY 82      •      UEA MULTIVARIATE TIME SERIES',15,teal,700)
text(32,76,'Shared signals helped more than peer selection',31,ink,700)
text(32,109,'Both comparisons needed 10 of 12 families above +10 net utility. The joint criterion failed.',19,muted)
text(32,163,'Task family',19,ink,700)
text(32,192,'6,804 test sequences',16,muted)
rows=sorted(data['families'].items(),key=lambda p:p[1]['F']-p[1]['P'],reverse=True)
for i,(name,v) in enumerate(rows):
    y=247+31*i
    if i%2==0:
        svg.append(f'<rect x="19" y="{y-20}" width="1182" height="31" rx="4" fill="#e9f0f4"/>')
    label={'ArticularyWordRecognition':'Articulary Word Recognition','HandMovementDirection':'Hand Movement Direction',
           'SCP':'Self Regulation (2 sets)','SpokenArabicDigits':'Spoken Arabic Digits'}.get(name,name)
    text(32,y+2,label,16)
for arm,x,title,lo,hi,ticks in [('P',306,'Against private review',-80,305,[-75,0,100,200,300]),
                                ('R',770,'Against random peers',-50,95,[-50,0,50,90])]:
    def at(v):
        return round(x+332*(v-lo)/(hi-lo),2)
    e=data['effects']['F'+arm]
    text(x,163,title,21,ink,700)
    stat=f"{e['over']}/12 above +10    |    mean {e['mean']:+.2f}    |    p = {e['p']:.4f}"
    text(x,191,stat,16,teal if e['over']>=10 else orange,700)
    for tick in ticks:
        u=at(tick)
        text(u,216,str(tick),14,muted,400,'middle')
        line(u,224,u,606,muted if tick==0 else border)
    line(at(10),224,at(10),606,teal,1.6,'stroke-dasharray="4,4"')
    for i,(_,v) in enumerate(rows):
        y=244+31*i
        delta=v['F']-v[arm]
        c=teal if delta>10 else orange if delta<0 else muted
        line(at(0),y,at(delta),y,c,3)
        svg.append(f'<circle cx="{at(delta)}" cy="{y}" r="5" fill="{c}"/>')
        text(x+413,y+6,f'{delta:+.1f}',16,c,700,'end')
line(32,621,1188,621)
line(32,645,68,645,teal,2,'stroke-dasharray="4,4"')
text(81,651,'+10 margin       Panels use different scales. Each family counts once. Higher is better.',17,muted)
d=diag['totals']
text(32,691,f"Selecting pairs vs. picking the top two changed only {d['different_answers']} of {d['decisions']:,} answers.",20,ink,700)
text(32,725,'Local classifiers exchanged two probability reports. The study does not establish gains for online agents.',17,muted)
svg.append('</g></svg>')
(here.parents[2]/'assets'/'channels-82.svg').write_text('\n'.join(svg)+'\n',encoding='utf8',newline='\n')
