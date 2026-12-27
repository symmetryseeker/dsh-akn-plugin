"""Draw the observed exposure matrix and the matched differences, with no external dependency."""
import json
import math
import sys
from pathlib import Path
from xml.sax.saxutils import escape

def render(s,dark):
    bg,ink,sub,rule,blue,green,base=(
        ('#101b28','#f3f7fc','#adc4d9','#344c61','#93c2ff','#66dfc6','#213347')
        if dark else ('#f8fbfd','#122d44','#496179','#d3e1eb','#1b61ad','#00765f','#e6eff6'))
    elements=['<svg xmlns="http://www.w3.org/2000/svg" width="1180" height="528" viewBox="0 0 1180 528" role="img" aria-labelledby="title desc">',
        '<title id="title">经验来自哪里，交换之后多答对多少题？</title>',
        '<desc id="desc">左表按接收方和原作者计算实际展示次数，右图为三节点组与其他组的配对正确率差及区间。</desc>',
        f'<rect width="1180" height="528" fill="{bg}" rx="18"/>',
        '<g font-family="Segoe UI,Arial,Microsoft YaHei,PingFang SC,sans-serif" style="font-variant-numeric:tabular-nums">']
    def text(x,y,s,size=18,c=ink,w=400,a='start'):
        elements.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{c}" font-weight="{w}" text-anchor="{a}">{escape(str(s))}</text>')
    def line(x,y,x2,y2,c=rule,w=1):
        elements.append(f'<path d="M{x} {y} L{x2} {y2}" fill="none" stroke="{c}" stroke-linecap="round" stroke-width="{w}"/>')
    text(35,43,'AEN    /    06',17,green,700)
    text(35,84,'经验在三个节点之间怎样流动？',27,ink,700)
    text(1144,82,'216 道新题   ×   3 个接收模型   ×   每题 4 条记录',18,sub,400,'end')
    line(35,109,1144,109)
    line(544,138,544,446)
    text(35,151,'实际展示次数',22,ink,650)
    text(35,189,'接收方 ↓',16,sub)
    text(509,150,'列为经验来源',16,sub,400,'end')
    flows=s['flow']
    counts=[[0]*3 for _ in range(3)]
    for path,n in flows['paths'].items():
        p=list(map(int,path.split('>')))
        counts[p[-1]][p[0]]+=n
    for i,name in enumerate(['2.5-14B','3-32B','3-8B']):
        text(214+i*118,189,name,17,sub,500,'middle')
        text(35,239+67*i,'Qwen'+name,16,ink,600)
        assert sum(counts[i])==864
        for j,v in enumerate(counts[i]):
            c=sub if i==j else green
            x=214+j*118
            y=233+67*i
            elements.append(f'<rect x="{x-54}" y="{y-29}" width="108" height="58" rx="8" fill="{c}" opacity="{.09 if i==j else .18}"/>')
            text(x,y+7,v,22,c,650,'middle')
    text(35,435,f"外部来源 {flows['foreign_slots']} 次，其中两跳转发 {flows['relay_slots']} 次",17,green,600)
    text(578,151,'三节点组的正确率差',22,ink,650)
    text(1144,150,'百分点  ·  配对 95% 区间',16,sub,400,'end')
    comparisons=[('mesh-local','相对本地记忆'),('mesh-pool','相对集中案例库'),('mesh-direct','相对单跳读取'),('mesh-random','相对随机选取')]
    contrasts=s['contrasts']
    extent=max(2,math.ceil(max(abs(contrasts[k][v]) for k,_ in comparisons for v in ['low','high'])))
    def pos(x):return round(861+265*x/extent,2)
    for j,(key,label) in enumerate(comparisons):
        y=193+j*67
        c=blue if j else green
        r=contrasts[key]
        text(578,y,label,17,ink,500)
        text(1144,y,f"{r['pp']:+.2f}   [{r['low']:+.2f}, {r['high']:+.2f}]",18,c,650,'end')
        y+=20
        line(pos(-extent),y,pos(extent),y)
        line(pos(0),y-10,pos(0),y+10,sub,1.4)
        line(pos(r['low']),y,pos(r['high']),y,c,4)
        elements.append(f'<circle cx="{pos(r["pp"])}" cy="{y}" r="6.5" fill="{c}" stroke="{bg}" stroke-width="2"/>')
    for n in (-extent,0,extent):text(pos(n),445,n,14,sub,400,'middle')
    line(35,465,1144,465)
    text(35,502,'SWE-bench 改编的组件定位任务   ·   六个仓库内按题重采样   ·   经验展示不等于采纳   ·   主比较不含 Sol',17,sub)
    elements.append('</g></svg>')
    return '\n'.join(elements)+'\n'

if __name__=='__main__':
    root=Path(sys.argv[1] if len(sys.argv)>1 else '.work/study06')
    out=Path(sys.argv[2] if len(sys.argv)>2 else 'assets')
    out.mkdir(exist_ok=True,parents=True)
    results=json.loads((root/'results.json').read_text(encoding='utf8'))
    for dark in [True,False]:
        path=out/('flow-06'+('-dark' if dark else '')+'.svg')
        path.write_text(render(results,dark),encoding='utf8',newline='\n')
