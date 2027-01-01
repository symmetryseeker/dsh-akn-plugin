"""Rebuild the primary contrast and the payload-only diagnostic."""
from html import escape
from pathlib import Path
import json
HERE=Path(__file__).resolve().parent
s=json.loads((HERE/'summary.json').read_bytes())
ink,muted,teal,rust,slate,rule='#162f44','#486073','#006b66','#b54325','#8296a9','#d0dfe7'
svg=['<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="874" viewBox="0 0 1280 874" role="img" aria-labelledby="t d">',
     '<title id="t">Study 84. Batched review on Multiverse</title>',
     '<desc id="d">Payload savings exceeded 10 percent for 16 families. After counting envelopes and masks, 10 passed and two used more bytes. All decisions matched.</desc>',
     '<rect width="1280" height="874" rx="16" fill="#f6fafb"/>','<g font-family="DejaVu Sans, Arial, sans-serif">']


def text(x,y,t,size=17,color=ink,bold=400,anchor='start'):
    svg.append(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{bold}" fill="{color}" text-anchor="{anchor}">{escape(t)}</text>')


def line(x,y,u,v,col=rule,width=1,attr=''):
    svg.append(f'<line x1="{x}" y1="{y}" x2="{u}" y2="{v}" stroke="{col}" stroke-width="{width}" {attr}/>')


def dot(x,y,r,c):
    svg.append(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{c}"/>')


def pos(value):
    return round(405+value*501,3)


text(31,37,'AEN    /    STUDY 84       MULTIVERSE     •     16 TASK FAMILIES',15,teal,700)
text(31,81,'How much survives the cost of each exchange?',34,ink,700)
text(31,118,'All 12,951 decisions matched. With envelopes, 10 of 16 families saved over 10% against serial early stopping. Required 13.',18,muted)
line(31,144,1249,144)
text(31,186,'Task family',18,ink,700)
dot(348,168,6,teal)
text(361,174,'Including envelopes',16,ink,700)
dot(588,168,5,slate)
text(602,174,'Report payload only',16,muted)
text(923,183,'Payload',17,muted,700,'middle')
text(1052,183,'With envelope',17,ink,700,'middle')
text(1195,183,'Extra calls',17,ink,700,'middle')
for i in (-10,0,10,30,50,70):
    x=pos(i/100)
    text(x,208,f'{i}%',14,teal if i==10 else muted,400,'middle')
    line(x,219,x,722,teal if i==10 else muted if i==0 else rule,1,'stroke-dasharray="4 4"' if i==10 else '')
rename={'AsphaltObstaclesCoordinates':'Asphalt Obstacles','HouseholdPowerConsumption1_disc':'Household Power 1',
        'BoneIntensitiesAgeGroup':'Bone Intensities Age Group','AustraliaRainfall_disc':'Australia Rainfall',
        'BeijingPM10Quality_disc':'Beijing PM10 Quality','AppliancesEnergy_disc':'Appliances Energy',
        'CharacterTrajectories':'Character Trajectories','AutomotiveRoadTrials':'Automotive Road Trials'}
for j,(name,d) in enumerate(sorted(s['families'].items(),key=lambda q:-q[1]['primary'])):
    y=237+j*31
    c=teal if d['primary']>.1 else rust if d['primary']<0 else muted
    text(31,y+6,rename.get(name,name),16)
    u,v=pos(d['primary']),pos(d['payload'])
    line(u,y,v,y,'#adc3cf',3)
    dot(v,y,5,slate)
    dot(u,y,6,c)
    text(923,y+6,f"{d['payload']:.1%}",17,muted,400,'middle')
    text(1052,y+6,f"{d['primary']:+.2%}",17,c,700,'middle')
    a=s['data'][name]['cost']
    text(1195,y+6,f"{a['pipeline']['requests']-a['serial']['requests']:+d}",17,muted,400,'middle')
line(31,726,1249,726)
text(31,763,'Mean saving by family',19,ink,700)
text(923,763,f"{s['effects']['payload']['mean']:.2%}",19,muted,700,'middle')
text(1052,763,f"{s['effects']['primary']['mean']:.2%}",19,teal,700,'middle')
text(31,809,'Both protocols batch 64 items and stop when an answer is certain. Dots show savings relative to each matching cost basis.',16,muted)
text(31,839,'Extra calls count request and reply pairs. Measured bytes include session references and masks. Network latency was not measured.',16,muted)
svg.append('</g></svg>')
(HERE.parents[2]/'assets'/'batched-84.svg').write_text('\n'.join(svg)+'\n',encoding='utf8',newline='\n')
