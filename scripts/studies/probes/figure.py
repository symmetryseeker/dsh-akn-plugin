"""Descriptive accounting after the primary test. Rebuild both README figures."""
import json
from collections import Counter
from xml.etree import ElementTree as ET
from audit import HERE, recompute, summarize, require

pools = recompute()
s = summarize(pools)
require(s == json.loads((HERE/'summary.json').read_text()), 'unverified study')
t = s['totals']
deltas = sorted((p['adaptive_net'] - p['fixed_net']) / p['n'] for p in pools)
probe = Counter(int(y) for line in (HERE/'ledger.jsonl').read_text().splitlines()
                for y in json.loads(line)['stream'][1::8])
require(sum(probe.values()) == s['batches'], 'probe count')
roles = [('共同随机探测', probe[1], probe[2])]
for name, label in [('fixed', '固定策略定向采用'), ('adaptive', '反馈策略定向采用')]:
    g, l = t[name+'_gain'] - probe[1], t[name+'_loss'] - probe[2]
    roles.append((label, g, l))
    fee = t['updates'] if name == 'adaptive' else 0
    require(1000*(g+probe[1]) - 1500*(l+probe[2]) - s['messages_per_policy'] - fee == t[name+'_net'], name)
print('Verified probe and targeted counts:', [(g, l) for _, g, l in roles])


def draw(dark):
    bg, ink, muted, line, teal, blue, rust = (
        ('#101924','#f1f5fa','#b8c9db','#384a61','#5ddcc2','#83bcff','#ffb084')
        if dark else ('#f8fafc','#152940','#425973','#c9d5e3','#017a6c','#225da6','#b44519'))
    title = f"反馈改变了 {t['switches']} 次定向选择，只有 {s['above_10']} 个池超过收益门槛"
    out = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1120 460" role="img" aria-labelledby="t d">',
           f'<title id="t">{title}</title>',
           f'<desc id="d">同等采用量下反馈组相对固定组平均每千位置增加 {s["mean_delta"]:.3f}。两组都低于本地首答。</desc>',
           f'<rect width="1120" height="460" rx="16" fill="{bg}"/>',
           '<g font-family="Segoe UI, Microsoft YaHei, Noto Sans CJK SC, sans-serif" style="font-variant-numeric:tabular-nums">']

    def label(x, y, text, color=ink, size=17, weight=400, anchor='start'):
        out.append(f'<text x="{x}" y="{y}" fill="{color}" font-size="{size}" font-weight="{weight}" text-anchor="{anchor}">{text}</text>')

    def rect(x, y, w, h, color):
        out.append(f'<rect x="{x:.2f}" y="{y:.2f}" width="{w:.2f}" height="{h:.2f}" fill="{color}" rx="1"/>')

    label(32, 36, 'AEN   /   61      TFF SHAKESPEARE', blue, 16, 700)
    label(1086, 36, f"离线重放    /    {s['batches']:,} 批    /    {t['n']:,} 个位置", muted, 16, 400, 'end')
    label(32, 80, title, ink, 29, 700)
    rect(32, 103, 1056, 1, line)
    rect(620, 130, 1, 277, line)
    label(32, 145, '反馈组相对固定组的净收益增量', ink, 20, 650)
    label(32, 172, '每千位置，按 65 个池从低到高排列', muted, 16)
    y = lambda d: 272 - d*4.15
    for k in (20, 10, 0, -10, -20):
        rect(84, y(k), 518, 1.5 if k == 0 else 1, teal if k == 10 else line)
        label(71, y(k)+5, f'{k:+d}' if k else '0', teal if k == 10 else muted, 15, 500, 'end')
    for i, d in enumerate(deltas):
        rect(86+7.95*i, min(y(0), y(d)), 6, max(.65, abs(d)*4.15), rust if d < 0 else teal if d > 10 else blue)
    label(32, 416, f"{s['negative']} 池退步", rust, 17, 650)
    label(196, 416, f"均值 {s['mean_delta']:+.3f}", blue, 17, 650)
    label(600, 416, f"超过 +10 的池数    {s['above_10']} / 至少 43", teal, 17, 650, 'end')

    label(648, 145, '采用同伴判断后，改对多少、改错多少？', ink, 20, 650)
    label(648, 172, f"每行 {s['batches']:,} 次采用，均与本地首答比较", muted, 16)
    for i, (name, g, l) in enumerate(roles):
        top = 203 + i*72
        label(648, top+4, name, ink, 16, 550)
        label(1084, top+4, f'改对 {g}', teal, 16, 650, 'end')
        label(1084, top+26, f'改错 {l}', rust, 16, 650, 'end')
        rect(648, top+11, g*.47, 8, teal)
        rect(648, top+23, l*.47, 8, rust)
    label(648, 426, '两组共用的探测只列一次，定向选择按策略分列。', muted, 15)
    out.append('</g></svg>')
    svg = '\n'.join(out) + '\n'
    ET.fromstring(svg)
    dest = HERE.parents[2]/'assets'/('probes-61-dark.svg' if dark else 'probes-61.svg')
    dest.write_text(svg, encoding='utf8', newline='\n')


draw(False)
draw(True)
