"""Generate the study 33 trade-off chart using only frozen summaries."""
import json
from pathlib import Path
from xml.etree import ElementTree

HERE = Path(__file__).resolve().parent
DATA = json.loads((HERE/"summary.json").read_bytes())["overall"]


def chart(dark):
    bg, ink, sub, faint, typical, worst, red = (
        ("#0c1d2e","#eef7fe","#bfd0dc","#344d63","#71bffc","#64e1c1","#ffab92")
        if dark else
        ("#f7fafc","#102b46","#465f76","#d5e0ea","#265c99","#00735c","#a83b26"))
    svg = ['<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="482" viewBox="0 0 1080 482" role="img" aria-labelledby="t d">',
           '<title id="t">错开反馈的收益和代价</title>',
           '<desc id="d">最近窗口错开后，最差相位的效用提高，推荐图中出现环。长期积累的错开策略在本次回放中没有环。</desc>',
           f'<rect width="1080" height="482" fill="{bg}"/>',
           '<g font-family="Inter,Segoe UI,Microsoft YaHei,PingFang SC,sans-serif">']

    def text(x,y,content,size=18,color=ink,bold=400,anchor="start"):
        svg.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{color}" font-weight="{bold}" text-anchor="{anchor}">{content}</text>')

    def line(x,y,w,h,color):
        svg.append(f'<rect x="{x}" y="{y}" width="{w:.2f}" height="{h}" fill="{color}"/>')

    text(38,48,"错开反馈能缓解最差情形，但可能让节点互相转交",28,ink,700)
    text(38,83,"LiveBench 存档回放   /   41 个模型   /   808 道评测题   /   反馈延迟 1 至 5 期",18,sub)
    for x,s,c in ((245,"平均效用",typical),(602,"最差相位效用",worst)):
        text(x,128,s,20,c,700)
        for n in (0,50,100,150):
            line(x+1.75*n,145,1,242,faint)
            text(x+1.75*n,407,n,15,sub,400,"middle")
    text(1041,128,"含环比例",19,ink,700,"end")
    for k,(m,s) in enumerate((("recent1_sync","近期 · 同步"),("recent1_stagger","近期 · 错开"),
                              ("recent1_repair","近期 · 错开后修复"),("long1_sync","长期 · 同步"),
                              ("long1_stagger","长期 · 错开"),("category","按类别固定选强者"))):
        row = DATA[m]
        y = 155+k*40
        text(38,y+16,s,18,ink,700 if k==1 else 400)
        for x,key,c in ((245,"V",typical),(602,"worst",worst)):
            width = 1.75*row[key]
            assert 0 <= width <= 263
            line(x,y,width,18,c)
            text(x+width+9,y+15,f'{row[key]:.2f}',17,c,600)
        text(1041,y+15,f'{row["cycle"]:.2%}',17,red if row["cycle"] else sub,600,"end")
    line(38,426,1003,1,faint)
    text(38,457,"每千个接收位置的效用。逐期取五种反馈时钟下的最低效用后加权平均。含环比例按推荐图计。",16,sub)
    content = "\n".join(svg+["</g>","</svg>",""])
    ElementTree.fromstring(content)
    name = "clocks-33"+("-dark" if dark else "")+".svg"
    (HERE.parents[2]/"assets"/name).write_text(content,encoding="utf-8",newline="\n")


for theme in (False,True):
    chart(theme)
