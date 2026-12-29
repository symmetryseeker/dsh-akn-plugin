"""Every predeclared contrast on one scale, ordered as in the plan."""
from pathlib import Path
import json

HERE = Path(__file__).resolve().parent
tests = json.loads((HERE/'results.json').read_bytes())['tests']


def draw(dark):
    bg,fg,mute,rule,ink,passed,mark=(
        ('#101e2c','#ecf4fc','#bed2df','#36495a','#97c8ee','#62dfc2','#ffbe7d') if dark else
        ('#ffffff','#102f41','#486375','#deeaef','#275e88','#006755','#a94f10'))
    items=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1120 490" role="img" aria-labelledby="t d">',
           '<title id="t">按荒野区选择追加经验的效用差</title>',
           '<desc id="d">主项落后于事后最优固定选择。相对使用同样经验包但打散来源对应，平均增加 35.75，24 池超过门槛。</desc>',
           f'<rect width="1120" height="490" rx="14" fill="{bg}"/>',
           '<g font-family="Segoe UI, Microsoft YaHei, Noto Sans CJK SC, sans-serif" style="font-variant-numeric:tabular-nums">']

    def text(x,y,s,size=16,color=fg,bold=400,anchor='start'):
        items.append(f'<text x="{x}" y="{y}" fill="{color}" font-size="{size}" font-weight="{bold}" text-anchor="{anchor}">{s}</text>')

    def line(x,y,a,b,color=rule,width=1,dash='none'):
        items.append(f'<line x1="{x}" y1="{y}" x2="{a}" y2="{b}" stroke="{color}" stroke-width="{width}" stroke-dasharray="{dash}"/>')

    def pos(val):
        return round(483+2.2*val,2)

    text(28,43,'同样的经验包，匹配查询来源能带来多少收益？',27,fg,700)
    text(28,77,'UCI Covertype   /   四个荒野区   /   16,384 个测试图格   /   32 个不重合的实验池',17,mute)
    line(28,97,1092,97)
    text(28,128,'按来源匹配  −  对照',16,mute,600)
    text(803,128,'均值',16,mute,600,'end')
    text(845,128,'超过 +10 的池数',16,mute,600)
    for x in (-100,-50,0,10,50,100):
        color=mark if x==10 else mute
        text(pos(x),128,str(x),14,color,500,'middle')
        line(pos(x),142,pos(x),386,color if x in [0,10] else rule,1.3,'4 4' if x==10 else 'none')
    labels=['事后最优固定来源 · 主项','同用量打散匹配','只追加私人经验','固定混合三位同伴','按特征取最近六条']
    for j,(k,desc) in enumerate(zip('OBTSK',labels)):
        row=tests[k]
        y=164+50*j
        color=passed if row['met'] else ink
        text(28,y+6,desc,17,fg,650 if j==0 else 400)
        a,b=map(pos,row['interval'])
        assert 249<a<b<713
        line(a,y,b,y,color,3)
        for z in (a,b):
            line(z,y-6,z,y+6,color,2)
        items.append(f'<circle cx="{pos(row["mean"])}" cy="{y}" r="5.5" fill="{color}"/>')
        text(803,y+6,'%+.2f'%row['mean'],18,color,650,'end')
        for n in range(32):
            fill=color if n<row['above10'] else rule
            items.append(f'<rect x="{845+n*5.5}" y="{y-8}" width="4.3" height="16" fill="{fill}"/>')
        text(1092,y+6,str(row['above10'])+'/32',17,fg,600,'end')
    line(28,401,1092,401)
    text(28,433,'点和线为每千次效用差的均值与按池重抽的 95% 区间。竖虚线为 +10，右侧每格表示一池。',16,mute)
    text(28,465,'主项至少需要 22 池超过 +10。四个次项按 Holm 校正，绿色标出通过全部预设门槛的比较。',16,mute)
    return '\n'.join(items+['</g></svg>',''])


for night in [False,True]:
    dest=HERE.parents[2]/'assets'/('forests-52'+('-dark' if night else '')+'.svg')
    dest.write_text(draw(night),encoding='utf8',newline='\n')
