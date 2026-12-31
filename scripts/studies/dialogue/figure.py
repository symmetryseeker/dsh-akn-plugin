"""Two README views from the published development records, with no dialogue text."""
import csv
import json
from pathlib import Path
from xml.etree import ElementTree as ET

root = Path(__file__).resolve().parent
result = json.loads((root/"bounds.json").read_text(encoding="utf8"))
count = result["bounds"]["counts"]
n = count["pools"]
sizes = json.loads((root/"inputs.json").read_text(encoding="utf8"))["splits"]["screen"]["sizes"]
with (root/"screen.csv").open(encoding="utf8", newline="") as f:
    rows = list(csv.DictReader(f))
eligible = [r for r in rows if r["passed"] == "0" and r["changed"] == "1"]
fail = count["pullFailures"]
covered = count["eligibleFailures"]
mass = 100*sum(1/sizes[int(r["pool"])] for r in eligible)/n
assert len(eligible) == covered and len(rows)==count["tasks"]
assert abs(mass/100-0.001-result["bounds"]["restricted"]["meanCeiling"]) < 1e-10
lo, hi = 0, 0.1
for _ in range(65):
    mid = (lo+hi)/2
    if sum((1+f*(mid-0.011)/1.515)**n for f in (1/32,1/16,1/8,1/4,1/2,3/4)) > 240:
        hi = mid
    else:
        lo = mid
assert mass < 1.1 < lo*100 < 3


def draw(dark):
    bg, ink, muted, line, fill, teal, blue, orange = (
        ("#101924","#f1f5fa","#b8c9db","#384a61","#405672","#5ddcc2","#83bcff","#ffce80")
        if dark else ("#f8fafc","#152940","#425973","#d0dbe7","#dfe7ef","#017a6c","#225da6","#9a5605"))
    title = f"{fail} 个意图判断错误中，提醒最多能覆盖 {covered} 个"
    out = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1120 403" role="img" aria-labelledby="t desc">',
           f'<title id="t">{title}</title>',
           f'<desc id="desc">按对话等权，可纠正份额至多 {mass:.3f}%，低于扣费后的 1.100% 门槛。</desc>',
           f'<rect width="1120" height="403" rx="16" fill="{bg}"/>',
           '<g font-family="Segoe UI, Microsoft YaHei, Noto Sans CJK SC, sans-serif" style="font-variant-numeric:tabular-nums">']

    def label(x,y,value,color=ink,size=17,w=400,end="start"):
        out.append(f'<text x="{x}" y="{y}" fill="{color}" font-size="{size}" font-weight="{w}" text-anchor="{end}">{value}</text>')

    def rect(x,y,width,h,color):
        out.append(f'<rect x="{x}" y="{y}" width="{width:.2f}" height="{h}" fill="{color}" rx="2"/>')

    label(34,38,"AEN   /   60       SCHEMA-GUIDED DIALOGUE",blue,16,700)
    label(1086,38,f'开发集检查    /    {n} 段对话    /    {len(rows):,} 个服务帧',muted,16,400,"end")
    label(34,83,title,ink,29,700)
    rect(34,108,1052,1,line)
    rect(522,139,1,176,line)
    label(34,152,"哪些错误有机会被纠正？",ink,21,700)
    label(34,190,f'能改变输入    {covered} 帧',teal,17,600)
    label(482,190,f'输入不变    {fail-covered} 帧',muted,17,600,"end")
    rect(34,208,448,27,fill)
    rect(34,208,448*covered/fail,27,teal)
    label(34,271,f'错误覆盖率上限    {100*covered/fail:.1f}%',teal,23,700)
    label(34,305,f'另有 {result["changedContexts"]-covered} 帧原本答对，替换历史会改变其输入。',muted,16)
    label(558,152,"把纠错机会按对话等权折算",ink,21,700)
    for i,(name,value,color) in enumerate([
        ("可纠正份额上限",mass,teal),("达到净收益门槛",1.1,blue),("通过检验至少需要",lo*100,orange)]):
        y = 195+49*i
        label(558,y,name,muted,16)
        rect(708,y-13,277,14,fill)
        rect(708,y-13,277*value/3,14,color)
        label(1084,y,f"{value:.3f}%",color,19,700,"end")
    rect(34,335,1052,1,line)
    label(34,375,"假设所有可覆盖错误都被纠正，且不产生新错误。检验所需份额为事后推导的必要条件。",muted,16)
    label(1086,375,"未运行提醒组评分",blue,16,600,"end")
    out.append("</g></svg>")
    raw = "\n".join(out)+"\n"
    ET.fromstring(raw)
    (root.parents[2]/"assets"/("dialogue-60-dark.svg" if dark else "dialogue-60.svg")).write_bytes(raw.encode())


draw(False)
draw(True)
