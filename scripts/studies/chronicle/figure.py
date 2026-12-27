"""Draw the paired result and both transfer directions from public scores."""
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
    x=['<svg xmlns="http://www.w3.org/2000/svg" width="1160" height="557" viewBox="0 0 1160 557" role="img" aria-labelledby="title desc">',
       '<title id="title">旧任务的经验能否帮助独立解决另一基准的新题？</title>',
       '<desc id="desc">每题只交给一个接收者，五组使用相同的 320 道新题。分数按原正确选项计算。</desc>',
       f'<rect width="1160" height="557" rx="20" fill="{bg}"/>',
       '<g font-family="Segoe UI,Arial,Microsoft YaHei,PingFang SC,sans-serif" style="font-variant-numeric:tabular-nums">']
    def label(px,y,s,size=18,c=ink,weight=400,a='start'):
        x.append(f'<text x="{px}" y="{y}" font-size="{size}" fill="{c}" font-weight="{weight}" text-anchor="{a}">{escape(str(s))}</text>')
    def rect(px,y,w,h,fill,r=0):
        x.append(f'<rect x="{px}" y="{y}" width="{w:.2f}" height="{h}" rx="{r}" fill="{fill}"/>')
    label(34,40,'AEN    /    11',17,green,700)
    label(34,85,'换一套题，上一轮经验还有用吗？',29,ink,700)
    label(1126,83,'320 道新题    ·    每题只有一位接收者',18,sub,400,'end')
    rect(34,109,1092,1,line)
    label(34,149,'历史信息',18,sub,600)
    label(281,149,'ARC 新题',17,sub,600,'middle')
    label(456,149,'OpenBookQA 新题',17,sub,600,'middle')
    label(596,149,'合计正确率',18,sub,600)
    label(1126,149,'相对自身',17,sub,600,'end')
    for i,(key,title) in enumerate([('none','无历史'),('local','仅自身经验'),('network','AEN 联合检索'),('sham','错配经验'),('case','原始案例')]):
        y=199+i*55
        stat=data['all'][key]
        emphasis=key=='network'
        c=accent if emphasis else ink
        v=100*stat['correct']/stat['n']
        label(34,y,title,19,c,700 if emphasis else 400)
        for col,ds in [(281,'ai2_arc'),(456,'openbookqa')]:
            label(col,y,f"{data['targets'][ds][key]['correct']} / 160",19,c,550 if emphasis else 400,'middle')
        rect(596,y-14,233,12,neutral,6)
        rect(596,y-14,233*v/100,12,accent if emphasis else muted,6)
        label(935,y,f'{v:.2f}%',21,c,650,'end')
        n=stat['net']
        label(1126,y,f'{n:+d} 题' if n else ('基线' if key=='local' else '持平'),19,
              green if n>0 else red if n<0 else sub,600,'end')
    rect(34,448,1092,1,line)
    s=data['primary']
    label(34,486,f"联合检索相对自身    ·    纠正 {s['gains']} 题    ·    改错 {s['losses']} 题    ·    差值 {s['pp']:+.2f} 个百分点    ·    双侧 p = {s['p']:.3g}",19,ink,600)
    label(34,525,'ARC 新题只检索 OpenBookQA 的历史，反向亦然。每组均保留无效答复，未交换同题答案。',17,sub)
    raw='\n'.join(x+['</g></svg>',''])
    ET.fromstring(raw)
    return raw
for theme in ('','-dark'):
    (here.parents[2]/'assets'/('chronicle-11'+theme+'.svg')).write_bytes(chart(bool(theme)).encode())
