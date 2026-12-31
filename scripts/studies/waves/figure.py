"""Rebuild the two README views from the independent replay."""
from pathlib import Path
import json
from xml.etree import ElementTree as ET

here = Path(__file__).resolve().parent
data = json.loads((here/'summary.json').read_text())
t = data['totals']


def plot(dark):
    bg, ink, soft, rule, blue, teal = (
        ('#101924','#f1f5fa','#b8c9db','#384a61','#83bcff','#5ddcc2')
        if dark else ('#f8fafc','#152940','#425973','#d0dbe7','#225da6','#017a6c'))
    title = f"一起读取必需的判断，等待批次比逐票读取少 {t['round_saving_pct']:.2f}%"
    parts = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1120 414" role="img" aria-labelledby="t d">',
             f'<title id="t">{title}</title>',
             f'<desc id="d">分批读取与串行停读均读取 {t["reads"]:,} 票。全读等 {t["P"]:,} 批，串行等 {t["S"]:,} 批，分批等 {t["B"]:,} 批。</desc>',
             f'<rect width="1120" height="414" rx="14" fill="{bg}"/>',
             '<g font-family="Segoe UI, Microsoft YaHei, Noto Sans CJK SC, sans-serif" style="font-variant-numeric:tabular-nums">']

    def label(x,y,s,fill=ink,size=17,w=400,anchor='start'):
        parts.append(f'<text x="{x}" y="{y}" fill="{fill}" font-size="{size}" font-weight="{w}" text-anchor="{anchor}">{s}</text>')

    def rect(x,y,width,h,color):
        parts.append(f'<rect x="{x}" y="{y}" width="{width:.2f}" height="{h}" rx="2" fill="{color}"/>')

    label(32,37,'AEN    /    64      WINOGRANDE',blue,16,700)
    label(1088,37,f"五模型历史重放    /    {t['n']:,} 个接收决定全部一致",soft,16,450,'end')
    label(32,81,title,ink,30,700)
    rect(32,104,1056,1,rule)
    label(36,149,'调度方式',soft,17,550)
    label(224,149,'同伴读取次数',ink,20,650)
    label(680,149,'累计等待批次',ink,20,650)
    for row,(arm,desc) in enumerate([('P','一次并行全读'),('S','逐票停读'),('B','必需票分批并取')]):
        y = 190 + 56*row
        color = teal if arm == 'B' else blue if arm == 'S' else soft
        label(36,y,desc,ink,17,550)
        for x,num,total in [(224,t['P_reads' if arm=='P' else 'reads'],t['P_reads']),(680,t[arm],t['S'])]:
            rect(x,y-15,306,17,rule)
            rect(x,y-15,306*num/total,17,color)
            label(x+391,y,f'{num:,}',color,18,650,'end')
    rect(32,331,1056,1,rule)
    label(32,362,f"相对全读，分批并取少读 {t['P_reads']-t['reads']:,} 票，但多等 {t['B']-t['P']:,} 批。所有策略都将强制核验的四票放在同一批。",ink,17,550)
    label(32,392,'按逻辑请求和批次计数。没有测量线上延迟、推理费用或不同模型的实际吞吐量。',soft,16)
    parts.append('</g></svg>')
    svg = '\n'.join(parts)+'\n'
    ET.fromstring(svg)
    dest = here.parents[2]/'assets'/('waves-64-dark.svg' if dark else 'waves-64.svg')
    dest.write_text(svg,encoding='utf8',newline='\n')


plot(False)
plot(True)
