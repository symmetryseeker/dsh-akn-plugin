"""Show the preregistered utility comparison and delay sensitivity."""
from pathlib import Path
import json
import xml.etree.ElementTree as ET
from xml.sax.saxutils import escape
here=Path(__file__).resolve().parent
report=json.loads((here/'results.json').read_bytes())
main=report['grid']['rotate/positiveHalf/1']

def chart(dark):
    bg,ink,sub,line,obs,bound,tint=(
        ('#101e2a','#f1f6fb','#b4c8da','#344c60','#90c6ff','#70dec2','#15382f')
        if dark else
        ('#f8fbfd','#122f46','#46637b','#d6e3ec','#215d9e','#04755b','#e4f5ee'))
    x=['<svg xmlns="http://www.w3.org/2000/svg" width="1140" height="590" viewBox="0 0 1140 590" role="img" aria-labelledby="t d">',
       '<title id="t">反馈不完整时，何时应当保守？</title>',
       '<desc id="d">受损来源轮换。按可见反馈和最坏情况计分，分别比较缺失与延迟条件下的实际测试净效用。</desc>',
       f'<rect width="1140" height="590" rx="20" fill="{bg}"/>',
       '<g font-family="Segoe UI,Arial,Microsoft YaHei,PingFang SC,sans-serif" style="font-variant-numeric:tabular-nums">']
    def label(a,b,text,size=18,c=ink,w=400,anchor='start'):
        x.append(f'<text x="{a}" y="{b}" fill="{c}" font-size="{size}" font-weight="{w}" text-anchor="{anchor}">{escape(str(text))}</text>')
    def rule(a,b,c,d,col=line,width=1):
        x.append(f'<path d="M{a},{b} L{c},{d}" stroke="{col}" stroke-width="{width}" fill="none"/>')
    label(32,38,'AEN    /    17      ·      BANKING77',17,bound,700)
    label(32,81,'缺失的是哪些反馈，会改变联网收益',29,ink,700)
    label(1108,79,'3,072 条额外留出请求    ·    40 组错标排列',17,sub,450,'end')
    rule(32,105,1108,105)
    label(32,145,'相对本地的测试净效用',19,ink,650)
    for a,c,title in [(518,obs,'仅计已知结果'),(801,bound,'用历史下界选邻')]:
        rule(a,139,a+29,139,c,9)
        label(a+44,145,title,17,c,600)
    x0=661
    f=lambda v:x0+v*6
    for j,(mask,title) in enumerate([('full','完整反馈'),('randomHalf','随机返回一半'),('positiveHalf','偏好成功的一半')]):
        for d in [1,3]:
            y=218+49*(2*j+(d==3))
            data=report['grid'][f'rotate/{mask}/{d}']['arms']
            if mask=='positiveHalf' and d==1:x.append(f'<rect x="22" y="{y-23}" width="1094" height="47" rx="7" fill="{tint}"/>')
            label(32,y+6,title,17,ink,550)
            label(272,y+6,f'延迟 {d} 期',16,sub,400,'end')
            for arm,dy,c in [('weighted',-9,obs),('bounded',10,bound)]:
                v=data[arm]['utility']
                rule(x0,y+dy,f(v),y+dy,c,9)
                sign=1 if v>=0 else -1
                label(f(v)+sign*9,y+dy+5,f'{v:+.2f}',15,c,600,'start' if sign==1 else 'end')
    rule(x0,183,x0,488,sub,1)
    label(x0,174,'0',15,sub,500,'middle')
    rule(32,501,1108,501)
    label(32,537,'受损来源每四期轮换。每纠正一次得 1 分，新增错误扣 1.5 分，尚未扣除探针和查询成本。',17,ink,600)
    label(32,570,'高亮行为主比较。偏好成功时，保守选邻减少错判也放弃部分纠正。反馈延迟三期时，仍可能不及本地。',16,sub)
    raw='\n'.join(x+['</g></svg>',''])
    ET.fromstring(raw)
    return raw.encode()
for theme in ('','-dark'):
    (here.parents[2]/'assets'/('partial-17'+theme+'.svg')).write_bytes(chart(bool(theme)))
