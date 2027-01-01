"""Separate fixed-count risk from absolute coverage and utility."""
from html import escape
import json
from pathlib import Path

here=Path(__file__).resolve().parent
raw=json.loads((here/'summary.json').read_bytes())
data=raw['balanced']['arms']
prior=raw['prior']['arms']['D']
navy='#152e44'
muted='#425e76'
teal='#00695d'
orange='#9a4922'
rule='#d0dce5'
svg=['<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="602" viewBox="0 0 1120 602">',
     '<title>固定交付数时跨模型误答较少，固定支持门槛时私人复核效用更高</title>',
     '<rect width="1120" height="602" rx="15" fill="#f7fafc"/>',
     '<g font-family="Segoe UI, Microsoft YaHei, Noto Sans CJK SC, sans-serif">']


def label(x,y,s,size=16,color=navy,bold=False,anchor='start'):
    svg.append(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{700 if bold else 400}" '
               f'fill="{color}" text-anchor="{anchor}">{escape(str(s))}</text>')


def line(x,y,u,v,c=rule,w=1):
    svg.append(f'<line x1="{x}" y1="{y}" x2="{u}" y2="{v}" stroke="{c}" stroke-width="{w}"/>')


label(34,45,'MATH    跨模型确认能降低补答风险吗？',27,navy,True)
label(34,80,'Llama 3 8B Instruct 与 Gemma 7B    /    128 道原题    /    160,000 次模拟缺答机会',17,muted)
line(34,103,1086,103)
label(34,142,'同样交付 11,715 份',21,navy,True)
label(34,175,'已交付答案中的错误比例，越低越好',16,muted)
label(605,142,'同样要求两边各有至少两票支持',21,navy,True)
label(605,175,'正确加 1，误答扣 2，未决计 0',16,muted)
line(563,124,563,444)
for j,(k,name) in enumerate([('D','跨模型确认'),('C','两侧票数相加'),('S','私人复核'),('B','仅看首轮票数'),('R','随机取用')]):
    y=211+47*j
    rate=data[k]['risk']*100
    c=teal if k=='D' else muted
    label(34,y+6,name,17,c,k=='D')
    line(183,y,447,y,'#e2eaf0',13)
    line(183,y,183+rate*11,y,c,13)
    label(530,y+6,'%.2f%%'%rate,17,c,True,'end')
for x,title in [(605,'复核来源'),(855,'交付比例'),(1082,'每千次净效用')]:
    label(x,223,title,16,muted,True,'start' if x==605 else 'end')
for j,(k,name) in enumerate([('D','另一模型'),('privateGate','同一模型')]):
    y=265+56*j
    line(605,y-25,1084,y-25)
    c=teal if k=='D' else orange
    label(605,y+6,name,18,c,True)
    label(855,y+6,'%.2f%%'%(100*data[k]['coverage']),19,c,True,'end')
    label(1082,y+6,'%.2f'%data[k]['utilityPer1000'],20,c,True,'end')
line(605,351,1084,351)
label(605,389,'跨模型确认减少了误答，也少交付了',17)
label(605,423,'11,264 份正确答案。',21,orange,True)
line(34,464,1086,464)
label(34,501,'相同交付数下，跨模型确认每千次净增 5.86，95% 区间为 [−1.05, 12.78]。',19,navy,True)
label(34,539,'第 88 轮原缺答组另行复算。1,830 次机会只交付 1 份，无法据此判断补答安全。',16,muted)
label(34,574,'AEN   /   89      公开回答离线重放，主检验未全部通过。',15,muted)
svg.append('</g></svg>')
(here.parents[2]/'assets/fallback-89.svg').write_text('\n'.join(svg)+'\n',encoding='utf8',newline='\n')
