"""Render the fixed replay and exploratory failure model from their checked summaries."""
import json
from pathlib import Path
from xml.sax.saxutils import escape
from xml.etree.ElementTree import fromstring

here=Path(__file__).resolve().parent
experiment=json.loads((here/'results.json').read_bytes())['scenarios'][2]
s=experiment['stats']
grid=json.loads((here/'availability.json').read_bytes())['grid']
def draw(dark):
    bg,ink,sub,line,blue,green,orange,dim=(
        ('#101f2d','#f0f6fd','#b9ccdd','#324a60','#95c7ff','#66dec2','#ffae97','#99b0c4')
        if dark else
        ('#f8fbfd','#142d44','#475f76','#d8e4ec','#205a9d','#007459','#a23d27','#7799b5'))
    xml=['<svg xmlns="http://www.w3.org/2000/svg" width="1180" height="608" viewBox="0 0 1180 608" role="img" aria-labelledby="t d">',
         '<title id="t">两跳转发怎样避免重复证据</title>',
         '<desc id="d">左侧是 3080 道 BANKING77 题的离线重放，右侧是独立链路故障下的理论分界。</desc>',
         f'<rect width="1180" height="608" rx="22" fill="{bg}"/>',
         '<g font-family="Segoe UI,Arial,Microsoft YaHei,PingFang SC,sans-serif" style="font-variant-numeric:tabular-nums">']
    def label(x,y,value,size=18,c=ink,w=400,anchor='start'):
        xml.append(f'<text x="{x}" y="{y}" fill="{c}" font-size="{size}" font-weight="{w}" text-anchor="{anchor}">{escape(str(value))}</text>')
    def rule(x,y,u,v,c=line,w=1):
        xml.append(f'<path d="M{x},{y} L{u},{v}" stroke="{c}" stroke-width="{w}" fill="none"/>')
    label(34,38,'AEN   /   14      ·      BANKING77',17,green,700)
    label(34,84,'两条路径带回同一条经验，该算几票？',30,ink,700)
    label(1144,82,'3,080 条请求   ·   40 组错标排列   ·   离线重放',17,sub,450,'end')
    rule(34,111,1146,111)
    label(34,154,'相同消息预算下的准确率',22,ink,650)
    label(34,187,'历史错标约 15%，中途向撤回组发送完整通知',16,sub)
    rule(605,139,605,493)
    for i,(name,k,c) in enumerate([('两跳 · 逐副本计权','relay',orange),('两跳 · 来源去重','unique',blue),
                                     ('两跳 · 去重和撤回','withdraw',green),('直连 · 同样撤回','directWithdraw',ink),
                                     ('两跳 · 分取两条并撤回','directWithdraw',ink)]):
        y=239+53*i
        v=100*s[k]['correct']/3080
        label(34,y,name,17,c,550)
        rule(235,y-6,460,y-6,line,12)
        rule(235,y-6,235+225*v/100,y-6,c,12)
        label(571,y,f'{v:.2f}%',19,c,650,'end')
    label(641,154,'什么条件下绕行更有利？',22,ink,650)
    label(641,187,'独立故障模型，曲线上方的目标直连链路更脆弱',16,sub)
    x=lambda p:700+p*1350
    y=lambda q:442-q*344
    for t in (0,.2,.4,.6):
        rule(x(0),y(t),x(.3),y(t))
        label(686,y(t)+5,f'{t:.0%}',15,sub,400,'end')
    for t in (0,.1,.2,.3):
        label(x(t),467,f'{t:.0%}',15,sub,400,'middle')
    label(642,218,'目标直连故障率',15,sub)
    label(1105,494,'普通链路故障率',15,sub,400,'end')
    for a,b in zip(grid,grid[1:]):
        rule(x(a['p']),y(a['threshold']),x(b['p']),y(b['threshold']),green,3)
    for r in grid:
        px,py=x(r['p']),y(r['threshold'])
        xml.append(f'<circle cx="{px}" cy="{py}" r="5" fill="{green}"/>')
        if r['p']>0:label(px-2,py-13,f"{r['threshold']:.1%}",15,green,650,'middle')
    label(749,293,'绕行占优',17,green,650)
    label(992,414,'直连占优',17,blue,650)
    rule(34,511,1146,511)
    label(34,548,'先去重，再让两条路径分别取第一、第二名。链路畅通时，分取两条与同等反馈的直连逐题一致。',19,ink,600)
    label(34,581,'右图为给定参数下的期望准确率分界，点间连线仅作引导。未测量真实网络时延或模型调用。',16,sub)
    raw='\n'.join(xml+['</g></svg>',''])
    fromstring(raw)
    return raw.encode()
for suffix in ('','-dark'):
    (here.parents[2]/'assets'/('lineage-14'+suffix+'.svg')).write_bytes(draw(bool(suffix)))
