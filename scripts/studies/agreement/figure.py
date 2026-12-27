"""Generate a paired absolute-utility chart using only the frozen report."""
from pathlib import Path
from xml.etree import ElementTree
from xml.sax.saxutils import escape
import json
here=Path(__file__).resolve().parent
results=json.loads((here/'summary.json').read_bytes())['results']
def chart(dark):
    bg,soft,ink,dim,grid,good,bad=(
        ('#0c1c2b','#172f40','#f0f6fb','#becfdc','#385065','#6de0c4','#ff997f') if dark else
        ('#f7fafd','#eaf1f7','#102f47','#425e76','#d2dde7','#007357','#b33f27'))
    lines=['<svg xmlns="http://www.w3.org/2000/svg" width="1140" height="552" viewBox="0 0 1140 552" role="img" aria-labelledby="t d">',
           '<title id="t">候选补丁越相似，越值得采用吗？</title>',
           '<desc id="d">函数级比较纠正 14 次，新增 3 次退步。比较全部编辑纠正 15 次，新增 6 次退步。计入假设费用后四种规则都低于本地。</desc>',
           '<g font-family="Segoe UI,Arial,Microsoft YaHei,PingFang SC,sans-serif" style="font-variant-numeric:tabular-nums">']
    def text(x,y,s,size=18,c=ink,w=400,a='start'):
        lines.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{c}" font-weight="{w}" text-anchor="{a}">{escape(str(s))}</text>')
    def rect(x,y,width,height,color,r=0):
        lines.append(f'<rect x="{x}" y="{y}" width="{width}" height="{height}" rx="{r}" fill="{color}"/>')
    rect(0,0,1140,552,bg,18)
    text(32,50,'比较同伴补丁时，要看多细？',30,ink,700)
    text(32,86,'SWE-bench Lite  /  207 道未与前轮重复的问题  /  4 个接收方向  /  每次纠正得 1 分，退步扣 1.5 分',18,dim)
    rect(24,112,1092,52,soft,9)
    text(40,145,'最细比较层级',18,ink,600)
    for x,s in [(271,'替换'),(386,'纠正'),(490,'退步'),(805,'未计费效用'),(1084,'扣费后效用')]:
        text(x,145,s,18,ink,600,'end')
    for i,(k,name) in enumerate([('files','文件'),('functions','函数'),('regions','原始行位置'),('edits','完整编辑')]):
        row=results['same']['pooled'][k]
        y=201+i*56
        if i:rect(35,y-28,1070,1,grid)
        text(40,y+6,name,19,ink,600)
        for x,field in [(271,'switches'),(386,'gains'),(490,'losses')]:
            text(x,y+6,row[field],19,ink,550,'end')
        rect(552,y-7,17*row['U'],14,good,3)
        text(805,y+6,f'{row["U"]:+.1f}',19,good,650,'end')
        text(1084,y+6,f'{row["V"]:+.3f}'.replace('-','−'),19,bad,650,'end')
    rect(24,405,1092,62,soft,9)
    text(40,444,'从函数细化到完整编辑，合计多纠正 1 次，也多引入 3 次退步。',20,ink,650)
    text(34,501,'等预算下每次决策计 3 次查询与 4 次比对，单价假设为 0.01 和 0.001。总费用 28.152 分。',17,dim)
    text(34,531,'各行均与只用本地比较。四个方向共用题目，属于既有提交的历史回放，未运行新模型。',17,dim)
    raw='\n'.join(lines+['</g></svg>','']).encode()
    ElementTree.fromstring(raw)
    return raw
for theme in ('','-dark'):
    (here.parents[2]/'assets'/('agreement-28-29'+theme+'.svg')).write_bytes(chart(bool(theme)))
