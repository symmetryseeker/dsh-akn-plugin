"""Regenerate the study 88 summary without third-party plotting dependencies."""
from html import escape
import json
from pathlib import Path

here=Path(__file__).resolve().parent
data=json.loads((here/'summary.json').read_bytes())
arms=data['arms']
navy='#152e44'
muted='#455f77'
teal='#006c5f'
amber='#964a21'
rule='#d1dce6'
svg=['<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="630" viewBox="0 0 1120 630">',
     '<title>按需复核提高 MATH 正确率，双倍改错代价下的收益主要来自补答</title>',
     '<rect width="1120" height="630" rx="16" fill="#f7fafc"/>',
     '<g font-family="Segoe UI, Microsoft YaHei, Noto Sans CJK SC, sans-serif">']


def label(x,y,s,size=16,color=navy,bold=False,anchor='start'):
    svg.append(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{700 if bold else 400}" '
               f'fill="{color}" text-anchor="{anchor}">{escape(str(s))}</text>')


def line(x,y,x2,y2,c=rule,w=1):
    svg.append(f'<line x1="{x}" y1="{y}" x2="{x2}" y2="{y2}" stroke="{c}" stroke-width="{w}"/>')


label(36,48,'MATH   小模型何时能帮大模型多答对？',28,navy,True)
label(36,82,'Llama 3 Instruct    /    128 道原题    /    160,000 组历史回答    /    按原题等权',17,muted)
line(36,106,1084,106)
line(558,132,558,501)
label(36,145,'两端平均正确率',20,navy,True)
label(591,145,'相对直接委托，收益来自哪里？',20,navy,True)
for tick in range(40,57,4):
    x=203+(tick-40)*14.5
    line(x,177,x,460)
    label(x,484,str(tick)+'%',14,muted,False,'middle')
methods=[('P','各自四票'),('A','双向交换'),('H','70B 四票委托'),('T','只取 8B 众数'),
         ('U','八票等权合并'),('Q','按需复核'),('G','70B 自答八次')]
for j,(a,title) in enumerate(methods):
    y=190+43*j
    rate=100*arms[a]['accuracy']
    color=teal if a=='Q' else amber if a=='G' else muted
    x=203+14.5*(rate-40)
    label(36,y+6,title,17,color,a in 'QG')
    svg.append(f'<circle cx="{x:.3f}" cy="{y}" r="{8 if a in "QG" else 6}" fill="{color}"/>')
    label(530,y+6,f'{rate:.2f}%',18,color,a in 'QG','end')
label(591,184,'每组只计一次，净值 = 纠正数 − 2 × 改错数',16,muted)
for x,h in [(593,'70B 状态'),(805,'组数'),(900,'纠正'),(993,'改错'),(1081,'净值')]:
    label(x,232,h,16,muted,True,'start' if x==593 else 'end')
flows=data['vsDelegation']
for j,(key,name) in enumerate([('unique','唯一领先'),('tie','平票'),('missing','全部缺答'),('total','合计')]):
    y=269+j*49
    row=flows[key] if key!='total' else {k:sum(r[k] for r in flows.values()) for k in flows['unique']}
    line(591,y-24,1084,y-24)
    label(593,y+6,name,17,navy,key=='total')
    gain,loss=row['Gain'],row['Loss']
    for x,v in [(805,row['blocks']),(900,gain),(993,loss),(1081,gain-2*loss)]:
        label(x,y+6,f'{v:,}',17,teal if x==1081 else navy,key=='total' or x==1081,'end')
label(591,481,'有唯一领先答案时，89,271 组均保留原判。',16,muted)
line(36,517,1084,517)
label(36,555,'按需复核比直接委托高 1.11 个百分点，但比 70B 自答八次低 2.28 个百分点。',20,navy,True)
label(36,596,'AEN   /   88      与完整读取后按 5 比 1 加权的答案完全一致，少读取 55.79% 的 8B 票位。未计真实费用。',16,muted)
svg.append('</g></svg>')
(here.parents[2]/'assets/adjudication-88.svg').write_text('\n'.join(svg)+'\n',encoding='utf8',newline='\n')
