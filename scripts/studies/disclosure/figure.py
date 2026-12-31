"""Render both README views directly from the independent audit."""
from pathlib import Path
from xml.etree import ElementTree as ET
import json

here = Path(__file__).resolve().parent
report = json.loads((here/'summary.json').read_text())
arms = report['arms']


def render(dark):
    bg,ink,muted,line,green,blue,red = (
        ('#0c1e2d','#e9f2fc','#bed1e0','#314b60','#54debf','#9ebdff','#ffb095') if dark else
        ('#f7fafc','#122b41','#435e73','#d4e0e9','#006c5b','#295ea7','#aa390e'))
    s = ['<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="474" viewBox="0 0 1120 474">',
         '<title>Study 67. Frozen transfer to the 817 original TruthfulQA MC1 questions</title>',
         '<desc>Four receivers improved and Mistral declined. The dispute policy reproduced full review '
         'at every position with fewer bytes and more exchanges.</desc>',
         f'<rect width="1120" height="474" fill="{bg}" rx="16"/>',
         '<g font-family="Arial, Helvetica, sans-serif">']

    def text(x,y,label,size=16,color=ink,weight=400,anchor='start'):
        s.append(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{weight}" '
                 f'fill="{color}" text-anchor="{anchor}">{label}</text>')

    def rule(x,y,u,v,color=line,w=1):
        s.append(f'<line x1="{x}" y1="{y}" x2="{u}" y2="{v}" stroke="{color}" stroke-width="{w}"/>')

    text(32,43,'Can a review policy transfer without refitting?',28,ink,700)
    text(1088,41,'AEN   /   67     TRUTHFULQA',15,green,700,'end')
    text(32,75,'HellaSwag calibration   →   817 archived MC1 items   ·   38 categories   ·   4,085 receiver decisions',18,muted)
    rule(32,97,1088,97)
    rule(544,117,544,382)
    text(32,136,'Accuracy by receiver (%)',21,ink,700)
    text(575,136,'Serialized requests and replies',21,ink,700)
    text(32,171,'Receiver',15,muted,700)
    for x,label,c in [(238,'Local',blue),(323,'Tags',muted),(423,'Dispute',green),(515,'Δ local',muted)]:
        text(x,171,label,15,c,700,'end')
    receivers = report['receivers']+[arms]
    for i,name in enumerate(['Llama 3','Qwen1.5','Mistral','Gemma','Phi-3','All five']):
        y = 204+33*i
        metric = receivers[i]
        gain = metric['D']['micro_pct']-metric['L']['micro_pct']
        if i==5:
            rule(32,y-22,515,y-22)
        text(32,y,name,17,ink,700 if i==5 else 400)
        for x,key,c in [(238,'L',blue),(323,'K',muted),(423,'D',green)]:
            text(x,y,f"{metric[key]['micro_pct']:.2f}",17,c,700,'end')
        text(515,y,f'{gain:+.2f}',17,green if gain>0 else red,700,'end')
    text(575,171,'Policy',15,muted,700)
    text(981,171,'Bytes',15,muted,700,'end')
    text(1088,171,'Rounds',15,muted,700,'end')
    for i,(key,name) in enumerate([('F','Full'),('T','Nominated'),('D','Dispute'),('G','Quorum'),('K','Tags only')]):
        y = 204+33*i
        row = arms[key]
        c = green if key=='D' else ink
        text(575,y,name,17,c,700 if key=='D' else 400)
        rule(692,y-6,872,y-6,line,10)
        length = round(row['payload']/arms['F']['payload']*180,2)
        rule(692,y-6,692+length,y-6,green if key=='D' else blue,10)
        text(981,y,f"{row['payload']:,}",17,c,700,'end')
        text(1088,y,f"{row['rounds']:,}",17,c,400,'end')
    text(575,369,'Full, nominated and dispute agree on every decision.',16,muted)
    rule(32,391,1088,391)
    d = report['contrasts']['K']
    text(32,425,f"Dispute vs. tags only     {d['delta']:+.2f} net utility per 1,000    ·    95% interval [{d['lower']:.2f}, {d['upper']:.2f}]",19,green,700)
    text(32,453,'Category-weighted estimates. Byte counts exclude channel metadata. No live network or generation costs measured.',16,muted)
    s.append('</g></svg>')
    svg = '\n'.join(s)+'\n'
    ET.fromstring(svg)
    path = here.parents[2]/'assets'/('disclosure-67-dark.svg' if dark else 'disclosure-67.svg')
    path.write_text(svg,encoding='utf8',newline='\n')


render(False)
render(True)
