"""Study 92 primary effect sizes and intervals. Arithmetic only."""
from pathlib import Path
from html import escape
import json

root=Path(__file__).resolve().parent
s=json.loads((root/'summary.json').read_bytes())
ink='#142d43'
green='#036554'
rust='#9e3f1d'
muted='#455f76'
svg=['<svg width="1180" height="666" viewBox="0 0 1180 666" xmlns="http://www.w3.org/2000/svg">',
     '<title>异议后核验相对四组对照的正确率差，16 项主检验通过 9 项</title>',
     '<rect width="1180" height="666" rx="14" fill="#f6fafc"/>',
     '<g font-family="Segoe UI, Microsoft YaHei, Noto Sans CJK SC, sans-serif">']


def label(x,y,text,size=16,color=ink,weight=400,anchor='start'):
    svg.append(f'<text x="{x}" y="{y}" fill="{color}" text-anchor="{anchor}" font-size="{size}" '
               f'font-weight="{weight}">{escape(str(text))}</text>')


def num(x,sign=False):
    if not sign and 0 < abs(x) < .005:
        return f'{x:.3f}'.replace('-','−')
    return (f'{x:+.2f}' if sign else f'{x:.2f}').replace('-','−')


label(34,46,'有限核验预算下，哪些收益通过了检验？',28,ink,700)
label(34,82,'CIFAR-10H    /    10,000 张图像    /    每批 100 张，最多核验 5 张    /    表内为正确率差（百分点）',17,muted)
svg.append('<path d="M34 108 H1146" stroke="#c9dae4"/>')
label(34,148,'接收模型',19,ink,700)
label(34,176,'异议后核验正确率',15,muted)
for i,(a,title) in enumerate([('C','相对单独作答'),('G','相对直接采纳'),('L','相对私人求助'),('Q','相对同信息排序')]):
    center=326+232*i
    label(center,148,title,19,ink,700,'middle')
    label(center,175,str(s['passed'][a])+' / 4 通过',17,green if s['passed'][a] else muted,700,'middle')
    for j,m in enumerate(['DenseNet','r_low_acc','PreResNet','ResNet']):
        row=s['receivers'][m]
        t=row['tests'][a]
        y=196+91*j
        if not i:
            label(34,y+34,m,19,ink,700)
            label(34,y+63,num(row['arms']['D']['accuracyPct'])+'%',18,muted)
        bg='#d5f0e8' if t['passed'] else '#e9eff4'
        fg=green if t['passed'] else (rust if t['delta']<0 else muted)
        svg.append(f'<rect x="{center-110}" y="{y}" width="220" height="81" rx="8" fill="{bg}"/>')
        label(center,y+35,num(t['delta'],True),24,fg,700,'middle')
        lo,hi=t['ci95']
        label(center,y+63,'['+num(lo)+', '+num(hi)+']',16,ink,400,'middle')
svg.append('<rect x="34" y="577" width="17" height="17" rx="3" fill="#d5f0e8" stroke="#036554"/>')
label(62,592,'绿色表示经 16 项校正后，提升超过预登记的 0.20 个百分点。括号内为各自未校正的双侧 95% 区间。',16,ink)
label(34,630,'同信息排序与异议后核验获得完全相同的候选、名额和判据，排序时只看接收者自身的不确定性。',16,muted)
svg+=['</g>','</svg>']
(root.parents[2]/'assets/challenge-92.svg').write_text('\n'.join(svg)+'\n',encoding='utf8',newline='\n')
