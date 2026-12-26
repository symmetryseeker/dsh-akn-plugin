"""Render corrected and uncorrected histories from live BANKING77 scores."""
from pathlib import Path
from xml.sax.saxutils import escape
import xml.etree.ElementTree as ET
import json
here=Path(__file__).resolve().parent
data=json.loads((here/'evidence/results.json').read_text())

def chart(dark):
    bg,ink,sub,line,accent,neutral,green,red,muted=(
      ('#0f1e2c','#f2f6fc','#b5cadb','#314b5f','#91c7ff','#263b4d','#73dbc2','#ffae99','#7190ac')
      if dark else
      ('#f9fbfd','#102c43','#496379','#d7e3eb','#275fa0','#e6eff5','#00755b','#ae3f25','#7999b7'))
    x=['<svg xmlns="http://www.w3.org/2000/svg" width="1160" height="572" viewBox="0 0 1160 572" role="img" aria-labelledby="title desc">',
       '<title id="title">历史判断经过核对后，接收者答对多少题？</title>',
       '<desc id="desc">四个接收者各答 77 题。全网核对与自身核对配对比较。</desc>',
       f'<rect width="1160" height="572" rx="20" fill="{bg}"/>',
       '<g font-family="Segoe UI,Arial,Microsoft YaHei,PingFang SC,sans-serif" style="font-variant-numeric:tabular-nums">']
    def label(px,y,s,size=18,c=ink,weight=400,a='start'):
        x.append(f'<text x="{px}" y="{y}" font-size="{size}" fill="{c}" font-weight="{weight}" text-anchor="{a}">{escape(str(s))}</text>')
    def rect(px,y,w,h,fill,r=0):
        x.append(f'<rect x="{px}" y="{y}" width="{w:.2f}" height="{h}" rx="{r}" fill="{fill}"/>')
    label(34,40,'AEN    /    12      ·      BANKING77',17,green,700)
    label(34,86,'共享历史判断前，先核对结果',30,ink,700)
    label(1126,84,'308 条不同请求    ·    原始 77 类意图准确率',18,sub,400,'end')
    rect(34,110,1092,1,line)
    label(34,149,'历史条件',17,sub,600)
    label(282,149,'四个接收者合计',17,sub,600)
    label(913,149,'答对题数',17,sub,600,'end')
    label(1126,149,'准确率',17,sub,600,'end')
    for i,(key,title) in enumerate([('none','无历史'),('raw','全网 · 原始预测'),('local','自身 · 核对后'),('network','全网 · 核对后')]):
        y=199+i*53
        stat=data['all'][key]
        c=accent if key=='network' else ink
        v=100*stat['correct']/stat['n']
        label(34,y,title,20,c,700 if key=='network' else 450)
        rect(282,y-15,445,14,neutral,7)
        rect(282,y-15,445*v/100,14,accent if key=='network' else muted,7)
        label(913,y,f"{stat['correct']} / {stat['n']}",20,c,550,'end')
        label(1126,y,f'{v:.2f}%',22,c,700,'end')
    rect(34,391,1092,1,line)
    s=data['primary']
    label(34,436,'全网核对 vs 自身核对',19,ink,650)
    label(315,436,f"纠正 {s['gains']} 题",19,green,650)
    label(483,436,f"新增错误 {s['losses']} 题",19,red,650)
    label(1126,436,f"净增 {s['net']} 题    ·    {s['pp']:+.2f} 个百分点",21,accent,700,'end')
    lo,hi=s['intervalPP']
    label(34,484,f"按批次重抽的 95% 区间为 {lo:+.2f} 至 {hi:+.2f} 个百分点，双侧 p = {s['p']:.3f}。尚未确认扩大共享范围能稳定提高准确率。",18,ink,500)
    label(34,531,'每批 7 题，四组保留所有格式失败。全网两组读取相同的历史记录，仅标签不同。',17,sub)
    raw='\n'.join(x+['</g></svg>',''])
    ET.fromstring(raw)
    return raw
for theme in ('','-dark'):
    (here.parents[2]/'assets'/('intent-12'+theme+'.svg')).write_bytes(chart(bool(theme)).encode())
