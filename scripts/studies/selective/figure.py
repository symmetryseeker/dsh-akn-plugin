"""Display the entire registered panel, including small effects and losses."""
from pathlib import Path
import json

HERE=Path(__file__).resolve().parent
report=json.loads((HERE/'results.json').read_bytes())
def gap(row):
    values=row['metrics']['value']
    return (values['G']-values['K'])/(1152*row['n'])


def render(dark):
    bg,fg,muted,rule,win,small,loss=(
        ('#101e2c','#f1f6fb','#bed2df','#334b61','#5de0c4','#92c8ef','#ffad83') if dark else
        ('#fff','#153344','#415d71','#dae5ec','#006a57','#397aa5','#ad451b'))
    marks=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 827" role="img" aria-labelledby="t d">',
           '<title id="t">逐条降权比直接按内容检索多得多少？</title>',
           '<desc id="d">二十三个数据集里十七个平均效用差为正，其中三个超过实用门槛。六个为负。</desc>',
           f'<rect width="1080" height="827" rx="14" fill="{bg}"/>',
           '<g font-family="Segoe UI, Microsoft YaHei, Noto Sans CJK SC, sans-serif" style="font-variant-numeric:tabular-nums">']
    def label(x,y,s,size=16,c=fg,w=400,align='start'):
        marks.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{c}" font-weight="{w}" text-anchor="{align}">{s}</text>')

    def line(x,y,a,b,c=rule,w=1,dash='none'):
        marks.append(f'<line x1="{x}" y1="{y}" x2="{a}" y2="{b}" stroke="{c}" stroke-width="{w}" stroke-dasharray="{dash}"/>')

    def x(v):
        return round(537+18*v,2)

    label(28,42,'按历史差错和当前冲突降权，相比直接检索有多少收益？',26,fg,700)
    label(28,77,'UCR 时间序列   /   23 个数据集   /   28,978 条测试序列   /   均值 +3.25，95% 重抽区间 [0.60, 5.96]',17,muted)
    line(28,96,1052,96)
    label(28,126,'数据集',16,muted,600)
    label(1052,126,'每千次差值',16,muted,600,'end')
    for v in (-15,-10,-5,0,5,10,15,20):
        c=win if v==10 else muted
        label(x(v),126,str(v) if v<=0 else '+'+str(v),14,c,550,'middle')
        line(x(v),139,x(v),749,c if v in (0,10) else rule,1.4,'4 4' if v==10 else 'none')
    rows=sorted(report['tasks'].items(),key=lambda item:-gap(item[1]))
    for j,(name,row) in enumerate(rows):
        y=155+26*j
        v=gap(row)
        color=win if v>10 else loss if v<0 else small
        assert 256<x(v)<945
        label(28,y+5,name,15)
        line(x(0),y,x(v),y,color,9)
        marks.append(f'<circle cx="{x(v)}" cy="{y}" r="4.5" fill="{color}"/>')
        label(1052,y+5,f'{v:+.2f}',16,color,650,'end')
    line(28,759,1052,759)
    label(28,788,'绿色为超过 +10 门槛的 3 库，蓝色为小幅改善的 14 库，橙色为退步的 6 库。主项至少需要 16 库达标。',16,fg)
    label(28,812,'各库等权。迟到核验由离线模拟产生，九个历史与当前组合按预设概率加权。',15,muted)
    return '\n'.join(marks+['</g></svg>',''])


for dark in (False,True):
    dst=HERE.parents[2]/'assets'/('selective-54'+('-dark' if dark else '')+'.svg')
    dst.write_text(render(dark),encoding='utf8',newline='\n')
