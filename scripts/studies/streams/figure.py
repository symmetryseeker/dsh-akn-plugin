"""Show each predeclared comparison and the corresponding direction count."""
import json
from pathlib import Path

HERE=Path(__file__).resolve().parent
stats=json.loads((HERE/'results.json').read_bytes())['tests']


def draw(dark):
    bg,fg,mute,rule,ink,mark=(
        ('#101e2c','#ecf4fc','#bed2df','#36495a','#80ccff','#f6bd80') if dark else
        ('#ffffff','#102f41','#486375','#deeaef','#126293','#a94f10'))
    items=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 440" role="img" aria-labelledby="t d">',
           '<title id="t">按流选来源和四种对照的每千次效用差</title>',
           '<desc id="d">按流路由相对汇总反馈的固定选择，8 个池超过 +10，预设需 18 个池。三个次项也未达标。</desc>',
           f'<rect width="1080" height="440" rx="14" fill="{bg}"/>',
           '<g font-family="Segoe UI, Microsoft YaHei, Noto Sans CJK SC, sans-serif" style="font-variant-numeric:tabular-nums">']

    def text(x,y,s,size=16,color=fg,bold=400,anchor='start'):
        items.append(f'<text x="{x}" y="{y}" fill="{color}" font-size="{size}" font-weight="{bold}" text-anchor="{anchor}">{s}</text>')

    def line(x,y,a,b,color=rule,width=1,dash='none'):
        items.append(f'<line x1="{x}" y1="{y}" x2="{a}" y2="{b}" stroke="{color}" stroke-width="{width}" stroke-dasharray="{dash}"/>')

    def xpos(val):
        return round(347+10.5*val,2)

    text(30,42,'按输入流选择复核来源，优势有多大？',27,fg,700)
    text(30,76,'Federated EMNIST   /   200 位留出书写者   /   25 个独立分组   /   四个比较均未通过预设检验',17,mute)
    line(30,98,1050,98)
    text(30,128,'逐流选择相对于',16,mute,600)
    text(773,128,'均值',16,mute,600,'end')
    text(824,128,'超过 +10 的池数',16,mute,600)
    for x in (-5,0,10,20,30):
        color=mark if x==10 else mute
        text(xpos(x),128,str(x) if x<=0 else '+'+str(x),14,color,500,'middle')
        line(xpos(x),144,xpos(x),345,color if x in [0,10] else rule,1.4,'4 4' if x==10 else 'none')
    for j,(k,desc) in enumerate(zip('FTSD',['汇总反馈后固定来源 · 主项','始终私人复核','始终同伴复核','只收到最早 8 条反馈'])):
        row=stats[k]
        y=166+53*j
        text(30,y+6,desc,17,fg,650 if j==0 else 400)
        a,b=map(xpos,row['interval'])
        line(a,y,b,y,ink,3)
        for x in (a,b):
            line(x,y-6,x,y+6,ink,2)
        items.append(f'<circle cx="{xpos(row["mean"])}" cy="{y}" r="6" fill="{ink}"/>')
        text(773,y+6,'%+.2f'%row['mean'],18,ink,650,'end')
        for n in range(25):
            fill=ink if n<row['above10'] else rule
            items.append(f'<rect x="{824+n*6}" y="{y-9}" width="5" height="18" fill="{fill}"/>')
        text(1046,y+6,str(row['above10'])+'/25',17,fg,600,'end')
    line(30,364,1050,364)
    text(30,394,'点和线表示每千次效用差均值及按池重抽的 95% 区间。虚线是实用门槛，右侧每格为一池。',16,mute)
    text(30,421,'主项至少需要 18 池超过 +10。三个次项另做 Holm 校正。',16,mute)
    return '\n'.join(items+['</g></svg>',''])


for dark in [False,True]:
    dest=HERE.parents[2]/'assets'/('streams-49'+('-dark' if dark else '')+'.svg')
    dest.write_text(draw(dark),encoding='utf8',newline='\n')
