"""Registered development endpoint and two trade-offs. Standard library only."""
from html import escape
import json
from pathlib import Path

base=Path(__file__).resolve().parent
s=json.loads((base/'summary.json').read_bytes())
a=json.loads((base/'accounting.json').read_bytes())
ink='#153349'
muted='#465f72'
teal='#007265'
rust='#ae4024'
rule='#ccdce4'
svg=['<svg xmlns="http://www.w3.org/2000/svg" width="1240" height="758" viewBox="0 0 1240 758" role="img" aria-labelledby="title desc">',
     '<title id="title">Progressive reading preserved every decision in the development replay.</title>',
     '<desc id="desc">All twelve families saved over ten percent of bytes versus exact serial stopping. Extra requests could erase the savings. Routing gains were small.</desc>',
     '<rect width="1240" height="758" rx="18" fill="#f5f9fb"/>',
     '<g font-family="DejaVu Sans, Arial, sans-serif">']


def text(x,y,t,sz=17,color=ink,weight=400,anchor='start'):
    svg.append(f'<text x="{x}" y="{y}" fill="{color}" font-size="{sz}" font-weight="{weight}" text-anchor="{anchor}">{escape(t)}</text>')


def line(x,y,u,v,color=rule,w=1,extra=''):
    svg.append(f'<line x1="{x}" y1="{y}" x2="{u}" y2="{v}" stroke="{color}" stroke-width="{w}" {extra}/>')


text(32,36,'AEN    /    STUDY 83     •     UEA DEVELOPMENT REPLAY',15,teal,700)
text(32,80,'Same decisions, fewer bytes, more requests',34,ink,700)
text(32,118,f"{a['totals']['n']:,} decisions matched full review. Each family cleared the 10% savings target against serial early stopping.",18,muted)
line(32,142,1205,142)
text(32,182,'Task family',18,ink,700)
text(299,182,'Payload saved',18,ink,700)
text(741,182,'Extra requests',17,ink,700,'middle')
text(934,182,'Break-even',17,ink,700,'middle')
text(1135,182,'Routing gain',17,ink,700,'middle')
text(741,207,'per decision',15,muted,400,'middle')
text(934,207,'bytes / request',15,muted,400,'middle')
text(1135,207,'D vs. T utility',15,muted,400,'middle')
x0=301
for tick in (0,10,30,50,70):
    x=x0+tick*3.9
    text(x,212,f'{tick}%',13,teal if tick==10 else muted,400,'middle')
    line(x,221,x,611,teal if tick==10 else rule,1.4 if tick==10 else 1,'stroke-dasharray="3 3"')
for j,(key,value) in enumerate(sorted(s['wire']['serial'].items(),key=lambda p:-p[1])):
    y=242+j*32
    name={'ArticularyWordRecognition':'Articulary Word Recognition','HandMovementDirection':'Hand Movement Direction','SCP':'Self Regulation (2 sets)','SpokenArabicDigits':'Spoken Arabic Digits'}.get(key,key)
    text(32,y+5,name,16)
    line(x0,y,round(x0+390*value,3),y,teal,10)
    text(646,y+6,f'{value:.1%}',17,teal,700,'end')
    text(741,y+6,f"{s['wire']['extra_requests'][key]:+.2f}",17,muted,400,'middle')
    b=a['break_even'][key]
    text(934,y+6,'No extra calls' if b is None else f'{b:.1f}',16,muted,400,'middle')
    g=s['utility']['DT'][key]
    text(1135,y+6,f'{g:+.2f}',17,rust if g<0 else ink,700,'middle')
line(32,616,1205,616)
text(32,650,'Family mean',18,ink,700)
text(646,650,f"{s['primary']['mean']:.2%}",19,teal,700,'end')
text(741,650,f"{s['paths']['progressive']['requests']-s['paths']['serial']['requests']:+.2f}",18,ink,700,'middle')
text(934,650,f"{a['average_break_even']:.1f} *",18,ink,700,'middle')
text(1135,650,f"{s['differences']['DT']['mean']:+.2f}",18,ink,700,'middle')
text(32,695,'* Ratio of mean bytes saved to mean extra requests. Headers and latency are excluded from payload savings.',16,muted)
text(32,727,'Routing compares per-item selection with two fixed strong peers. It changes the sources. Compression alone preserves answers.',16,muted)
svg.append('</g></svg>')
(base.parents[2]/'assets'/'progressive-83.svg').write_text('\n'.join(svg)+'\n',encoding='utf8',newline='\n')
