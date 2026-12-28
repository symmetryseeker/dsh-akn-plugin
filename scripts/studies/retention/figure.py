"""Draw the paired UCI panel from frozen results with a common x scale."""
import json
from pathlib import Path
from html import escape

HERE=Path(__file__).resolve().parent
data=json.loads((HERE/'results.json').read_bytes())
names=['Balance','Car','Chess','Glass','Segmentation','Ionosphere','Iris','Spambase','Wine','Vehicle',
       'Sonar','Telescope','Wall following','Steel','Seeds','Climate','Banknote','WiFi']
titles=dict(zip(data['tasks'],names,strict=True))
order=sorted(titles,key=lambda x:-data['tasks'][x]['GS'])


def render(dark):
    bg,fg,muted,line,green,blue,neg = (
        ('#101a26','#eef4ff','#bccbda','#304354','#58d8bc','#96bfff','#ff9e83') if dark else
        ('#ffffff','#142f41','#496272','#dde7eb','#04725c','#1d5eb4','#b3402c'))
    body=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 790" role="img" aria-labelledby="t d">',
          '<title id="t">保留首答相对两种策略的每千题效用差</title>',
          '<desc id="d">按主比较从高到低排列。对直接共享，12 库超过 10。对仅本地，14 库超过 10。</desc>',
          f'<rect width="1080" height="790" rx="14" fill="{bg}"/>',
          '<g font-family="Segoe UI, Noto Sans CJK SC, Microsoft YaHei, sans-serif" style="font-variant-numeric:tabular-nums">']
    def text(x,y,txt,size=16,color=fg,bold=400,anchor='start'):
        body.append(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{bold}" fill="{color}" text-anchor="{anchor}">{escape(txt)}</text>')
    def rule(x,y,u,v,color,dash=''):
        body.append(f'<path d="M{x} {y} L{u} {v}" stroke="{color}" stroke-width="1.2" stroke-dasharray="{dash or "none"}"/>')
    text(32,42,'保留首答的收益取决于比较对象',28,fg,700)
    text(32,74,'18 个 UCI 数据集  ·  四种分类器  ·  每千题效用差  ·  虚线为预设门槛 +10',17,muted)
    rule(30,94,1050,94,line)
    text(32,135,'按主比较排序',16,muted,600)
    text(32,169,'数据集',15,muted)
    for i,(k,label,ink) in enumerate([('GS','对直接共享  ·  主项',green),('GP','对仅本地  ·  次项',blue)]):
        res=data['tests'][k]
        zero=238+438*i
        text(zero-36,130,label,20,ink,700)
        text(zero+343,130,f"{res['above10']}/18 达标",17,fg,600,'end')
        for val in [0,10,30,50,70]:
            x=zero+val*3.75
            rule(x,181,x,710,muted if val in (0,10) else line,'4 4' if val==10 else '')
            text(x,168,str(val) if val!=10 else '+10',14,muted,600 if val==10 else 400,'middle')
        for j,name in enumerate(order):
            y=196+29.2*j
            if not i:
                text(32,y+5,titles[name],16,fg)
            v=data['tasks'][name][k]
            x=zero+v*3.75
            color=ink if v>10 else (neg if v<0 else muted)
            body.append(f'<rect x="{min(zero,x):.3f}" y="{y-6:.2f}" width="{abs(zero-x):.3f}" height="12" rx="2" fill="{color}"/>')
            text(zero+343,y+5,('%+.2f'%v).replace('-','−'),16,color,600,'end')
    rule(30,724,1050,724,line)
    text(32,760,'等权均值',17,fg,700)
    for i,k in enumerate(['GS','GP']):
        r=data['tests'][k]
        p='p = %.4f'%r['p'] if i==0 else 'Holm p = %.4f'%r['holm']
        text(202+i*438,760,f"{r['mean']:+.2f}    {p}",18,fg,600)
    return '\n'.join(body+['</g></svg>',''])


for dark in [False,True]:
    path=HERE.parents[2]/'assets'/('retention-47'+('-dark' if dark else '')+'.svg')
    path.write_text(render(dark),encoding='utf8',newline='\n')
