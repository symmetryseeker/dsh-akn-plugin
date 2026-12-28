"""Render light and dark breadth matrices directly from the scored panel."""
from pathlib import Path
import json
from xml.etree import ElementTree as ET
from xml.sax.saxutils import escape

HERE=Path(__file__).resolve().parent
report=json.loads((HERE/"summary.json").read_bytes())
names={"news":"AG News","emotion":"Emotion","intent":"MASSIVE 意图","domain":"MTOP 领域",
       "tweet":"Tweet 情感","counter":"Amazon 反事实","subjectivity":"SUBJ 主观性","forum":"20 Newsgroups"}
models=["MiniLM","BGE","E5","TF-IDF"]


def draw(dark):
    bg,ink,muted,grid,good,bad,tints=(
        ("#0b1e31","#eef7ff","#b8cbdd","#334b62","#92ecd8","#ffc4b6",
         ["#482d36","#142e3f","#14404b","#125453","#14655d"])
        if dark else
        ("#f8fafc","#112e45","#466078","#cddde6","#005b50","#9d3422",
         ["#ffe2d8","#e8f4f3","#ccede6","#9de0ce","#69ceba"]))
    out=['<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="646" viewBox="0 0 1080 646" role="img" aria-labelledby="title desc">',
         '<title id="title">共享复核历史后，每千题净效用的变化</title>',
         '<desc id="desc">八套英文少样本分类任务，四种接收者。所有组合准确率上升，TF-IDF 在 Emotion 和 Tweet 上净效用下降。</desc>',
         f'<rect width="1080" height="646" fill="{bg}"/>',
         '<g font-family="Inter,Segoe UI,Microsoft YaHei,PingFang SC,sans-serif">']
    def text(x,y,s,size=18,color=ink,w=450,a="start"):
        out.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{color}" font-weight="{w}" text-anchor="{a}">{escape(s)}</text>')

    def line(y):
        out.append(f'<path d="M32 {y}H1048" stroke="{grid}"/>')

    def signed(v):
        return f"{v:+.1f}".replace("-","−")

    p=report["primary"]
    a=report["overall"]
    text(32,47,f'共享已复核历史后，{p["positiveCells"]} / 32 个组合获得正净收益',29,ink,700)
    text(1046,46,"AEN   /   43",18,good,700,"end")
    text(33,84,'八套英文少样本分类任务  ·  每个接收者可用的复核记录增至原来的 4 倍  ·  每格为四次分配的均值',18,muted)
    centers=[277,413,549,685]
    text(33,132,'数据集',17,muted,600)
    for x,label in zip(centers,models):
        text(x,132,label,18,muted,600,"middle")
    text(842,132,"平均净效用",17,muted,600,"middle")
    text(1046,132,"准确率变化",17,muted,600,"end")
    line(147)
    for j,(code,t) in enumerate(report["tasks"].items()):
        y=179+44*j
        text(33,y,names[code],18,ink,550)
        for x,r in zip(centers,report["cells"][code].values()):
            v=r["SP_V"]
            tint=tints[sum(v>=b for b in [0,30,60,100])]
            out.append(f'<rect x="{x-65}" y="{y-25}" width="130" height="38" rx="5" fill="{tint}"/>')
            text(x,y,signed(v),20,good if v>0 else bad,650,"middle")
        text(842,y,signed(t["SP_V"]),20,ink,650,"middle")
        text(1046,y,f'+{t["SP_deltaPP"]:.2f} pp',18,ink,500,"end")
    line(513)
    text(33,546,"八库等权",19,ink,700)
    for x,r in zip(centers,report["receivers"].values()):
        text(x,546,signed(r["SP_V"]),20,good,700,"middle")
    text(842,546,signed(a["SP_V"]),21,good,700,"middle")
    text(1046,546,f'+{a["SP_deltaPP"]:.2f} pp',19,good,700,"end")
    line(566)
    text(33,596,"每千题净效用  =  纠正数  −  1.5 × 退步数  −  0.01 × 改判数  −  1      ·      pp 表示百分点",17,muted)
    text(33,626,"绿色为正，橙色为负。各格只表示效应大小。用同一批记录集中计算可得到完全相同的预测。",17,muted)
    out.append('</g></svg>')
    src="\n".join(out)+"\n"
    ET.fromstring(src)
    file=HERE.parents[2]/"assets"/("breadth-43-dark.svg" if dark else "breadth-43.svg")
    file.write_text(src,encoding="utf8",newline="\n")


if __name__=="__main__":
    draw(False)
    draw(True)
