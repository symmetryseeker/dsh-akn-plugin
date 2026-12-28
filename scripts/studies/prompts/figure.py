"""Render the planned comparisons and the post-hoc diagnostic on a common scale."""
import json
from pathlib import Path
from xml.etree import ElementTree

HERE = Path(__file__).resolve().parent
main, post = [json.loads((HERE/(key+".json")).read_bytes()) for key in ("summary","sources")]


def draw(dark):
    bg, ink, muted, grid, blue, gold = (
        ("#0c1d2e","#eef7fe","#bfd0dc","#344d63","#71bffc","#ffca82") if dark else
        ("#f7fafc","#102b46","#465f76","#d5e0ea","#265c99","#995300"))
    out = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 474" width="1080" height="474" role="img" aria-labelledby="t d">',
           '<title id="t">经验来自哪里，会改变模板选择的结果</title>',
           '<desc id="d">两项跨模型比较没有显著提升。探索性分析显示同模型历史提高了准确率，但四组净效用都小于零。</desc>',
           f'<rect width="1080" height="474" fill="{bg}"/>',
           '<g font-family="Inter,Segoe UI,Microsoft YaHei,PingFang SC,sans-serif">']

    def txt(x,y,msg,size=18,color=ink,weight=400,anchor="start"):
        out.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{color}" text-anchor="{anchor}" font-weight="{weight}">{msg}</text>')

    def line(x,y,a,b,color=grid,width=1):
        out.append(f'<path d="M{x:.2f} {y} L{a:.2f} {b}" stroke="{color}" stroke-width="{width}"/>')

    def x(v):
        return 440+600*v

    txt(34,45,"同模型历史能改善模板选择，跨模型共享未见提升",28,ink,700)
    txt(34,79,"PromptEval · MMLU    /    45 个检验学科    /    15 个接收模型    /    100 种模板",18,muted)
    txt(34,120,"比较组减对照组",17,muted,600)
    txt(530,120,"准确率差及 95% 区间（百分点）",17,muted,600,"middle")
    txt(860,120,"准确率差",17,muted,600,"end")
    txt(1040,120,"每千位置净效用",17,muted,600,"end")
    line(34,134,1042,134)
    line(34,250,1042,250)
    for j in range(-2,6):
        v = j/10
        line(x(v),145,x(v),360,grid if j else muted,1 if j else 2)
        txt(x(v),387,f"{v:+.1f}" if j else "0",16,muted,400,"middle")
    for y,source,key,name,color in [
            (171,main,"H1","冷启动共享 − 仅本地",blue),
            (220,main,"H2","长期共享 − 私人策略",blue),
            (286,post,"same_local","同模型历史 − 仅本地",gold),
            (335,post,"same_cold","同模型历史 − 异构共享",gold)]:
        delta = source["overall"][key+"_delta_pp"]
        util = source["overall"][key+"_utility_per_1000"]
        a,b = source[key]["CI95_pp"]
        txt(34,y+6,name,20,color,600)
        line(x(a),y,x(b),y,color,4)
        for v in (a,b):
            line(x(v),y-8,x(v),y+8,color,2)
        out.append(f'<circle cx="{x(delta):.2f}" cy="{y}" r="8" fill="{color}" stroke="{bg}" stroke-width="2"/>')
        txt(860,y+7,f"{delta:+.3f}",21,color,700,"end")
        txt(1040,y+7,f"{util:+.2f}",21,ink,600,"end")
    txt(34,422,"蓝色为计分前固定的主比较，橙色为同一批学科上的探索性分析。区间按学科重抽，未作多重校正。",17,muted)
    txt(34,451,"每纠正一次计 +1，每退步一次计 −1.5，未扣通信成本。同模型副本来自存档模拟。",17,muted)
    svg = "\n".join(out+["</g>","</svg>",""])
    ElementTree.fromstring(svg)
    name = "prompts-35"+("-dark" if dark else "")+".svg"
    (HERE.parents[2]/"assets"/name).write_text(svg, encoding="utf8", newline="\n")


for theme in (False,True):
    draw(theme)
