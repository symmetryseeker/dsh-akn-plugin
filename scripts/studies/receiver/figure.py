"""Regenerate the two registered contrasts and post-hoc split check."""
from pathlib import Path
from xml.sax.saxutils import escape
from xml.etree import ElementTree
import json

HERE=Path(__file__).resolve().parent
main=json.loads((HERE/'summary.json').read_bytes())['results']
extra=json.loads((HERE/'robustness.json').read_bytes())['summary']
def fmt(x,places=2):
    return f'{x:+.{places}f}'.replace('-','−')

def draw(dark):
    bg,fg,dim,grid,soft,pos,neg=(
        ('#0d1d2b','#edf6ff','#bed1e1','#3a5263','#172f40','#62e0ba','#ff9b83') if dark else
        ('#f7fafd','#102e47','#496379','#d4e0e9','#e9f0f6','#007257','#b13b26'))
    svg=['<svg xmlns="http://www.w3.org/2000/svg" width="1140" height="572" viewBox="0 0 1140 572" role="img" aria-labelledby="t d">',
         '<title id="t">接收方验收有收益，按仓库历史选邻未超过随机</title>',
         '<desc id="d">在 SWE-bench Verified 执行记录中，验收对本地的四向净增合计 40.01 分，历史选邻对相同验收的随机同伴合计少 3.17 分。</desc>',
         f'<rect width="1140" height="572" fill="{bg}" rx="20"/>',
         '<g font-family="Segoe UI,Arial,Microsoft YaHei,PingFang SC,sans-serif" style="font-variant-numeric:tabular-nums">']
    def label(x,y,text,size=18,c=fg,w=400,a='start'):
        svg.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{c}" font-weight="{w}" text-anchor="{a}">{escape(str(text))}</text>')
    def box(x,y,w,h,c,rx=0):
        svg.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{c}" rx="{rx}"/>')
    label(32,49,'验收能减少误改，历史能帮我们选对同伴吗？',30,fg,700)
    label(33,85,'SWE-bench Verified  /  500 个问题  /  4 份公开提交的执行记录回放  /  两项比较共用同一批题',18,dim)
    box(23,110,1094,73,soft,10)
    label(41,141,'本地接收方',19,fg,650)
    label(41,168,'宿主与模型',16,dim)
    label(423,141,'25   验收 − 仅本地',19,fg,650)
    label(423,168,'同模型跨宿主  ·  500 题',16,dim)
    label(759,141,'26   历史选邻 − 随机同伴',19,fg,650)
    label(759,168,'相同验收  ·  100 题历史，400 题评测',16,dim)
    names=[('MQ','mini-SWE-agent','Qwen3-Coder'),('OQ','OpenHands','Qwen3-Coder'),
           ('MC','mini-SWE-agent','Sonnet 4'),('OC','OpenHands','Sonnet 4')]
    for i,(n,agent,model) in enumerate(names):
        y=216+i*50
        label(42,y+6,agent,18,fg,600)
        label(224,y+6,model,18,dim)
        if i<3:box(34,y+25,1071,1,grid)
        for k,zero,scale,at in [('25',426,7.4,711),('26',925,53,1089)]:
            val=main[k]['effects'][n]
            color=pos if val>0 else neg
            end=zero+val*scale
            box(min(zero,end),y-7,abs(zero-end),14,color,3)
            label(at,y+6,fmt(val,3 if k=='25' else 2),18,color,650,'end')
    for zero in (426,925):box(zero,189,1,199,dim)
    box(22,398,1096,56,soft,9)
    label(42,434,'四个接收方向合计净差',20,fg,650)
    for k,x in [('25',711),('26',1089)]:
        delta=main[k]['delta']
        label(x,435,fmt(delta),26,pos if delta>0 else neg,700,'end')
    label(32,490,'事后更换 40 次测试拆分，验收通过全部门槛 '+str(extra['pass25'])+' 次，历史选邻通过 '+str(extra['pass26'])+' 次。',19,fg,600)
    label(32,525,'每次纠正得 1 分，新增错误扣 1.5 分。每次查询、每项检查分别假设扣 0.01 和 0.001 分。两列刻度不同。',16,dim)
    label(32,552,'分数来自留出测试。四个方向的结果相关，不能当作独立问题或官方榜单成绩。',16,dim)
    raw='\n'.join(svg+['</g></svg>','']).encode()
    ElementTree.fromstring(raw)
    return raw

for theme in ('','-dark'):
    (HERE.parents[2]/'assets'/('receiver-25-26'+theme+'.svg')).write_bytes(draw(bool(theme)))
