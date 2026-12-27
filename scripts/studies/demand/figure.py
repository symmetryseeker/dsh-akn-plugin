"""Render the extension replay, including its falsification tests, from the CSV."""
import csv
from pathlib import Path
from xml.sax.saxutils import escape
from xml.etree import ElementTree

folder = Path(__file__).resolve().parent
out = folder.parents[2] / 'assets'

def draw(rows, dark):
    bg, ink, sub, line, gain, loss, pos, neg = (
        ('#111c29','#f3f8fc','#bbccda','#3a4d61','#62d9bd','#ffa58c','#163a36','#432d32')
        if dark else
        ('#f8fbfd','#102d43','#4d667d','#d5e2ec','#006553','#a73121','#dff4eb','#fbe9e4'))
    parts = ['<svg xmlns="http://www.w3.org/2000/svg" width="1150" height="528" viewBox="0 0 1150 528" role="img" aria-labelledby="title desc">',
             '<title id="title">共享带来的额外分派与错误代价</title>',
             '<desc id="desc">相对仅本地分派，新增正确数减三倍新增误派数。后两列为不同故障下最差轮次。费用未扣除。</desc>',
             f'<rect width="1150" height="528" rx="18" fill="{bg}"/>',
             '<g font-family="Segoe UI,Arial,Microsoft YaHei,PingFang SC,sans-serif" style="font-variant-numeric:tabular-nums">']
    def label(x,y,s,size=18,color=ink,w=400,a='middle'):
        parts.append(f'<text x="{x}" y="{y}" text-anchor="{a}" font-size="{size}" font-weight="{w}" fill="{color}">{escape(str(s))}</text>')
    def rect(x,y,w,h,fill,r=0):
        parts.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}"/>')
    label(34,39,'AEN    /    08',17,gain,700,'start')
    label(34,82,'什么时候值得采用同伴经验？',28,ink,700,'start')
    label(1116,81,'132 道工程题   ·   四个节点   ·   528 个分派位置',18,sub,400,'end')
    rect(34,103,1082,1,line)
    label(34,141,'外部规则的采用条件',17,sub,600,'start')
    for x, title in [(368,'新增正确'),(499,'新增误派'),(648,'无故障净值'),(840,'隐藏同源 · 最差'),(1030,'编号互换 · 最差')]:
        label(x,141,title,17,sub,600)
    names = [('pull','只核对事实来源'),('agree2','加组件判断一致  2 / 4'),('agree3','加组件判断一致  3 / 4'),
             ('agree4','加组件判断一致  4 / 4'),('unique3','3 / 4  再查编号冲突')]
    for i, (code, name) in enumerate(names):
        trials = [r for r in rows if r['name']==code]
        base = next(r for r in trials if r['fault']=='clean')
        y=192+i*53
        label(34,y,name,19,ink,650 if code in ('agree3','unique3') else 400,'start')
        label(368,y,base['addedCorrect'],21)
        label(499,y,base['addedWrong'],21)
        for x, fault in [(648,'clean'),(840,'hidden'),(1030,'swap')]:
            value = min(int(r['net3']) for r in trials if r['fault']==fault)
            rect(x-83,y-28,166,40,pos if value>0 else neg if value<0 else line,7)
            label(x,y,f'{value:+d}' if value else '0',22,gain if value>0 else loss if value<0 else ink,700)
    rect(34,431,1082,1,line)
    label(34,467,'以仅本地为基线。前两列为无故障增量，净值 = 新增正确 − 3 × 新增误派。转交计 0，未扣推理和通信费用。',17,sub,400,'start')
    label(34,500,'队列编号为模拟规则。最后两列各取最差故障轮次，不能用来估算真实环境的错误率。',17,sub,400,'start')
    svg = '\n'.join(parts + ['</g></svg>',''])
    ElementTree.fromstring(svg)
    return svg

if __name__ == '__main__':
    with (folder / 'check-results.csv').open(encoding='utf8') as f:
        data = list(csv.DictReader(f))
    for theme in ('','-dark'):
        (out / ('demand-08'+theme+'.svg')).write_bytes(draw(data, bool(theme)).encode())
