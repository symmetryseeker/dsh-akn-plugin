"""Render the frozen per-agent accuracy table. Run after analyse.py."""
from xml.sax.saxutils import escape
from xml.etree import ElementTree
import json
from pathlib import Path
folder=Path(__file__).resolve().parent
stats=json.loads((folder/'evidence/results.json').read_text())
def render(dark):
    bg,ink,sub,line,good,bad,positive,negative,quiet=(
        ('#101e2b','#eff5fa','#b3c6d6','#334c60','#80dec0','#ffb7aa','#153b37','#492c31','#233748')
        if dark else
        ('#f8fbfd','#102d43','#465e73','#d2e1ea','#006955','#a33723','#dff5ee','#fceae6','#e9f0f4'))
    svg=['<svg xmlns="http://www.w3.org/2000/svg" width="1190" height="592" viewBox="0 0 1190 592" role="img" aria-labelledby="title desc">',
         '<title id="title">不同 Agent 与模型组合接入经验和同题协作后的准确率</title>',
         '<desc id="desc">ARC-Challenge 和 OpenBookQA 测试子集。颜色相对自身经验。投票、协作与历史经验单独比较。</desc>',
         f'<rect width="1190" height="592" rx="18" fill="{bg}"/>',
         '<g font-family="Segoe UI,Arial,Microsoft YaHei,PingFang SC,sans-serif" style="font-variant-numeric:tabular-nums">']
    def text(x,y,s,size=18,c=ink,w=400,a='middle'):
        svg.append(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{w}" fill="{c}" text-anchor="{a}">{escape(str(s))}</text>')
    def rect(x,y,width,height,c,r=0):
        svg.append(f'<rect x="{x}" y="{y}" width="{width}" height="{height}" rx="{r}" fill="{c}"/>')
    text(34,39,'AEN    /    10',17,good,700,'start')
    text(34,83,'借鉴经验与同题协作，分别带来多少改善？',27,ink,700,'start')
    text(1154,82,'ARC-Challenge  +  OpenBookQA   ·   各 128 题',17,sub,500,'end')
    rect(34,105,1122,1,line)
    text(34,153,'宿主与模型',18,sub,600,'start')
    text(563,138,'单节点作答',17,sub,600)
    text(1015,138,'共享同题判断',17,sub,600)
    rect(290,152,554,1,line)
    rect(884,152,272,1,line)
    positions=[351,492,633,774,947,1088]
    for x,s in zip(positions,['无经验','仅自身','仅同伴','历史治理','普通投票','治理协作']):
        text(x,182,s,18,ink,600)
    for i,(name,s) in enumerate([('DSH','Qwen2.5-14B'),('Claude Code','Qwen3-8B'),('Codex CLI','Qwen3-32B'),('Codex CLI','GPT-6.2-Sol'),('合计','1,024 个位置')]):
        y=228+59*i
        d=stats['nodes'][str(i)] if i<4 else stats['all']
        text(34,y-5,name,19,ink,650,'start')
        text(34,y+16,s,15,sub,400,'start')
        for x,k in zip(positions,['none','self','peer','governed','vote','team']):
            v=d[k]
            pct=100*v['correct']/v['n']
            delta=v['net'] if k not in ['none','self'] else 0
            if k!='none':rect(x-64,y-24,128,44,positive if delta>0 else negative if delta<0 else quiet,6)
            text(x,y+5,f'{pct:.2f}%',20,good if delta>0 else bad if delta<0 else ink,650 if i==4 or k in ['team','governed'] else 400)
    rect(34,505,1122,1,line)
    text(34,540,'绿色和红色分别表示高于、低于仅自身经验的准确率。灰色为基准或持平。所有无效答复均计错。',17,sub,400,'start')
    text(34,568,'历史治理只参考训练和验证记录。右两列额外使用四个节点对同一道题的独立回答。',17,sub,400,'start')
    out='\n'.join(svg+['</g></svg>',''])
    ElementTree.fromstring(out)
    return out
for suffix in ['','-dark']:
    (folder.parents[2]/'assets'/('science-10'+suffix+'.svg')).write_bytes(render(bool(suffix)).encode())
