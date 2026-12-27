"""Draw the README's light and dark SVGs from the two verified result files."""
import json
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
DATA = REPO / ".work" / "study02"
LABELS = ("仅原文", "仅摘要", "原文加摘要")


def groups():
    first = json.loads((DATA / "results.json").read_bytes())["suites"]
    check = json.loads((DATA / "check/results.json").read_bytes())
    return [
        ("GSM8K", "首批 · 数学", first["gsm8k"]["arms"], first["gsm8k"]["contrasts"]["P-S"]["items"]),
        ("SQuAD 2.0", "首批 · 阅读", first["squad2"]["arms"], first["squad2"]["contrasts"]["P-S"]["items"]),
        ("SQuAD 2.0", "复核 · 阅读", check["arms"], check["arms"]["V"]["triples"]),
    ]


def figure(data, dark):
    bg, ink, muted, grid, highlight, colors = (
        ("#0d141d", "#f0f6fc", "#b0c1ce", "#334252", "#172630", ("#51d2b6", "#f6b16c", "#9faaff"))
        if dark else
        ("#ffffff", "#162d3d", "#4c6271", "#dce4e8", "#eef7f5", ("#087f72", "#ce7229", "#586ab6"))
    )
    description = []
    svg = [
        '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="456" viewBox="0 0 960 456" role="img" aria-labelledby="title desc" lang="zh-CN">',
        '<title id="title">三种上下文交接方式的精确匹配率</title>',
        f'<rect width="960" height="456" rx="14" fill="{bg}"/>',
        f'<rect x="654" y="72" width="278" height="364" rx="12" fill="{highlight}"/>',
        '<g font-family="Inter, system-ui, -apple-system, Segoe UI, PingFang SC, Microsoft YaHei, Noto Sans CJK SC, sans-serif" style="font-variant-numeric:tabular-nums">',
    ]

    def text(x, y, value, size=18, color=ink, weight=500, anchor="middle"):
        svg.append(f'<text x="{x}" y="{y}" fill="{color}" font-size="{size}" font-weight="{weight}" text-anchor="{anchor}">{value}</text>')

    text(30, 45, "精确匹配率", 25, weight=700, anchor="start")
    for x, label, color in zip((520, 648, 776), LABELS, colors):
        svg.append(f'<rect x="{x}" y="29" width="16" height="16" rx="3" fill="{color}"/>')
        text(x + 25, 44, label, 18, anchor="start")

    baseline, scale = 349, 320
    for tick in range(0, 81, 20):
        y = baseline - scale * tick // 100
        text(61, y + 6, f"{tick}%", 16, muted, anchor="end")
        svg.append(f'<path d="M76 {y}H916" stroke="{muted if tick == 0 else grid}" stroke-width="1"/>')

    for i, (name, phase, arms, count) in enumerate(data):
        center = 209 + 292 * i
        values = []
        svg.append(f'<g stroke="{highlight if i == 2 else bg}" stroke-width="4" paint-order="stroke" stroke-linejoin="round">')
        for j, key in enumerate("VSP"):
            arm = arms[key]
            rate = arm["correct"] / arm["n"]
            if not 0 <= rate <= .8 or abs(rate - arm["exact"]) > 1e-10:
                raise ValueError("Check the source data or adjust the chart scale")
            x = center + (j - 1) * 84
            y = baseline - rate * scale
            values.append(f"{LABELS[j]} {rate:.2%}")
            svg.append(f'<path d="M{x-33} {baseline}V{y+5:.2f}q0 -5 5 -5h56q5 0 5 5V{baseline}Z" stroke="none" fill="{colors[j]}"/>')
            text(x, round(y-11, 2), f"{rate:.2%}", 18, weight=650)
        svg.append("</g>")
        text(center, 383, name, 21, weight=700)
        text(center, 413, f"{phase} · {count} 题", 17, muted)
        description.append(f"{name} {phase} {count} 题，" + "，".join(values))
    svg.insert(2, '<desc id="desc">' + "。".join(description) + "。</desc>")
    return "\n".join(svg + ["</g>", "</svg>", ""])


if __name__ == "__main__":
    data = groups()
    for dark in (False, True):
        suffix = "-dark" if dark else ""
        path = REPO / "assets" / f"handoff-study-02{suffix}.svg"
        path.write_text(figure(data, dark), encoding="utf-8", newline="\n")
        print(path.name)
