"""Exact sensitivity of the mean contrast to persistence, without changing the test."""
import json
from fractions import Fraction
from pathlib import Path

HERE = Path(__file__).resolve().parent
r = json.loads((HERE/'results.json').read_bytes())
unit = 4*30*r['common']
def gap(section,mult):
    v = r[section]
    return Fraction(v['G']-v['K'],mult*unit)


stay,turn = gap('stay',54),gap('switch',18)
def effect(p):
    return turn+(stay-turn)*p


cross = -turn/(stay-turn)
assert turn < 0 < stay < 10
assert effect(cross)==0
assert float(effect(Fraction(3,4)))==r['tests']['K']['mean']
for k in 'KTCU':
    # For any persistence the current source is uniformly distributed.
    assert r['stay'][k] == 3*r['switch'][k]
print('G-K: switch',float(turn),'stay',float(stay),'break-even',float(cross))


def figure(dark):
    bg,fg,note,rule,ink,warn=(
        ('#101e2c','#eef5fd','#bed4e5','#3a5163','#99d6ff','#ffbd71') if dark else
        ('#ffffff','#123046','#486375','#d8e6ee','#165f8d','#944306'))
    out=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 450" role="img" aria-labelledby="t d">',
         '<title id="t">上一批出错的来源，这一批还该隔离吗？</title>',
         '<desc id="d">ISOLET 离线干预中，按历史反馈临时隔离相对纯检索的平均差值从负 22.53 增至正 3.89。所有持续概率下均低于正 10。</desc>',
         f'<rect width="1080" height="450" rx="14" fill="{bg}"/>',
         '<g font-family="Segoe UI, Microsoft YaHei, Noto Sans CJK SC, sans-serif" style="font-variant-numeric:tabular-nums">']
    def label(x,y,s,size=16,c=fg,w=400,anchor='start'):
        out.append(f'<text x="{x}" y="{y}" fill="{c}" text-anchor="{anchor}" font-size="{size}" font-weight="{w}">{s}</text>')
    def line(x,y,u,v,c=rule,w=1,dash='none'):
        out.append(f'<line x1="{x}" x2="{u}" y1="{y}" y2="{v}" stroke="{c}" stroke-width="{w}" stroke-dasharray="{dash}"/>')
    def x(p):
        return round(85+620*float(p),2)
    def y(v):
        return round(175-5.8*float(v),2)
    label(28,43,'上一批出错的来源，这一批还该隔离吗？',27,fg,700)
    label(28,76,'UCI ISOLET    /    按历史反馈隔离减去直接按内容检索    /    每千次平均效用差',17,note)
    for v in (10,0,-10,-20):
        c=warn if v==10 else note
        label(65,y(v)+5,f'{v:+}' if v else '0',16,c,450,'end')
        line(x(0),y(v),x(1),y(v),c if v>=0 else rule,1.4,'5 4' if v==10 else 'none')
    for j in range(5):
        label(x(j/4),352,str(25*j)+'%',15,note,500,'middle')
    line(x(.75),y(10),x(.75),328,note,1.2,'3 4')
    line(x(0),y(turn),x(1),y(stay),ink,3.5)
    for p in (0,Fraction(3,4),cross,1):
        out.append(f'<circle cx="{x(p)}" cy="{y(effect(p))}" r="5.5" fill="{warn if p==cross else ink}"/>')
    label(106,302,f'{float(turn):+.2f}',17,ink,650)
    label(700,139,f'{float(stay):+.2f}',17,ink,650,'end')
    label(395,382,'下一批仍由同一来源迟交核验结果的概率',16,note,500,'middle')
    line(738,107,738,369)
    label(768,130,'预设持续概率为 75%',17,note,550)
    label(768,174,f'{float(effect(Fraction(3,4))):+.2f}',35,ink,700)
    label(768,209,'95% 均值区间  [−10.09, 3.47]',16,note)
    label(768,265,'均值收支平衡点',17,note,550)
    label(768,308,f'{float(cross):.2%}',32,warn,700)
    label(768,344,'即使一直迟到，也未达到 +10',17,fg)
    line(28,400,1052,400)
    label(28,430,'斜线由两种离线条件精确加权得到。持续概率是情景假设，未从线上测量，只有 75% 用于主检验。',16,note)
    return '\n'.join(out+['</g></svg>',''])


for dark in [False,True]:
    path = HERE.parents[2]/'assets'/('delay-53'+('-dark' if dark else '')+'.svg')
    path.write_text(figure(dark),encoding='utf8',newline='\n')
