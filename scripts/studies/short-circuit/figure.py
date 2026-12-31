"""Generate compact light and dark views from the independently reconciled counts."""
import json
from pathlib import Path
from xml.etree import ElementTree as ET

here = Path(__file__).resolve().parent
data = json.loads((here/'summary.json').read_text())
c = data['max_weight']['totals']
r = data['roster']['totals']
n = c['n']
base = 4*n


def draw(dark):
    bg, ink, muted, rule, blue, teal, faded = (
        ('#101924','#f1f5fa','#b8c9db','#384a61','#83bcff','#5ddcc2','#253e4b')
        if dark else ('#f8fafc','#152940','#425973','#d0dbe7','#225da6','#017a6c','#d6eee8'))
    title = f"{n:,} 个决定全部不变，同伴读取减少 {c['pct']:.2f}%"
    items = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1120 393" role="img" aria-labelledby="t d">',
             f'<title id="t">{title}</title>',
             f'<desc id="d">完整读取 {base:,} 次。按原顺序停读 {r["reads"]:,} 次，按权重上限排序 {c["reads"]:,} 次。保留全部后台核验。</desc>',
             f'<rect width="1120" height="393" rx="16" fill="{bg}"/>',
             '<g font-family="Segoe UI, Microsoft YaHei, Noto Sans CJK SC, sans-serif" style="font-variant-numeric:tabular-nums">']

    def label(x,y,s,color=ink,size=17,weight=400,anchor='start'):
        items.append(f'<text x="{x}" y="{y}" fill="{color}" font-size="{size}" font-weight="{weight}" text-anchor="{anchor}">{s}</text>')

    def rect(x,y,w,h,color):
        items.append(f'<rect x="{x}" y="{y}" width="{w:.2f}" height="{h}" fill="{color}" rx="1"/>')

    label(32,36,'AEN   /   63      MMLU-PRO',blue,16,700)
    label(1086,36,'历史复算    /    5 个模型    /    5,049 道题',muted,16,500,'end')
    label(32,80,title,ink,29,700)
    rect(32,103,1056,1,rule)
    rect(620,130,1,198,rule)
    label(32,145,'同一加权规则，三种读取方式',ink,20,650)
    label(650,145,'按权重上限排序后，何时停读？',ink,20,650)
    for j,(text,reads) in enumerate([('始终读完四票',base),('按模型原序读',r['reads']),('按权重上限读',c['reads'])]):
        y = 180 + 55*j
        label(32,y,text,ink,17,550)
        label(584,y,f'{reads:,} 次',teal if j == 2 else muted,17,650,'end')
        rect(32,y+10,552,12,faded)
        rect(32,y+10,552*reads/base,12,teal if j == 2 else blue)
    for j in range(5):
        y = 176 + 34*j
        count = c['r'+str(j)]
        label(650,y,f'{j} 票',muted,16)
        rect(716,y-11,278,12,rule)
        rect(716,y-11,max(.5,278*count/n),12,teal if j < 4 else blue)
        label(1084,y,f'{count:,}',ink,16,550,'end')
    rect(32,336,1056,1,rule)
    label(32,370,f"含 {c['full_audit']:,} 个强制全读位置。按题合并不同接收者的同伴请求后，需求减少 {c['union_pct']:.2f}%。未测实际推理费用和延迟。",muted,16)
    items.append('</g></svg>')
    svg = '\n'.join(items)+'\n'
    ET.fromstring(svg)
    target = here.parents[2]/'assets'/('reads-63-dark.svg' if dark else 'reads-63.svg')
    target.write_text(svg,encoding='utf8',newline='\n')


draw(False)
draw(True)
