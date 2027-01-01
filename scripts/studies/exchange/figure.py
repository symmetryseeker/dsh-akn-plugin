"""Historical exact match on paired questions. Never plot repeats as independent data."""
import json
from pathlib import Path
from html import escape

here=Path(__file__).resolve().parent
data=json.loads((here/'summary.json').read_bytes())
arms=data['arms']
dark='#172f45'
muted='#456078'
teal='#006957'
red='#ab4231'
svg=['<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="628" viewBox="0 0 1120 628">',
     '<title>双向交换与私人复核的比较，按接收模型和原题分开计分</title>',
     '<rect width="1120" height="628" rx="16" fill="#f7fafb"/>',
     '<g font-family="Segoe UI, Microsoft YaHei, Noto Sans CJK SC, sans-serif">']


def text(x,y,s,size=16,color=dark,weight=400,anchor='start'):
    svg.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{color}" font-weight="{weight}" '
               f'text-anchor="{anchor}">{escape(str(s))}</text>')


def line(x,y,u,v,c,w=1):
    svg.append(f'<line x1="{x}" x2="{u}" y1="{y}" y2="{v}" stroke="{c}" stroke-width="{w}"/>')


def dot(x,y,c,r=7,outline='none'):
    svg.append(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{c}" stroke="{outline}" stroke-width="2"/>')


text(36,46,'GSM8K   双向交换提高了平均准确率，收益集中在 8B',26,dark,700)
text(36,80,'Llama 3 Instruct     ·     125 道原题     ·     两端各读四票     ·     正确率按原题等权',17,muted)
text(36,126,'接收者',17,muted,600)
text(206,126,'私人复核',17,muted,600)
text(346,126,'双向交换',17,muted,600)
text(483,126,'差值（百分点）',17,muted,600)
for t in [-2,0,4,8,12]:
    x=700+29*t
    line(x,133,x,301,'#9aafbc' if t==0 else '#dbe4ea')
    text(x,122,str(t),15,muted,400,'middle')
for j,title in enumerate(['8B','70B','两端平均']):
    y=165+55*j
    def accuracy(a):
        r=arms[a]
        return 100*(r['accuracy'] if j==2 else r['correct'][j]/data['opportunities'])
    p,a=accuracy('P'),accuracy('A')
    c=teal if a>p else red
    text(36,y+7,title,20,dark,600)
    text(206,y+7,f'{p:.2f}%',20)
    text(346,y+7,f'{a:.2f}%',20)
    text(483,y+7,f'{a-p:+.2f}',21,c,700)
    x=700+29*(a-p)
    line(700,y,x,y,c,6)
    dot(x,y,c)
line(36,317,1084,317,'#ccd9e1')
text(36,353,'预登记主检验',20,dark,700)
text(217,353,'交换增益与 95% 区间（百分点）',16,muted)
line(664,346,703,346,teal,4)
dot(684,346,teal,6)
text(716,352,'题级配对均值与区间',15,muted)
line(915,336,915,356,red,3)
text(927,352,'最小有用增益',15,muted)
for j,(a,title) in enumerate([('P','相对私人复核'),('D','相对分歧触发')]):
    r=arms[a]['exchangeMinusThis']
    y=400+56*j
    low,high=[100*z for z in r['ci95']]
    text(36,y+6,title,18,dark,600)
    text(217,y+6,f"{100*r['delta']:+.2f}  [{low:.2f}, {high:.2f}]",18)
    text(458,y+6,f"门槛 +{100*r['margin']:.1f}",16,red)
    X=lambda v:600+67*v
    line(600,y,1069,y,'#cad9e0',2)
    line(X(low),y,X(high),y,teal,5)
    for v in [low,high]:
        line(X(v),y-7,X(v),y+7,teal,2)
    dot(X(100*r['delta']),y,teal)
    mark=X(100*r['margin'])
    line(mark,y-15,mark,y+15,red,2)
for t in range(8):
    text(600+67*t,498,t,15,muted,400,'middle')
line(36,518,1084,518,'#ccd9e1')
text(36,556,'两端直接复用 70B 四票结论的准确率为 %.2f%%，高于双向交换的 %.2f%%。' %
     (100*arms['H']['accuracy'],100*arms['A']['accuracy']),19,dark,600)
text(36,595,'AEN   /   87      Large Language Monkeys 公开输出重放。每题 2,500 次配对，统计单位仍是原题。',16,muted)
svg.append('</g></svg>')
(here.parents[2]/'assets/exchange-87.svg').write_text('\n'.join(svg)+'\n',encoding='utf8',newline='\n')
