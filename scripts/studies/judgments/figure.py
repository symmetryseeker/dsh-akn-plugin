"""Rebuild the two SVG views from the audited data. No third-party packages."""
import json
from pathlib import Path
from xml.etree import ElementTree as ET

here = Path(__file__).resolve().parent
data = json.loads((here/'summary.json').read_text())
tests = data['contrasts']
arms = data['arms']
models = ['Llama 3.1 8B','Qwen1.5 7B','Mistral 7B','Phi-3 mini','Yi 6B']
controls = [('L','本地首答'),('S','校准最优单模型'),('V','等权投票'),('W','可靠性加权'),
            ('H','加权并允许拒绝'),('F','冻结经验表'),('N','取消拒绝门槛')]


def plot(dark):
    bg, ink, soft, line, teal, blue, orange, gray = (
        ('#0e1925','#f0f6fb','#b6c9db','#304356','#59dbbd','#8abdff','#ffb386','#8da4ba')
        if dark else ('#f7fafc','#142940','#415972','#d5dfe8','#007461','#1c5eab','#aa4813','#778da3'))
    before, after = (arms[k]['accuracy_pct'] for k in 'LA')
    title = f'五个模型平均准确率从 {before:.2f}% 升至 {after:.2f}%，未超越可靠性加权投票'
    body = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 584" role="img" aria-labelledby="title desc">',
            f'<title id="title">{title}</title>',
            '<desc id="desc">左图比较五个模型接收同伴判断前后的准确率。右图比较每千题净收益。相对本地、校准最优单模型及等权投票通过预登记检验，其余四项未过。</desc>',
            f'<rect width="1200" height="584" rx="18" fill="{bg}"/>',
            '<g font-family="Segoe UI, Microsoft YaHei, Noto Sans CJK SC, sans-serif" style="font-variant-numeric:tabular-nums">']

    def label(x,y,s,color=ink,size=17,bold=400,anchor='start'):
        body.append(f'<text x="{x:.2f}" y="{y}" fill="{color}" font-size="{size}" font-weight="{bold}" text-anchor="{anchor}">{s}</text>')

    def rect(x,y,w,h,color,r=0):
        body.append(f'<rect x="{x:.2f}" y="{y:.2f}" width="{w:.2f}" height="{h}" rx="{r}" fill="{color}"/>')

    def dot(x,y,fill,stroke,r=5):
        body.append(f'<circle cx="{x:.2f}" cy="{y}" r="{r}" fill="{fill}" stroke="{stroke}" stroke-width="2.2"/>')

    label(34,38,'AEN   /   62      MMLU-PRO',blue,17,700)
    label(1166,38,'五模型输出重放    /    5,049 道留出题    /    35 个来源',soft,17,500,'end')
    label(34,85,title,ink,29,700)
    rect(34,110,1132,1,line)
    rect(594,137,1,346,line)
    label(34,156,'各模型作为接收者的准确率',ink,21,650)
    label(620,156,'AEN 相对各对照的净收益增量',ink,21,650)
    dot(40,187,bg,gray)
    label(54,193,'本地首答',soft,16)
    dot(155,187,blue,blue)
    label(169,193,'接收端复核后',blue,16)
    label(564,193,'数值为百分比',soft,15,400,'end')
    label(620,193,'每千题，按来源等权',soft,16)
    label(1164,193,'超过 +10 的来源',soft,15,400,'end')
    x = lambda p: 169 + 10*(p-20)
    for v in [20,30,40,45]:
        rect(x(v),224,1,219,line)
        label(x(v),469,str(v),soft,14,400,'middle')
    for i,(name,r) in enumerate(zip(models,data['models'])):
        y = 239+47*i
        lo, hi = r['L']['accuracy_pct'], r['A']['accuracy_pct']
        label(34,y+6,name,ink,17,550)
        rect(x(lo),y-2,x(hi)-x(lo),4,blue,2)
        dot(x(lo),y,bg,gray)
        dot(x(hi),y,blue,blue)
        label(486,y+6,f'{lo:.2f}',soft,16,400,'end')
        label(501,y+6,'→',soft,16,400,'middle')
        label(564,y+6,f'{hi:.2f}',blue,16,650,'end')
    axis = 819
    rect(axis,214,1,258,gray)
    for i,(code,name) in enumerate(controls):
        y = 231 + i*37
        r = tests[code]
        color = teal if r['passed'] else orange if r['delta'] < 0 else soft
        label(620,y+5,name,ink,16,500)
        move = r['delta']*2.37
        rect(axis+min(move,0),y-7,abs(move),14,color,2)
        label(1060,y+5,f"{r['delta']:+.2f}",color,16,650,'end')
        label(1164,y+5,f"{r['over10']} / 35",color,16,650,'end')
    rect(34,498,1132,1,line)
    label(34,531,'Qwen、Mistral、Yi 的净收益通过校正，Llama 与 Phi 未通过。',ink,16,550)
    label(620,531,'绿色为通过项，每项至少需 28 个来源过线并满足均值条件。',ink,16,550)
    label(34,560,'准确率按题合计。统计检验针对固定来源的随机调度与净收益，校正全部 12 项比较。费用为预设效用单位。',soft,16)
    body.append('</g></svg>')
    svg = '\n'.join(body)+'\n'
    ET.fromstring(svg)
    dest = here.parents[2]/'assets'/('judgments-62-dark.svg' if dark else 'judgments-62.svg')
    dest.write_text(svg,encoding='utf8',newline='\n')


plot(False)
plot(True)
