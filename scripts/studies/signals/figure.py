"""Signed task-level gains for the single shifted peer scenario. Score order is for display only."""
from pathlib import Path
import json
from xml.etree import ElementTree
from xml.sax.saxutils import escape

ROOT=Path(__file__).resolve().parent
DATA=json.loads((ROOT/"results.json").read_bytes())


def make(dark):
    bg,ink,mid,rule,teal,red,blue,box=(
        ("#0b1e31","#f6faff","#c2d2df","#375069","#66e3c7","#ffa792","#9ccaff","#142e43")
        if dark else
        ("#f8fafc","#102e48","#4a6379","#cbdce8","#007967","#b34634","#225a96","#e7f0f7"))
    out=['<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="820" viewBox="0 0 1080 820" role="img" aria-labelledby="t d">',
         '<title id="t">有一个同伴系统性错标时，按来源筛选能否迁移？</title>',
         '<desc id="d">筛选相对等量随机平均每千题效用增加 37.12。十个数据集超过十单位的门槛，未达到预先要求的十二个。</desc>',
         f'<rect width="1080" height="820" fill="{bg}"/>',
         '<g font-family="Inter,Segoe UI,Microsoft YaHei,PingFang SC,sans-serif">']

    def label(x,y,s,size=17,color=ink,bold=450,anchor="start"):
        out.append(f'<text x="{x}" y="{y}" fill="{color}" font-weight="{bold}" font-size="{size}" text-anchor="{anchor}">{escape(s)}</text>')

    def line(x,y,x1,y1,col=rule,w=1,dash="none"):
        out.append(f'<path d="M{x} {y}L{x1} {y1}" stroke="{col}" stroke-width="{w}" stroke-dasharray="{dash}"/>')

    def number(v):
        return f"{v:+.1f}".replace("-","−") if abs(v)>.05 else "0.0"

    def scale(x):
        return round(398+2.06*x,2)

    primary=DATA["tests"]["shifted.GM"]
    label(30,46,f'来源复核在 {primary["over10"]} / 16 套新任务上超过实用门槛',29,ink,700)
    label(1048,45,"AEN   /   45",18,teal,700,"end")
    label(31,82,"UCR 时序分类   ·   三个同伴中一个系统性错标   ·   复核策略直接替换各对照的每千题净效用",18,mid)
    label(31,123,"数据集",17,mid,650)
    label(495,123,"相对等量随机保留",17,ink,650,"middle")
    label(730,123,"主比较",17,mid,650,"end")
    label(878,123,"相对私有",17,mid,650,"end")
    label(1046,123,"相对得分前二",17,mid,650,"end")
    line(31,136,1048,136)
    for x in (-40,0,50,100):
        line(scale(x),146,scale(x),649,mid if x==0 else rule,1.4 if x==0 else 1)
        label(scale(x),671,str(x).replace("-","−"),15,mid,500,"middle")
    line(scale(10),146,scale(10),649,blue,2,"4 4")
    rows=sorted(DATA["tasks"].items(),key=lambda t:-t[1]["shifted"]["GM_V"])
    for j,(name,row) in enumerate(rows):
        y=162+31.4*j
        v=row["shifted"]["GM_V"]
        color=teal if v>10 else (red if v<0 else mid)
        label(31,y+5,name,16,ink,500)
        line(scale(0),y,scale(v),y,color,3)
        out.append(f'<circle cx="{scale(v)}" cy="{y}" r="5" fill="{color}"/>')
        label(730,y+5,number(v),18,color,650,"end")
        for x,key in [(878,"GP_V"),(1046,"GT_V")]:
            label(x,y+5,number(row["shifted"][key]),17,ink,500,"end")
    out.append(f'<rect x="26" y="687" width="1028" height="48" rx="6" fill="{box}"/>')
    label(38,718,"十六库等权均值",19,ink,650)
    label(316,718,"蓝色虚线为预设门槛 +10",17,blue,500)
    for x,key in [(730,"GM_V"),(878,"GP_V"),(1046,"GT_V")]:
        label(x,718,number(DATA["overall"]["shifted"][key]),20,ink,700,"end")
    label(32,767,f'主检验要求至少 12 / 16 库超过 +10。本次单侧 p = {primary["p"]:.3f}，未通过。',18,ink,650)
    lo,hi=primary["interval"]
    label(32,797,f'主比较均值的 95% 重抽区间为 [{lo:+.2f}, {hi:+.2f}]。区间描述均值，主检验衡量超过门槛的任务比例。',17,mid)
    out.append('</g></svg>')
    src="\n".join(out)+"\n"
    ElementTree.fromstring(src)
    path=ROOT.parents[2]/"assets"/("signals-45-dark.svg" if dark else "signals-45.svg")
    path.write_text(src,encoding="utf8",newline="\n")


if __name__=="__main__":
    make(False)
    make(True)
