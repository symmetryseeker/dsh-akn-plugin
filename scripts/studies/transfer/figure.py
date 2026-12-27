"""Render the registered outcome and the paired component-only comparison."""
import json
from pathlib import Path
from xml.sax.saxutils import escape

BASE=Path(__file__).resolve().parent

def render(results,dark):
    bg,ink,sub,line,bar,green,blue=(
        ('#111c29','#f3f8fc','#bbccda','#3a4d61','#27394b','#62d9bd','#8ec3ff') if dark else
        ('#f8fbfd','#102d43','#4d667d','#d5e2ec','#e2ecf2','#007860','#2364af'))
    x=['<svg xmlns="http://www.w3.org/2000/svg" width="1150" height="490" viewBox="0 0 1150 490" role="img" aria-labelledby="title desc">',
       '<title id="title">四节点网络的组件识别与正确分派</title>',
       '<desc id="desc">同一批模型与任务，分别计组件识别正确和组件与队列都正确的比例。队列编号是模拟的，颜色不同的两项不能相加。</desc>',
       f'<rect width="1150" height="490" rx="18" fill="{bg}"/>',
       '<g font-family="Segoe UI,Arial,Microsoft YaHei,PingFang SC,sans-serif" style="font-variant-numeric:tabular-nums">']
    def text(px,y,s,size=18,color=ink,w=400,a='start'):
        x.append(f'<text x="{px}" y="{y}" text-anchor="{a}" font-size="{size}" font-weight="{w}" fill="{color}">{escape(str(s))}</text>')
    def rect(px,y,n,h,c):
        x.append(f'<rect x="{px}" y="{y}" width="{n:.2f}" height="{h}" rx="{h/2}" fill="{c}"/>')
    text(34,42,'AEN    /    07',17,green,700)
    text(34,84,'经验交换改善了哪一步？',29,ink,700)
    text(1114,82,'真实组件  ×  模拟队列   ·   四个平权节点',18,sub,400,'end')
    rect(34,106,1080,1,line)
    text(34,145,'记录可见范围',17,sub,600)
    text(295,145,'组件判断正确',18,blue,600)
    text(735,145,'组件与队列同时正确',18,green,600)
    for k,(arm,name) in enumerate([('local','仅本地'),('hop','一跳共享'),('flood','全网 · 接受错误更新'),('verified','全网 · 独立来源核验')]):
        row=results['totals'][arm]
        y=192+k*57
        text(34,y,name,19,ink,600 if k==3 else 400)
        for left,color,field in [(295,blue,'component'),(735,green,'joint')]:
            pct=100*row[field]/row['n']
            rect(left,y-15,267,14,bar)
            rect(left,y-15,267*pct/100,14,color)
            text(left+375,y,f'{pct:.2f}%',22,color,650,'end')
    rect(34,393,1080,1,line)
    p=results['primary']
    text(34,432,f"核验全网相对本地   {100*p['net']/p['n']:+.2f} 个百分点    ·    95% 区间 [{p['low']:+.2f}, {p['high']:+.2f}]    ·    双侧 p = {p['p']:.5f}",19,ink,600)
    text(34,466,'168 道未见问题 × 4 个模型   ·   按 6 个仓库整组检验   ·   无效批次计错   ·   任务不涉及实际补丁执行',16,sub)
    x.append('</g></svg>')
    return '\n'.join(x)+'\n'

if __name__=='__main__':
    d=json.loads((BASE/'evidence/results.json').read_text(encoding='utf8'))
    target=BASE.parents[2]/'assets'
    target.mkdir(exist_ok=True)
    for dark in [False,True]:
        name='transfer-07'+('-dark' if dark else '')+'.svg'
        (target/name).write_text(render(d,dark),encoding='utf8',newline='\n')
