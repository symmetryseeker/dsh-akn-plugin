"""Render the paired, held-out evaluation. Uses only the local aggregate file."""
import json
import math
import sys
from pathlib import Path
from xml.sax.saxutils import escape

def render(results, dark):
    bg, ink, sub, line, pale, blue, green, amber = (
        ('#101922','#f0f5fb','#b1c3d5','#394959','#1c2d3b','#79b8ff','#54dfbf','#f5bc76')
        if dark else
        ('#fbfcfe','#132e43','#506478','#d4e0e7','#edf3f8','#255eb0','#00755e','#a2540e'))
    svg = ['<svg xmlns="http://www.w3.org/2000/svg" width="1160" height="446" viewBox="0 0 1160 446" role="img" aria-labelledby="title desc">',
           '<title id="title">三代经验修订在未见题上的正确率</title>',
           '<desc id="desc">左侧按来源和代次列出配对正确率，右侧展示第三代的组间差和按题重采样的百分位区间。</desc>',
           f'<rect width="1160" height="446" rx="19" fill="{bg}"/>',
           '<g font-family="Segoe UI,Arial,Microsoft YaHei,PingFang SC,sans-serif" style="font-variant-numeric:tabular-nums">']
    def label(x,y,s,size=18,c=ink,weight=400,a='start'):
        svg.append(f'<text x="{x}" y="{y}" text-anchor="{a}" font-size="{size}" font-weight="{weight}" fill="{c}">{escape(s)}</text>')
    def rule(x,y,u,v,c=line,w=1):
        svg.append(f'<path d="M{x} {y}L{u} {v}" stroke="{c}" stroke-width="{w}" stroke-linecap="round"/>')
    def point(x,y,c):
        svg.append(f'<circle cx="{x}" cy="{y}" r="6" fill="{c}" stroke="{bg}" stroke-width="1.5"/>')
    label(36,42,'AEN   /   04',17,green,700)
    label(36,82,'经验来源与未见题正确率',27,ink,700)
    label(618,82,'第三代组间差',25,ink,700)
    label(1124,81,'百分点  ·  配对 95% 区间',16,sub,400,'end')
    rule(36,102,1124,102)
    rule(584,121,584,366)
    label(36,139,'修订来源',17,sub)
    for g in range(1,4):
        label(169+g*110,139,'第'+str(g)+'代',17,sub,400,'middle')
    for k,(a,tag,c) in enumerate([('F','初始策略冻结',sub),('S','自身',amber),('Q','其他 Qwen',blue),('C','Codex · Sol',green)]):
        y=182+k*53
        label(36,y,tag,19,c,600)
        for g in range(1,4):
            p=results['totals']['F' if a=='F' else a+str(g)]
            pct=100*p['correct']/p['n']
            x=169+g*110
            label(x,y,f'{pct:.2f}%',19,ink,600,'middle')
            rule(x-40,y+11,x+40,y+11,pale,5)
            rule(x-40,y+11,x-40+.8*pct,y+11,c,5)
    pairs=[('C3-S3','Sol − 自身',green),('Q3-S3','其他 Qwen − 自身',blue),('C3-Q3','Sol − 其他 Qwen',green)]
    limit=max(abs(results['contrasts'][k][v]) for k,_,_ in pairs for v in ('low','high'))
    edge=max(4,math.ceil(limit/2)*2)
    def px(v):return round(871+242*v/edge,2)
    for v in (-edge,0,edge):
        label(px(v),139,str(v),15,sub,400,'middle')
    for j,(key,name,c) in enumerate(pairs):
        y=168+73*j
        v=results['contrasts'][key]
        label(619,y,name,17,ink,500)
        label(1125,y,f"{v['pp']:+.2f}   [{v['low']:+.2f}, {v['high']:+.2f}]",18,c,600,'end')
        y+=21
        rule(px(-edge),y,px(edge),y,line,1.5)
        rule(px(0),y-10,px(0),y+10,sub,1.5)
        rule(px(v['low']),y,px(v['high']),y,c,4)
        point(px(v['pp']),y,c)
    rule(36,380,1124,380)
    label(36,416,'改编自 BIG-Bench Hard   ·   112 道题 × 3 个接收模型 × 2 次训练划分   ·   相同请求复用，区间按题目分层重采样',17,sub)
    svg.append('</g></svg>')
    return '\n'.join(svg)+'\n'

if __name__=='__main__':
    root=Path(sys.argv[1] if len(sys.argv)>1 else '.work/study04')
    path=Path(sys.argv[2] if len(sys.argv)>2 else 'assets')
    path.mkdir(exist_ok=True,parents=True)
    data=json.loads((root/'results.json').read_text(encoding='utf-8'))
    for dark in (False,True):
        suffix='-dark' if dark else ''
        (path/f'coevolution-04{suffix}.svg').write_text(render(data,dark),encoding='utf-8',newline='\n')
