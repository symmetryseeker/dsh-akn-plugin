"""Decompose matched access and the remaining gap to the local fallback."""
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from xml.etree import ElementTree
from xml.sax.saxutils import escape
import json

root=Path(__file__).resolve().parent
report=json.loads((root/'summary.json').read_bytes())
def fmt(v):
    return f'{Decimal(str(v)).quantize(Decimal(".01"),rounding=ROUND_HALF_UP):+.2f}'.replace('-','−')

def figure(dark):
    bg,fg,muted,line,area,plus,minus=(
        ('#0b1d29','#eff8fe','#b5cbdc','#405465','#162e3e','#64e4bf','#ff9985') if dark else
        ('#f8fbfd','#102f46','#4b6378','#c5d5df','#edf3f8','#00755f','#b83e2a'))
    out=['<svg xmlns="http://www.w3.org/2000/svg" width="1140" height="544" viewBox="0 0 1140 544" role="img" aria-labelledby="tt dd">',
         '<title id="tt">选对同伴减少了损失，仍然低于只用本地</title>',
         '<desc id="dd">相同访问安排下，相比随机同伴，卫星任务多得44.54分，笔迹任务多得209.24分，但与本地还差122.39分和48.93分。</desc>',
         f'<rect width="1140" height="544" rx="18" fill="{bg}"/>',
         '<g font-family="Segoe UI,Arial,Microsoft YaHei,PingFang SC,sans-serif" style="font-variant-numeric:tabular-nums">']
    def text(x,y,s,size=18,c=fg,weight=400,anchor='start'):
        out.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{c}" font-weight="{weight}" text-anchor="{anchor}">{escape(str(s))}</text>')
    def rect(x,y,w,h,color,r=0):
        out.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{color}"/>')
    text(35,50,'同样的访问次数，选对同伴能挽回多少损失？',30,fg,700)
    text(36,85,'UCI 留出测试集  /  两个受损来源每四期轮换，外发错标概率 60%  /  以仅用本地为零点',18,muted)
    for ds,x,title in [('sat',28,'Landsat  ·  2,000 条'),('pen',578,'PenDigits  ·  3,498 条')]:
        data=report['grid'][ds+'/rotate60']
        row=data['stats']
        chosen=row['bounded']
        gain=data['comparisons']['bounded-matched']
        rect(x,112,534,305,area,12)
        text(x+23,152,title,22,fg,650)
        text(x+509,152,'优于随机  '+str(gain['wins'])+' / 40',17,plus,600,'end')
        zero=184
        scale=0.53
        rect(x+22,zero,488,1,line)
        text(x+511,zero-7,'本地  0',14,muted,500,'end')
        v=zero-row['matched']['V']*scale
        end=zero-chosen['V']*scale
        rect(x+35,zero,100,v-zero,minus,3)
        rect(x+135,v-1,75,2,line)
        rect(x+210,end,100,v-end,plus,3)
        rect(x+310,end-1,75,2,line)
        rect(x+385,zero,100,end-zero,minus,3)
        for k,p,s,y,color in [(0,85,row['matched']['V'],v+24,minus),
                               (1,260,gain['delta'],end-10,plus),(2,435,chosen['V'],end+24,minus)]:
            text(x+p,y,fmt(s),19,color,650,'middle')
            text(x+p,390,['随机同伴','选邻挽回','选邻后净值'][k],18,fg,600,'middle')
    text(35,460,'两项任务都减少了错误传播，但纠正占全部对错翻转的比例只有 25.0% 和 50.8%。',20,fg,650)
    text(35,495,'每次纠正得 1 分，新增错误扣 1.5 分。含每次访问 0.01 分的假设成本，40 次共用目标，分别配对取均值。',16,muted)
    text(35,522,'随机对照与选邻策略在相同节点、相同时期访问同样多次。图中为任务总分，不跨任务加总。',16,muted)
    s='\n'.join(out+['</g></svg>','']).encode()
    ElementTree.fromstring(s)
    return s

for suffix in ('','-dark'):
    (root.parents[2]/'assets'/('controls-22-24'+suffix+'.svg')).write_bytes(figure(bool(suffix)))
