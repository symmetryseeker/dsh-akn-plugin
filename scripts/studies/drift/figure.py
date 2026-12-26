"""Draw the two prespecified contrasts and the local-control check."""
from pathlib import Path
from xml.etree.ElementTree import fromstring
from xml.sax.saxutils import escape
import json
here=Path(__file__).resolve().parent
r=json.loads((here/'results.json').read_bytes())
def draw(dark):
    bg,ink,sub,border,accent,gain,loss,gray=(
        ('#101e2a','#f1f6fb','#b4c8da','#344c60','#90c6ff','#70dec2','#ffad96','#89a1b5')
        if dark else
        ('#f8fbfd','#122f46','#46637b','#d6e3ec','#215d9e','#04755b','#ad4229','#7c97ad'))
    xml=['<svg xmlns="http://www.w3.org/2000/svg" width="1180" height="616" viewBox="0 0 1180 616" role="img" aria-labelledby="t d">',
         '<title id="t">经验积累和动态选择来源</title>',
         '<desc id="d">来源质量每四期轮换时，最近两期反馈相对全部反馈的净增是 2.28 和 8.64 个百分点。数字任务没有超过本地对照。</desc>',
         f'<rect width="1180" height="616" rx="22" fill="{bg}"/>',
         '<g font-family="Segoe UI,Arial,Microsoft YaHei,PingFang SC,sans-serif" style="font-variant-numeric:tabular-nums">']
    def text(x,y,msg,size=18,c=ink,w=400,a='start'):
        xml.append(f'<text x="{x}" y="{y}" fill="{c}" font-size="{size}" font-weight="{w}" text-anchor="{a}">{escape(str(msg))}</text>')
    def line(x,y,u,v,c=border,w=1):
        xml.append(f'<path d="M{x},{y} L{u},{v}" stroke="{c}" stroke-width="{w}" fill="none"/>')
    text(34,40,'AEN   /   15 + 16',17,gain,700)
    text(34,85,'历史可以积累，选邻居时该回看多久？',30,ink,700)
    text(1146,83,'四节点  ·  16 期  ·  40 组错标排列  ·  离线重放',17,sub,450,'end')
    line(34,112,1146,112)
    text(34,153,'最近两期选邻相对全部反馈选邻',21,ink,650)
    text(1146,153,'准确率变化（百分点）',17,sub,400,'end')
    for x,name in [(34,'任务'),(460,'无错标'),(770,'固定来源受损'),(1094,'受损来源轮换')]:
        text(x,202,name,18,sub,550,'start' if x==34 else 'end')
    for i,(k,name) in enumerate([('bank','BANKING77'),('digits','UCI 手写数字')]):
        y=251+51*i
        text(34,y,name,20,ink,600)
        for x,mode in [(460,'clean'),(770,'fixed'),(1094,'rotate')]:
            v=r[k][mode]['comparisons']['recent-prefix']['deltaPP']
            c=gain if v>0 else loss
            text(x,y,f'{v:+.2f}',21,c,700,'end')
            line(x-188,y-21,x-188,y+5,gray,1)
            line(x-188,y-8,x-188+11*v,y-8,c,10)
    line(34,333,1146,333)
    text(34,376,'轮换场景中，是否超过只用自己的记录？',21,ink,650)
    text(1146,376,'首选类别准确率',17,sub,400,'end')
    for x,name in [(34,'任务'),(460,'只用自身'),(770,'近期选邻'),(1094,'近期选邻并可拒绝')]:
        text(x,418,name,18,sub,550,'start' if x==34 else 'end')
    for i,(k,name) in enumerate([('bank','BANKING77'),('digits','UCI 手写数字')]):
        y=463+i*45
        text(34,y,name,20,ink,600)
        for x,arm in [(460,'local'),(770,'recent'),(1094,'gated')]:
            v=r[k]['rotate']['arms'][arm]['pct']
            text(x,y,f'{v:.2f}%',20,accent if arm=='gated' else ink,600,'end')
    line(34,540,1146,540)
    text(34,582,'每四期轮换两个受损来源。固定来源时，较长的反馈历史在两项任务上都更准确。没有新增模型调用。',17,sub)
    raw='\n'.join(xml+['</g></svg>',''])
    fromstring(raw)
    return raw.encode()
for suffix in ('','-dark'):
    (here.parents[2]/'assets'/('drift-15-16'+suffix+'.svg')).write_bytes(draw(bool(suffix)))
