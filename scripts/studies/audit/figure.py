"""Plot preregistered tests with separate scales and seed counts for each dataset."""
import json
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from xml.sax.saxutils import escape
from xml.etree import ElementTree
here=Path(__file__).resolve().parent
report=json.loads((here/'summary.json').read_bytes())

def plot(dark):
    bg,ink,sub,grid,pos,neg,shade=(
        ('#0c1f2d','#edf6ff','#b4c8d9','#385263','#59dfbb','#ff9b85','#152f40') if dark else
        ('#f8fbfd','#102d44','#486178','#d3dfe7','#00755f','#b33f29','#e9f1f7'))
    svg=['<svg xmlns="http://www.w3.org/2000/svg" width="1140" height="606" viewBox="0 0 1140 606" role="img" aria-labelledby="title desc">',
         '<title id="title">四项预注册检验均未达到双任务门槛</title>',
         '<desc id="desc">两种任务上混合加权的平均效用高于偏好反馈，过期回退方向不一，自适应切换均落后于固定窗口和本地。</desc>',
         f'<rect width="1140" height="606" rx="18" fill="{bg}"/>',
         '<g font-family="Segoe UI,Arial,Microsoft YaHei,PingFang SC,sans-serif" style="font-variant-numeric:tabular-nums">']
    def label(x,y,s,size=18,c=ink,w=400,align='start'):
        svg.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{c}" font-weight="{w}" text-anchor="{align}">{escape(str(s))}</text>')
    def line(x,y,X,Y,c=grid,stroke=1):
        svg.append(f'<line x1="{x}" y1="{y}" x2="{X}" y2="{Y}" stroke="{c}" stroke-width="{stroke}"/>')
    label(32,49,'核对预算相同，什么能改善选邻？',31,ink,700)
    label(32,85,'受损来源轮换  /  每节点每期仅核对 4 条探针  /  横条为两策略的平均效用差，右列为严格胜出次数',18,sub)
    svg.append(f'<rect x="24" y="110" width="1092" height="55" rx="8" fill="{shade}"/>')
    label(40,145,'实验组 − 对照组',19,ink,600)
    for x,name in [(350,'BANKING77  ·  2,048'),(740,'UCI Letter  ·  4,000')]:
        label(x,145,name,19,ink,600)
        label(x+355,145,'胜出',16,sub,600,'end')
        line(x+136,172,x+136,478,sub)
        label(x+136,188,'0',13,sub,500,'middle')
    names=['混合加权 − 偏好反馈','严格时效 − 固定窗口','动态切换 − 固定窗口','动态切换 − 仅本地']
    for i,name in enumerate(names):
        y=217+76*i
        label(40,y+6,f'{18+i}   {name}',19,ink,600)
        if i!=3:line(32,y+38,1108,y+38)
        for ds,x,scale in [('bank',350,5.35),('letter',740,.96)]:
            r=report['gates'][str(18+i)]['details'][ds]
            d=r['delta']
            c=pos if d>0 else neg
            start=x+136
            end=start+d*scale
            line(start,y,end,y,c,14)
            display=Decimal(str(d)).quantize(Decimal('.01'),rounding=ROUND_HALF_UP)
            label(end+(9 if d>0 else -9),y+6,f'{display:+.2f}',17,c,600,'start' if d>0 else 'end')
            label(x+355,y+6,str(r['wins'])+' / 40',17,ink,600,'end')
    line(32,489,1108,489)
    label(32,526,'四项均未通过双任务门槛。两项任务都须均差为正、至少赢 32 次，且实验组相对本地的平均效用为正。',18,ink,600)
    label(32,561,'第 18 项延迟一期，其余为一或三期随机到达。每次纠正得 1 分，每次退步扣 1.5 分。未扣访问成本。',16,sub)
    label(32,588,'两列使用各自的分值刻度。40 次共用同一批请求，改变抽样和错标，不能当作 40 个独立数据集。',16,sub)
    result='\n'.join(svg+['</g></svg>','']).encode()
    ElementTree.fromstring(result)
    return result
for theme in ('','-dark'):
    (here.parents[2]/'assets'/('audit-18-21'+theme+'.svg')).write_bytes(plot(bool(theme)))
