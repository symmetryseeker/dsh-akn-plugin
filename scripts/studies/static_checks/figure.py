"""Render observed candidate coverage separately from attainable policy outcomes."""
from pathlib import Path
from xml.etree import ElementTree
import json

HERE = Path(__file__).resolve().parent
b = json.loads((HERE/"frontier.json").read_bytes())["private"]["bounds"]
f = json.loads((HERE/"filtering.json").read_bytes())["refusal"]


def render(dark):
    bg,ink,muted,rule,blue,teal,amber,grey = (
        ("#0c1d2e","#eef7fe","#becfdd","#345066","#7eb9ff","#65deba","#ffd08c","#839aae")
        if dark else ("#f7fafc","#102b46","#425d74","#d5e0ea","#255c99","#087b67","#a9510c","#627c92"))
    lines = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 486" width="1080" height="486" role="img" aria-labelledby="title desc">',
             '<title id="title">哪一份候选能纠正本地错解？</title>',
             '<desc id="desc">每千次约有 69 次存在正确替代，约 50 次的正确解在原先两个候选之外。上限使用了评测标签。</desc>',
             f'<rect width="1080" height="486" fill="{bg}"/>',
             '<g font-family="Inter,Segoe UI,Microsoft YaHei,PingFang SC,sans-serif">']

    def text(x,y,msg,size=18,color=ink,weight=400,anchor="start"):
        lines.append(f'<text x="{x}" y="{y}" fill="{color}" font-size="{size}" font-weight="{weight}" text-anchor="{anchor}">{msg}</text>')

    def rect(x,y,w,h,color):
        lines.append(f'<rect x="{x:.2f}" y="{y}" width="{w:.2f}" height="{h}" fill="{color}"/>')

    text(36,46,"正确解在哪里？",29,ink,700)
    text(36,80,"LiveCodeBench   /   554 道评测题   /   16 个模型   /   每题每模型 10 份候选   /   按日期等权",18,muted)
    text(36,124,"每千次本地选解",20,ink,650)
    n = b["recoverable"]["ten"]
    x = 36
    for value,color in [(b["correctDefault"],blue),(n,teal),(b["noPass"],grey)]:
        rect(x,142,value*1.008-2,24,color)
        x += value*1.008
    for x,label,value,color in [(36,"私人策略已通过",b["correctDefault"],blue),
                                (384,"另有正确解",n,teal),(730,"十份全错",b["noPass"],grey)]:
        rect(x,190,12,12,color)
        text(x+21,203,f"{label}  {value:.2f}",19,color,650)
    rect(36,230,1008,1,rule)
    text(36,265,f"展开这 {n:.2f} 次纠错机会",20,ink,650)
    x = 36
    for value,color in zip(b["added"],(teal,blue,amber)):
        rect(x,282,1008*value/n-2,25,color)
        x += 1008*value/n
    for x,label,value,color in zip((36,384,730),("共享规则已经纠正","原两解内还能纠正","必须看其余候选"),b["added"],(teal,blue,amber)):
        rect(x,332,12,12,color)
        text(x+21,345,f"{label}  {value:.2f}",19,color,650)
    text(36,388,f"{100*b['added'][2]/n:.1f}% 的纠错机会需要查看原两解之外的候选。",21,ink,650)
    text(36,427,"第二条只展示可纠正的部分。上限由测试结果反推，未扣除退步与成本。",17,muted)
    text(36,456,f"改用固定结构中心作为起点时，十解静态规则只拒绝了 {100*f['recoverableBad']:.2f}% 有正确替代的默认错解。",17,muted)
    svg = "\n".join(lines+["</g>","</svg>",""])
    ElementTree.fromstring(svg)
    (HERE.parents[2]/"assets"/("checks-37"+("-dark" if dark else "")+".svg")).write_text(
        svg,encoding="utf8",newline="\n")


for dark in (False,True):
    render(dark)
