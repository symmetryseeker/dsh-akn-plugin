"""One common horizontal scale for the six prespecified contrasts."""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
data = json.loads((HERE/'results.json').read_bytes())
tests = data['tests']
captions = [('F', '汇总后固定 · 主项'), ('M', '直接逐流选择'),
            ('F_all', '全反馈后固定'), ('M_all', '全反馈后逐流'),
            ('S', '始终用同伴'), ('T', '始终用私人')]


def chart(dark):
    bg, fg, note, line, ink, accent, target = (
        ('#101e2c','#f1f6fb','#bdd0df','#334b61','#93c9f5','#5de0c4','#ffc176') if dark else
        ('#ffffff','#122d40','#486375','#dce7ef','#276695','#006856','#a24a0d'))
    items = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1100 532" role="img" aria-labelledby="t d">',
             '<title id="t">历史核验后按流选来源，相对六种对照的效用差</title>',
             '<desc id="d">主项均值为正，50 池达标，预设至少需要 59 池。只有相对全私人复核的次项通过。</desc>',
             f'<rect width="1100" height="532" rx="14" fill="{bg}"/>',
             '<g font-family="Segoe UI, Microsoft YaHei, Noto Sans CJK SC, sans-serif" style="font-variant-numeric:tabular-nums">']
    def label(x,y,txt,size=16,color=fg,weight=400,align='start'):
        items.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{color}" font-weight="{weight}" text-anchor="{align}">{txt}</text>')

    def bar(x,y,u,v,color=line,w=1,dashes='none'):
        items.append(f'<line x1="{x}" y1="{y}" x2="{u}" y2="{v}" stroke="{color}" stroke-width="{w}" stroke-dasharray="{dashes}"/>')

    def pos(val):
        return round(245+val*3.32,2)

    label(28,43,'服饰分类中，收益主要来自接触不同来源的样例',26,fg,700)
    label(28,77,'Fashion-MNIST   /   8,000 张测试图   /   100 个互斥分组   /   四种固定接收算法',17,note)
    bar(28,97,1071,97)
    label(28,128,'核验后分流  −  对照',16,note,600)
    label(808,128,'均值',16,note,600,'end')
    label(843,128,'超过 +10 的池数',16,note,600)
    for x in (0,10,40,70,100,130):
        color = target if x == 10 else note
        label(pos(x),128,str(x),15,color,500,'middle')
        bar(pos(x),141,pos(x),437,color if x < 11 else line,1.3,'4 4' if x == 10 else 'none')
    for j,(key,desc) in enumerate(captions):
        row = tests[key]
        y = 164+50*j
        color = ink if j else accent
        label(28,y+6,desc,17,fg,650 if not j else 400)
        a,b = map(pos,row['interval'])
        assert 210 < a < b < 702
        bar(a,y,b,y,color,3)
        for z in (a,b):
            bar(z,y-6,z,y+6,color,2)
        items.append(f'<circle cx="{pos(row["mean"])}" cy="{y}" r="5.5" fill="{color}"/>')
        label(808,y+6,'%+.2f'%row['mean'],18,color,660,'end')
        bar(844,y,989,y,line,11)
        bar(844,y,844+row['above10']*1.45,y,color,11)
        label(1071,y+6,str(row['above10'])+'/100',16,fg,600,'end')
    bar(28,451,1071,451)
    label(28,482,'点为每千次效用差，横线为按池重抽的 95% 均值区间。竖虚线为 +10，右侧统计严格超过门槛的池数。',16,note)
    label(28,511,'主项要求至少 59 池且均值超过 +10。五项次要比较经 Holm 校正，仅相对始终用私人的比较通过。',16,note)
    return '\n'.join(items+['</g></svg>', ''])


for night in [False,True]:
    name = 'apparel-51'+('-dark' if night else '')+'.svg'
    (HERE.parents[2]/'assets'/name).write_text(chart(night),encoding='utf8',newline='\n')
