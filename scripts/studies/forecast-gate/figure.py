"""Render only the preregistered, outcome-free opportunity counts."""
from pathlib import Path
import json

HERE = Path(__file__).resolve().parent
s = json.loads((HERE/'summary.json').read_bytes())
ink,navy,sub,teal,bg = '#153147','#1e4d78','#446279','#006e65','#f5f9fc'
parts = ['<svg xmlns="http://www.w3.org/2000/svg" width="1110" height="632" viewBox="0 0 1110 632" role="img" aria-labelledby="title desc">',
         '<title id="title">Which forecasts warrant checking peer evidence?</title>',
         '<desc id="desc">The same five point risk cap allows review for 95.7% of daily forecasts and 1.5% of hourly forecasts. This screen uses no test outcomes.</desc>',
         f'<rect width="1110" height="632" rx="14" fill="{bg}"/>',
         '<g font-family="DejaVu Sans, Arial, sans-serif">']


def label(x,y,txt,size=16,c=ink,b=False,align='start'):
    w = 700 if b else 400
    parts.append(f'<text x="{x}" y="{y}" fill="{c}" font-size="{size}" font-weight="{w}" text-anchor="{align}">{txt}</text>')


def rect(x,y,width,height,c,r=0):
    parts.append(f'<rect x="{x}" y="{y}" width="{width}" height="{height}" fill="{c}" rx="{r}"/>')


label(40,39,'AEN    /    STUDY 103      •      M4 FORECASTING',15,navy,True)
label(1070,39,'No test outcomes used',15,sub,True,'end')
label(40,83,'A single risk cap affects frequencies differently',32,ink,True)
label(40,116,'Review requires a worst-case change above 0.10 and at most 5.00 sMAPE points across five local forecasts.',16,sub)
for x,name,align in [(40,'FREQUENCY','start'),(206,'SHARE ELIGIBLE FOR REVIEW','start'),
                     (792,'SHARE','end'),(942,'ELIGIBLE','end'),(1068,'TOTAL','end')]:
    label(x,167,name,14,sub,True,align)
rect(40,181,1030,1,'#ccdae4')
for i,(name,item) in enumerate([*s['frequencies'].items(),('All series',s['all'])]):
    all_series=name=='All series'
    y=217+49*i+12*all_series
    if all_series:
        rect(40,y-35,1030,1,'#bdcfdd')
    ratio=item['review']/item['n']
    color=navy if all_series else teal
    label(40,y,name,18,ink,True)
    rect(206,y-15,474,15,'#dce8ef',4)
    rect(206,y-15,round(474*ratio,2),15,color,3)
    label(792,y,f'{ratio:.1%}',18,color,True,'end')
    label(942,y,format(item['review'],','),17,ink,all_series,'end')
    label(1068,y,format(item['n'],','),17,sub,all_series,'end')
rect(26,550,1058,64,'#e7eff5',10)
label(42,576,'Eligibility alone cannot authorize a peer read.',17,ink,True)
label(42,600,'8 series have too little room to improve. 8,659 exceed the cap. All other cases still require independent evidence.',15,sub)
parts.append('</g></svg>')
(HERE.parents[2]/'assets/forecast-gate-103.svg').write_text('\n'.join(parts)+'\n',encoding='utf8',newline='\n')
