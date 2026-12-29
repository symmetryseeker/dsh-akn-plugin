"""Render the two README views from the locked Boxoban results with no plotting dependencies."""
from pathlib import Path
from xml.etree import ElementTree
import json

here = Path(__file__).resolve().parent
data = json.loads((here / "heldout.json").read_text(encoding="utf8"))
r = data["report"]
c = r["counts"]
a, b = c["corrected"], c["regressed"]
same = c["delivered"] - a - b
assert same + a + b == 129 and c["silent"] + c["delivered"] == c["pairs"]
lo, hi = [1000*r["confidence"][key] for key in ("lower", "upper")]
value = 1000*r["observedNet"]["lower"]
fee = 1000*r["incrementalCost"]["lower"]
gross = 1000*r["gross"]["lower"]
gate = 1000*json.loads((here / "registration.json").read_text(encoding="utf8"))["design"]["minimumNet"]
assert lo < 0 < value < gate < hi < 15


def render(dark):
    bg, ink, muted, line, dim, blue, teal, red, amber = (
        ("#101924", "#f1f5fa", "#b8c9db", "#34465a", "#5f7185", "#8dbdff", "#58dabe", "#ff938c", "#ffcf7b")
        if dark else
        ("#f8fafc", "#152940", "#425973", "#d0dbe7", "#afc1d4", "#205fa6", "#037b67", "#be3935", "#945600"))
    title = "提前提醒相对按需检索，净收益未达标"
    desc = (f'{c["delivered"]} 次提醒中 {a} 题纠正，{b} 题退步。每千池净收益 {value:+.2f}，'
            f'95% 置信区间从 {lo:.2f} 到 {hi:+.2f}，下界未超过 {gate:+.0f}。')
    svg = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1120 414" role="img" aria-labelledby="title desc">',
           f'<title id="title">{title}</title><desc id="desc">{desc}</desc>',
           f'<rect width="1120" height="414" rx="16" fill="{bg}"/>',
           '<g font-family="Segoe UI, Microsoft YaHei, Noto Sans CJK SC, sans-serif" '
           'style="font-variant-numeric:tabular-nums">']

    def text(x, y, message, size=18, color=ink, bold=400, anchor="start"):
        svg.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{color}" '
                   f'font-weight="{bold}" text-anchor="{anchor}">{message}</text>')

    def stroke(x, y, u, v, color=line, w=1, dash="none"):
        svg.append(f'<line x1="{x}" y1="{y}" x2="{u}" y2="{v}" stroke="{color}" '
                   f'stroke-width="{w}" stroke-dasharray="{dash}"/>')

    def scale(z):
        return round(827 + z*16, 2)

    text(36, 39, 'AEN   /   59      BOXOBAN', 16, blue, 700)
    text(1082, 39, f'{c["pairs"]:,} 道测试题    /    {r["pools"]} 个墙体布局池    /    固定规划程序', 16, muted, 400, "end")
    text(36, 85, title, 30, ink, 700)
    stroke(36, 111, 1082, 111)
    stroke(544, 139, 544, 330)
    text(36, 157, f'{c["delivered"]} 次提醒改变了 {a+b} 道题的成败', 22, ink, 700)
    text(36, 190, f'另有 {c["silent"]} 道题保持静默，仍可按需检索', 17, muted)
    for j, color in enumerate([dim]*same + [teal]*a + [red]*b):
        x, y = 36 + 11*(j % 43), 218 + 15*(j // 43)
        svg.append(f'<rect x="{x}" y="{y}" width="9" height="11" rx="2" fill="{color}"/>')
    for x, color, label in [(36, dim, f'{same} 题成败不变'), (235, teal, f'{a} 题纠正'), (386, red, f'{b} 题退步')]:
        svg.append(f'<rect x="{x}" y="290" width="12" height="12" rx="2" fill="{color}"/>')
        text(x+20, 303, label, 18, ink, 600)
    text(579, 157, f'每千池净收益 {value:+.2f}', 22, ink, 700)
    text(579, 190, f'毛收益 {gross:+.2f}，额外成本 {fee:.2f}', 17, muted)
    stroke(scale(-15), 252, scale(15), 252, line, 2)
    stroke(scale(0), 210, scale(0), 277, muted, 1.5)
    stroke(scale(gate), 235, scale(gate), 277, amber, 2, '5 4')
    stroke(scale(lo), 252, scale(hi), 252, blue, 4)
    for point in (lo, hi):
        stroke(scale(point), 242, scale(point), 262, blue, 3)
        text(scale(point), 229, f'{point:+.2f}', 17, blue, 700, 'middle')
    svg.append(f'<circle cx="{scale(value)}" cy="252" r="8" fill="{blue}" stroke="{bg}" stroke-width="2"/>')
    text(579, 303, '95% 置信区间', 17, blue, 600)
    text(scale(0), 303, '0', 17, muted, 600, 'middle')
    text(scale(gate), 303, f'门槛 {gate:+.0f}', 17, amber, 600, 'middle')
    stroke(36, 342, 1082, 342)
    text(36, 382, '按池等权，要求区间下界超过门槛。区间依赖各池条件均值相同的假设。', 17, muted)
    text(1082, 382, '同一条经验   ·   相同读取上限', 16, blue, 600, 'end')
    svg.append('</g></svg>')
    raw = "\n".join(svg) + "\n"
    ElementTree.fromstring(raw)
    out = here.parents[2] / "assets" / ("boxoban-59-dark.svg" if dark else "boxoban-59.svg")
    out.write_bytes(raw.encode("utf8"))


render(False)
render(True)
