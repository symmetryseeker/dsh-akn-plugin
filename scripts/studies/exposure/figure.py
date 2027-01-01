"""Study 90. Plot paired differences by evidence condition and the registered mixture."""
from html import escape
import json
from pathlib import Path
from statistics import mean

here=Path(__file__).resolve().parent
models=json.loads((here/'summary.json').read_bytes())['models']
names={'Opus':'Claude Opus','Sonnet':'Claude Sonnet','Flash':'Gemini 1.5 Flash',
       'GPT-3.5':'GPT-3.5','GPT-4o':'GPT-4o','Llama':'Llama 3 8B'}
ink='#132d43'
muted='#475e73'
good='#007360'
bad='#a24417'
grid='#d1dfe8'
svg=['<svg xmlns="http://www.w3.org/2000/svg" width="1152" height="630" viewBox="0 0 1152 630">',
     '<title>读前复核相对直接使用材料的正确率变化，原文全部下降，改动材料全部上升</title>',
     '<rect width="1152" height="630" rx="16" fill="#f7fafc"/>',
     '<g font-family="Segoe UI, Microsoft YaHei, Noto Sans CJK SC, sans-serif">']


def label(x,y,s,size=16,color=ink,bold=False,anchor='start'):
    svg.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{color}" text-anchor="{anchor}" '
               f'font-weight="{700 if bold else 400}">{escape(str(s))}</text>')


def line(x,y,u,v,c=grid,w=1):
    svg.append(f'<line x1="{x}" y1="{y}" x2="{u}" y2="{v}" stroke="{c}" stroke-width="{w}"/>')


def delta(name,cut):
    scores=models[name]['accuracyAndRates'][cut]
    return scores['D']-scores['C']


def fmt(n):
    return f'{n:+.2f}'.replace('-','−')


label(34,46,'同伴复核能挡住错误材料，也会让模型放弃正确答案',27,ink,True)
label(34,81,'ClashEval    /    读前复核相对直接使用材料的正确率变化（百分点）    /    1,029 题，798 组原文',17,muted)
line(34,105,1117,105)
label(34,144,'接收模型',17,muted,True)
label(336,144,'使用原文',18,bad,True,'middle')
label(599,144,'使用改动材料',18,good,True,'middle')
label(917,144,'各占一半，含 95% 区间',18,ink,True,'middle')
line(461,162,461,474,muted,1.5)
line(781,121,781,485)
line(936,162,936,474,muted,1.5)
line(966,162,966,474,grid,1.5)
for j,(name,title) in enumerate(names.items()):
    y=190+j*52
    label(34,y+6,title,17,ink,True)
    for cut,c in [('original',bad),('altered',good)]:
        d=delta(name,cut)
        x=461+15*d
        line(461,y,round(x,2),y,c,15)
        label(round(x+(10 if d>0 else -10),2),y+6,fmt(d),16,c,True,'start' if d>0 else 'end')
    test=models[name]['tests']['C']
    x=round(936+30*test['delta'],2)
    lo,hi=[round(936+30*v,2) for v in test['ci95']]
    line(lo,y,hi,y,ink,2.5)
    for a in (lo,hi):
        line(a,y-6,a,y+6,ink,2)
    svg.append(f'<circle cx="{x}" cy="{y}" r="5.4" fill="{ink}"/>')
    label(1110,y+6,fmt(test['delta']),17,ink,True,'end')
label(461,496,'0',14,muted,False,'middle')
for tick in [-4,-2,0,1,3]:
    label(936+30*tick,496,str(tick).replace('-','−'),14,muted,False,'middle')
line(34,515,1117,515)
label(34,550,'六模型均值',18,ink,True)
for cut,x,c in [('original',336,bad),('altered',599,good),('all',917,ink)]:
    label(x,552,fmt(mean(delta(k,cut) for k in names)),23,c,True,'middle')
label(34,599,'六个模型均未通过相对直接使用材料的 +1 个百分点检验。区间为未校正的双侧区间，左、右图刻度不同。',16,muted)
svg+=['</g>','</svg>']
(here.parents[2]/'assets/exposure-90.svg').write_text('\n'.join(svg)+'\n',encoding='utf8',newline='\n')
