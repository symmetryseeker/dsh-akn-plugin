"""Comparison of precommitted arms, with explicit uncertainty and scope."""
from pathlib import Path
from xml.etree import ElementTree
import json

HERE = Path(__file__).resolve().parent
REPORT = json.loads((HERE/"summary.json").read_bytes())
CARDS = json.loads((HERE/"messages.json").read_bytes())["cards"]


def draw(dark):
    bg,ink,muted,grid,blue,teal,panel = (
        ("#0b1e31","#f0f7ff","#bfd2e2","#364e66","#86c4ff","#67e2c9","#132d43")
        if dark else ("#f8fafc","#12304b","#475f76","#cbd8e3","#275691","#007662","#e9f1f6"))
    out = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 504" width="1080" height="504" role="img" aria-labelledby="t d">',
           '<title id="t">同族经验复用与跨任务迁移</title>',
           '<desc id="d">同族新题正确率提高 3.95 个百分点，官方评测区提高 0.5 个百分点，后者未达到显著性。</desc>',
           f'<rect width="1080" height="504" fill="{bg}"/>',
           '<g font-family="Inter,Segoe UI,Microsoft YaHei,PingFang SC,sans-serif">']

    def text(x,y,label,size=17,color=ink,bold=400,anchor="start"):
        out.append(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{bold}" fill="{color}" text-anchor="{anchor}">{label}</text>')

    def line(x,y,a,b,color=grid,width=1):
        out.append(f'<path d="M{x:.2f},{y}L{a:.2f},{b}" stroke="{color}" stroke-width="{width}"/>')

    def coord(v):
        return 550+5.4*v

    text(34,49,"同族新题上共享有效，跨任务收益仍待验证",28,ink,700)
    text(34,85,"四个符号求解节点    /    每题最多尝试 8 条规则    /    本题全部示例通过后才采用",18,muted)
    text(34,134,"评测范围",17,muted,600)
    text(256,134,"私人 → 共享正确率",17,muted,600)
    text(665,134,"每千次净效用差及 95% 区间",17,muted,600,"middle")
    text(945,134,"净效用差",17,muted,600,"end")
    text(1042,134,"校正 p",17,muted,600,"end")
    line(34,150,1044,150)
    for j in (-10,0,10,20,30,40,50):
        line(coord(j),164,coord(j),316,grid if j else muted,1 if j else 2)
        text(coord(j),341,str(j),16,muted,400,"middle")
    for y,phase,heading,sub,color in [
        (196,"repeat","同族新样例","RE-ARC · 400 族",teal),
        (280,"transfer","不同任务","ARC-AGI-1 · 400 题",blue)]:
        a = REPORT[phase]
        score = a["arms"]
        v = a["pairs"]["S8-P8"]["V"]
        l,h = a["primary"]["interval95"]
        p = a["primary"]["holm"]
        text(34,y,heading,21,ink,650)
        text(34,y+26,sub,16,muted)
        text(256,y+10,f'{score["P8"]["accuracy"]:.2f}% → {score["S8"]["accuracy"]:.2f}%',20,color,650)
        line(coord(l),y+4,coord(h),y+4,color,4)
        for value in (l,h):
            line(coord(value),y-4,coord(value),y+12,color,2)
        out.append(f'<circle cx="{coord(v):.2f}" cy="{y+4}" r="8" fill="{color}" stroke="{bg}" stroke-width="2"/>')
        text(945,y+11,f"{v:+.2f}",21,color,700,"end")
        text(1042,y+11,"&lt;0.001" if p<.001 else f"{p:.3f}",18,ink,600,"end")
    out.append(f'<rect x="34" y="365" width="1010" height="60" rx="8" fill="{panel}"/>')
    text(51,402,f'同族改善集中于有复核记录的 {sum(c[-1] for c in CARDS)} 个任务族。其余 372 族的平均正确率没有提高。',20,ink,600)
    text(34,458,"区间按族或题重抽，未校正。p 值来自两项计费净效用检验，经 Holm 校正。",16,muted)
    text(34,483,"程序化生成样例与官方公开评测题分开统计。费用为假设的效用单位。",16,muted)
    svg = "\n".join(out+["</g>","</svg>",""])
    ElementTree.fromstring(svg)
    (HERE.parents[2]/"assets"/("grids-40"+("-dark" if dark else "")+".svg")).write_text(
        svg,encoding="utf8",newline="\n")


for dark in (False,True):
    draw(dark)
