"""Visualize frozen locations of potential gains, never realized outcomes."""
import csv
import json
from html import escape
from pathlib import Path

root = Path(__file__).resolve().parent
report = json.loads((root/'summary.json').read_bytes())['models']
rows = [dict((k,int(v)) for k,v in r.items()) for r in
        csv.DictReader((root/'capacities.csv').read_text(encoding='utf8').splitlines())]
navy,muted,teal,rust='#142e46','#466177','#02635d','#a3421a'
palette=['#e0e9ef','#93c9c5','#469b9a','#096664']
out=['<svg xmlns="http://www.w3.org/2000/svg" width="1190" height="652" viewBox="0 0 1190 652">',
     '<title>同等核验名额下，各批可能获益的位置数量。两种排序在 DenseNet 与 PreResNet 上无法通过原定检验。</title>',
     '<rect width="1190" height="652" rx="14" fill="#f8fbfc"/>',
     '<g font-family="Segoe UI, Microsoft YaHei, Noto Sans CJK SC, sans-serif">']


def label(x,y,text,size=16,color=navy,bold=False,anchor='start'):
    out.append(f'<text x="{x}" y="{y}" text-anchor="{anchor}" font-size="{size}" fill="{color}" '
               f'font-weight="{700 if bold else 400}">{escape(str(text))}</text>')


def rect(x,y,w,h,c,r=0):
    out.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{c}"/>')


label(32,44,'两种排序有多少机会改变结果？',28,navy,True)
label(32,79,'CIFAR-10H    /    每格一批，按第 92 轮的固定顺序排列    /    颜色表示该批可能新增正确的位置数',17,muted)
rect(32,102,1125,1,'#d2dee7')
label(32,140,'接收者',17,muted,True)
label(175,140,'阶段',17,muted,True)
label(250,140,'第 1 批',16,muted)
label(770,140,'第 100 批',16,muted,False,'end')
for x,head in [(843,'可增益批次'),(947,'总数上限'),(1034,'t 上限'),(1120,'判断')]:
    label(x,140,head,16,muted,True,'middle')
for j,(name,phases) in enumerate(report.items()):
    base=153+j*98
    rect(32,base,1125,1,'#d2dee7')
    label(32,base+53,name,18,navy,True)
    for idx,k in enumerate(['schedule','answers']):
        r=phases[k]
        y=base+29+idx*39
        label(175,y+6,['请求','交付'][idx],16,navy)
        for i,row in enumerate(rows[j*100:(j+1)*100]):
            n=2*(row['requests']-row['overlap']) if idx==0 else row['different']-row['dHeld']
            rect(250+i*5+2*(i//10),y-11,4,23,palette[min(n,3)],1)
        label(843,y+6,r['activeBatches'],17,navy,True,'middle')
        label(947,y+6,r['gainCap'],17,navy,True,'middle')
        label(1034,y+6,'—' if r['tUpper'] is None else format(r['tUpper'],'.3f'),16,navy,True,'middle')
        good=r['status']=='open'
        label(1120,y+6,'有空间' if good else '不可达',16,teal if good else rust,True,'middle')
rect(32,545,1125,1,'#d2dee7')
for j,txt in enumerate(['0','1','2','≥3']):
    rect(32+70*j,566,15,16,palette[j],2)
    label(54+70*j,580,txt,15)
label(331,581,'平均增量须超过 0.20 个百分点，且单侧配对 t 须超过约 2.794。',16,navy)
label(32,620,'横线表示连平均增量门槛也无法超过。“有空间”只表示理论上尚有可能。图中不含真实对错或检验功效估计。',16,muted)
out+=['</g>','</svg>']
(root.parents[2]/'assets/separation-93.svg').write_text('\n'.join(out)+'\n',encoding='utf8',newline='\n')
