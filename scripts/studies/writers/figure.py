"""Forest plot for the six preregistered comparisons, derived from results.json."""
import json
from pathlib import Path
from html import escape

HERE=Path(__file__).resolve().parent
stats=json.loads((HERE/'results.json').read_bytes())['tests']
titles={
    'new.GB':'同伴复核 − 私人复核，均保护',
    'new.ST':'同伴复核 − 私人复核，均直接用',
    'new.GS':'保护首答 − 直接用同伴复核',
    'new.GR':'三位同伴 − 一位同伴，均保护',
    'new.GP':'保护式共享 − 仅首答',
    'home.GB':'同伴复核 − 私人复核，均保护'
}


def signed(n):
    return ('%+.2f'%n).replace('-','−')


def figure(dark):
    bg,fg,muted,rule,teal,orange,blue,shade=(
        ('#101e2c','#f1f5fa','#becfdf','#385064','#65dac6','#ffa07d','#9abffa','#1f364c') if dark else
        ('#ffffff','#142e40','#435f72','#d7e4ec','#00705e','#a54023','#1b5c9f','#edf5fb'))
    items=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1100 636" role="img" aria-labelledby="t d">',
           '<title id="t">同量复核资料对手写字符决策的影响</title>',
           '<desc id="d">新书写者保留有本地支持的首答时，跨节点复核的平均增量为 6.22，未通过主检验。直接采用复核时增量为 17.82，次项通过。原书写者的保护式共享低于私人复核。</desc>',
           f'<rect width="1100" height="636" fill="{bg}" rx="16"/>',
           '<g font-family="Segoe UI, Noto Sans CJK SC, Microsoft YaHei, sans-serif" style="font-variant-numeric:tabular-nums">']

    def text(x,y,s,size=16,color=fg,bold=400,anchor='start'):
        items.append(f'<text x="{x}" y="{y}" fill="{color}" font-weight="{bold}" font-size="{size}" text-anchor="{anchor}">{escape(s)}</text>')

    def line(x,y,a,b,color=rule,width=1,dash='none'):
        items.append(f'<line x1="{x}" y1="{y}" x2="{a}" y2="{b}" stroke="{color}" stroke-width="{width}" stroke-dasharray="{dash}"/>')

    def pos(v):
        return round(626+6.55*v,2)

    text(30,43,'同样追加 32 条经验，何时值得向同伴借？',28,fg,700)
    text(30,76,'Federated EMNIST   /   160 个书写者互不重叠的历史池   /   四种分类器   /   每千次判断的效用差',17,muted)
    line(30,97,1070,97)
    text(30,131,'采用方式与对照',16,muted,600)
    text(883,131,'均值',16,muted,600,'end')
    text(979,131,'超过 +10',16,muted,600,'end')
    text(1070,131,'检验',16,muted,600,'end')
    items.append(f'<rect x="22" y="181" width="1056" height="49" rx="6" fill="{shade}"/>')
    for k in range(-40,31,10):
        x=pos(k)
        text(x,131,str(k) if k<=0 else '+'+str(k),15,muted,600 if k==10 else 400,'middle')
        line(x,145,x,525,blue if k==10 else muted if k==0 else rule,1.5 if k in (0,10) else 1,'5 5' if k==10 else 'none')
    text(30,168,'新书写者   /   第一行为主项',15,blue,700)
    text(30,468,'原书写者   /   次项',15,blue,700)
    for i,(key,title) in enumerate(titles.items()):
        v=stats[key]
        y=[205,259,313,367,421,502][i]
        text(33,y+6,title,16,fg,650 if not i else 400)
        color=orange if v['mean']<0 else teal if v['pass'] else blue
        lo,hi=map(pos,v['interval'])
        line(lo,y,hi,y,color,3)
        for x in (lo,hi):
            line(x,y-6,x,y+6,color,2)
        items.append(f'<circle cx="{pos(v["mean"])}" cy="{y}" r="5.7" fill="{color}"/>')
        text(883,y+6,signed(v['mean']),17,color,650,'end')
        text(979,y+6,str(v['above10'])+'/160',16,fg,500,'end')
        text(1070,y+6,'通过' if v['pass'] else '未通过',16,teal if v['pass'] else muted,600,'end')
    line(30,545,1070,545)
    text(30,578,'点与线表示均值及按池重抽的 95% 区间。虚线标示实用门槛，右列检验超过门槛的池占比。',16,muted)
    text(30,608,'主项要求至少 91 池超过 +10。五项次要比较作 Holm 校正。原书写者与新书写者分别计分。',16,muted)
    return '\n'.join(items+['</g></svg>',''])


for dark in (False,True):
    target=HERE.parents[2]/'assets'/('writers-48'+('-dark' if dark else '')+'.svg')
    target.write_text(figure(dark),encoding='utf8',newline='\n')
