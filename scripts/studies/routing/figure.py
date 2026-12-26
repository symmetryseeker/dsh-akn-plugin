"""Create the light and dark variants from paired triage counts."""
import json
import sys
from pathlib import Path
from xml.sax.saxutils import escape

def figure(results, dark):
    bg, fg, dim, line, blue, green = (
        ('#111b27','#e9f3fa','#bfd1df','#304357','#80bbff','#65d2b0') if dark else
        ('#f9fbfd','#102b40','#425c71','#deebf2','#2563ae','#06745c'))
    svg=['<svg xmlns="http://www.w3.org/2000/svg" width="1130" height="488" viewBox="0 0 1130 488" role="img" aria-labelledby="t d">',
         '<title id="t">软件问题定位中的文件命中与补充检索</title>',
         '<desc id="d">每种条件有四百四十一次可以命中文件，四百五十九次应继续检索。分开列出两种正确决定及其合计正确率。</desc>',
         f'<rect width="1130" height="488" rx="18" fill="{bg}"/>',
         '<g font-family="Segoe UI,Arial,Microsoft YaHei,PingFang SC,sans-serif" style="font-variant-numeric:tabular-nums">']
    def text(x,y,t,size=19,color=fg,bold=400,anchor='start'):
        svg.append(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{bold}" fill="{color}" text-anchor="{anchor}">{escape(t)}</text>')
    def rule(x,y,w,c=line,h=1):
        svg.append(f'<rect x="{x}" y="{y}" width="{w:.2f}" height="{h}" rx="{h/2}" fill="{c}"/>')
    text(35,42,'AEN   /   05',17,green,700)
    text(35,83,'选对文件，还是正确判断需要继续检索？',28,fg,700)
    text(1094,80,'SWE-bench Lite   ·   文件定位子任务',17,dim,400,'end')
    rule(35,101,1059)
    text(35,138,'实验条件',18,dim)
    text(273,138,'文件命中  /  441',18,blue,600)
    text(594,138,'正确要求继续检索  /  459',18,green,600)
    text(1093,138,'合计正确率',18,dim,500,'end')
    left=results['direct']['totals']
    right=results['review']['totals']
    labels=[('初始策略',left['baseline']),('直接加入 Sol 建议',left['gpt-6.2-sol']),
            ('二次复核 · 通用提示',right['plain']),('二次复核 · Sol 建议',right['guided']),
            ('按接收模型选择与回滚',right['confirmed'])]
    for j,(name,r) in enumerate(labels):
        y=183+52*j
        text(35,y,name,19,fg,600 if j==4 else 400)
        for key,x,den,c in [('hit',273,441,blue),('fetch',594,459,green)]:
            rule(x,y-12,208,line,10)
            rule(x,y-12,208*r[key]/den,c,10)
            text(x+270,y,str(r[key]),21,c,650,'end')
        text(1093,y,"%.2f%%"%r['accuracy'],22,fg,650,'end')
    rule(35,417,1059)
    text(35,456,'300 道问题 × 3 个接收模型   ·   后三行是同题追加实验   ·   未生成补丁或运行修复测试',17,dim)
    svg.append('</g></svg>')
    return '\n'.join(svg)+'\n'

if __name__=='__main__':
    root=Path(sys.argv[1] if len(sys.argv)>1 else '.work/study05')
    out=Path(sys.argv[2] if len(sys.argv)>2 else 'assets')
    out.mkdir(parents=True,exist_ok=True)
    results=json.loads((root/'results.json').read_text(encoding='utf-8'))
    for dark in [True,False]:
        suffix='-dark' if dark else ''
        (out/f'routing-05{suffix}.svg').write_text(figure(results,dark),encoding='utf-8',newline='\n')
