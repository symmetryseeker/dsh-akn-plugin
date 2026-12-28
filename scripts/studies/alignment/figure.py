"""Plot the locked cross-domain summaries as stand-alone SVGs."""
from pathlib import Path
import json
from xml.etree import ElementTree

HERE = Path(__file__).resolve().parent
DATA = json.loads((HERE/"summary.json").read_bytes())["scores"]["ood_test"]


def plot(dark):
    bg,ink,muted,grid,main,tail = (("#0d1d2e","#eff6ff","#b4c7d8","#354c63","#79bdfa","#69dfc1")
                                   if dark else
                                   ("#f7fafd","#132f49","#445e76","#cedde8","#27598c","#00745d"))
    items = ['<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="514" viewBox="0 0 1080 514" role="img" aria-labelledby="t desc">',
             '<title id="t">同一批历史，同步或错开</title>',
             '<desc id="desc">同步与错开的平均效用完全相同。错开的低分尾部更高，两者仍低于固定最强模型。</desc>',
             f'<rect width="1080" height="514" fill="{bg}"/>',
             '<g font-family="Inter,Segoe UI,Microsoft YaHei,PingFang SC,sans-serif">']

    def label(x,y,s,size=17,color=ink,weight=400,anchor="start"):
        items.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{color}" font-weight="{weight}" text-anchor="{anchor}">{s}</text>')

    def bar(x,y,w,h,c):
        items.append(f'<rect x="{x}" y="{y}" width="{w:.2f}" height="{h}" fill="{c}"/>')

    label(40,48,"同一组历史，错开使用能减少共同失误吗？",29,ink,700)
    label(40,83,"PACE 跨任务回放   /   1,421 道题   /   五个模型   /   每 1,000 个接收位置的效用",18,muted)
    for x,c,s in [(237,main,"平均效用"),(657,tail,"最差 5% 的平均效用")]:
        label(x,132,s,21,c,700)
        for v in (0,100,200,300):
            bar(x+v,148,1,270,grid)
            label(x+v,442,v,15,muted,400,"middle")
    for r,(m,name) in enumerate([("A","各方向分别抽"),("B","双向对齐"),("C","全网同步"),("D","接收者错开"),("rates","按 14 题均分选"),("strong","固定历史最强")]):
        y=161+r*44
        label(40,y+17,name,18,ink,700 if m in "CD" else 400)
        for x,c,key in [(237,main,"mean"),(657,tail,"tail")]:
            v=DATA["results"][m][key]
            assert 0 <= v <= 300
            bar(x,y,v,19,c)
            label(x+v+10,y+16,f"{v:.2f}",17,c,600)
    bar(40,460,1000,1,grid)
    label(40,491,"每块取 500 次中效用最低的 25 次，再平均 10 块。固定最强用全量历史，其余策略每个方向只看 14 题。",17,muted)
    svg="\n".join(items+["</g>","</svg>",""])
    ElementTree.fromstring(svg)
    name="alignment-32"+("-dark" if dark else "")+".svg"
    (HERE.parents[2]/"assets"/name).write_text(svg,encoding="utf-8",newline="\n")


for theme in (False,True):
    plot(theme)
