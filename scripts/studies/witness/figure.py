"""A scale diagram of necessary conditions for a file-only acceptance rule."""
from pathlib import Path
from xml.sax.saxutils import escape
from xml.etree import ElementTree as ET
import json

HERE=Path(__file__).resolve().parent
summary=json.loads((HERE/'summary.json').read_bytes())['results']['next']
diag=json.loads((HERE/'ceiling.json').read_bytes())
total=diag['opportunities']
stats=list(summary['byNode'].values())
assert sum(s['blind']['gains'] for s in stats)==total
counts=diag['partition']
assert sum(counts.values())==total
queries=sum(s['shared']['queries'] for s in stats)
swaps=sum(s['shared']['swaps'] for s in stats)
gains=sum(s['shared']['gains'] for s in stats)
def draw(dark):
    bg,ink,muted,soft,accent,colors=(
        ('#0d1d2b','#f0f5fa','#b7cddd','#1b3447','#64ddbe',['#557aa3','#7185a8','#796fa1','#aa745a','#18816e'])
        if dark else
        ('#f7fafd','#112e45','#445d75','#e7eff6','#006f59',['#375e83','#526c92','#695a93','#965535','#00765f']))
    buf=['<svg xmlns="http://www.w3.org/2000/svg" width="1140" height="490" viewBox="0 0 1140 490" role="img" aria-labelledby="t d">',
         '<title id="t">文件路径能识别多少次可纠正的错误？</title>',
         '<desc id="d">仅考虑本地未解决且同伴已解决的 147 个位置。需有同伴独有文件且历史出现过。最多 16 个位置满足必要条件。实际纠正零次。</desc>',
         '<g font-family="Segoe UI,Arial,Microsoft YaHei,PingFang SC,sans-serif" style="font-variant-numeric:tabular-nums">']
    def rect(x,y,w,h,c,rad=0):
        buf.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rad}" fill="{c}"/>')
    def text(x,y,s,size=18,col=ink,bold=400,anchor='start'):
        buf.append(f'<text x="{x}" y="{y}" fill="{col}" font-size="{size}" font-weight="{bold}" text-anchor="{anchor}">{escape(str(s))}</text>')
    rect(0,0,1140,490,bg,17)
    text(34,53,'两份补丁改了相同文件，接收方怎么选？',29,ink,700)
    text(34,92,f'本地未解决、同伴已解决的情况共有 {total} 次。其中有多少次能靠历史文件路径识别？',19,muted)
    names=[('equal','双方改动文件相同'),('subset','同伴的改动文件是本地的真子集'),
           ('unknown','至少一方缺少可用文件'),('absentFromHistory','独有文件未在已解决历史中出现'),
           ('possible','尚有机会区分，属于理论上限')]
    x=34
    for i,(k,s) in enumerate(names):
        n=counts[k]
        width=1072*n/total
        rect(x,122,width-2,56,colors[i],4)
        text(x+width/2,158,n,22,'white',650,'middle')
        x+=width
        col=i%2
        y=216+38*(i//2)
        rect(36+536*col,y-14,15,15,colors[i],3)
        text(64+536*col,y,s,18,accent if i==4 else ink,650 if i==4 else 400)
        text(516+536*col,y,n,19,ink,600,'end')
    rect(26,318,1088,80,soft,10)
    for i,(name,val) in enumerate([('同伴查询',f'{queries:,}'),('实际替换',swaps),('实际纠正',gains),('相对私人历史',f'{summary["total"]:.3f} 分')]):
        x=159+273*i
        text(x,345,name,16,muted,500,'middle')
        text(x,380,val,24,ink,700,'middle')
    text(34,436,'事后上界只适用于依赖已解决历史、要求同伴命中而本地未命中的文件检查。',17,ink,600)
    text(34,467,'SWE-bench Verified 历史重放  /  400 道评测题  /  四个接收方向  /  未读取当题验收测试来决策',16,muted)
    raw='\n'.join(buf+['</g></svg>','']).encode()
    ET.fromstring(raw)
    return raw
for theme in ('','-dark'):
    (HERE.parents[2]/'assets'/('witness-27'+theme+'.svg')).write_bytes(draw(bool(theme)))
