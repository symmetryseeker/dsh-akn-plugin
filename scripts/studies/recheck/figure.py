"""Show the improvement and the locked ceiling on the number of successful pools."""
from pathlib import Path
import json

HERE=Path(__file__).resolve().parent
panels=json.loads((HERE/'results.json').read_bytes())['panels']
limits=json.loads((HERE/'limits.json').read_bytes())


def render(dark):
    bg,fg,muted,grid,ink,light,accent=(
        ('#101e2c','#f1f6fb','#bed2df','#334b61','#6fe5c7','#537e97','#ffc481') if dark else
        ('#ffffff','#102e40','#486172','#e3ebf0','#006952','#a7c6d9','#a5430c'))
    out=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1120 440" role="img" aria-labelledby="t d">',
         '<title id="t">三项任务中六次自适应核验相对固定核验的收益</title>',
         '<desc id="d">达标池数为 25、14 和 8。开封前推导的最多达标池数为 37、61 和 10。预设门槛为每库 40 池。</desc>',
         f'<rect width="1120" height="440" fill="{bg}" rx="14"/>',
         '<g font-family="Segoe UI, Microsoft YaHei, Noto Sans CJK SC, sans-serif" style="font-variant-numeric:tabular-nums">']
    def text(x,y,s,size=16,c=fg,w=400,align='start'):
        out.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{c}" font-weight="{w}" text-anchor="{align}">{s}</text>')
    def line(x,y,u,v,c=grid,w=1,dash='none'):
        out.append(f'<line x1="{x}" y1="{y}" x2="{u}" y2="{v}" stroke="{c}" stroke-width="{w}" stroke-dasharray="{dash}"/>')
    def px(v):
        return round(344+20*v,2)
    text(28,42,'同样核验六条，发现错误后再分配名额有多大帮助？',26,fg,700)
    text(28,75,'UCI 三项分类任务   /   每库 64 个记录池   /   自适应核验减去固定分配   /   迟到由离线模拟产生',17,muted)
    line(28,94,1092,94)
    text(28,124,'任务',16,muted,600)
    text(186,124,'查出错标数',16,muted,600)
    text(344,124,'每千次效用差',16,muted,600)
    text(745,124,'达标池数',16,muted,600)
    text(1090,124,'实际 / 最多',15,muted,600,'end')
    for j in (0,5,10,15):
        c=accent if j==10 else muted
        text(px(j),151,str(j) if j==0 else '+'+str(j),14,c,500,'middle')
        line(px(j),161,px(j),326,c if j==10 else grid,1.4,'4 4' if j==10 else 'none')
    for j in (0,20,40,64):
        text(745+4*j,151,str(j),14,accent if j==40 else muted,500,'middle')
    for i,(key,title) in enumerate(zip(('bean','drive','shuttle'),('豆类识别','电机故障诊断','航天飞机遥测'))):
        row=panels[key]['tests']['R']
        v=limits[key]
        y=188+57*i
        cap=sum(b['high']>61440 for b in v)
        n=row['above10']
        assert n<=cap
        text(28,y+6,title,17,fg,600)
        fixed=[sum(b['fixed'][k] for b in v)/6144 for k in 'RD']
        text(186,y+6,'%.2f → %.2f'%tuple(fixed),16)
        a,b=map(px,row['interval'])
        line(a,y,b,y,ink,3)
        for x in (a,b):
            line(x,y-6,x,y+6,ink,2)
        out.append(f'<circle cx="{px(row["mean"])}" cy="{y}" r="5.5" fill="{ink}"/>')
        text(712,y+6,f'+{row["mean"]:.2f}',17,ink,650,'end')
        for j in range(64):
            c=ink if j<n else light if j<cap else grid
            out.append(f'<rect x="{745+4*j}" y="{y-9}" width="3.4" height="18" fill="{c}"/>')
        text(1090,y+6,f'{n} / {cap}',16,fg,600,'end')
    line(905,161,905,326,accent,1.7,'4 4')
    line(28,343,1092,343)
    text(28,373,'错标数为每六次核验的期望，箭头从固定指向自适应。中间横线为按池重抽的 95% 均值区间。',16,muted)
    text(28,402,'右图深绿色为实际达标数，延伸的蓝色部分为预测不变时理论上还可能达标的池数。',16,muted)
    text(28,425,'竖虚线标示每千次 +10 和至少 40 池的门槛。三项任务均未达到预设要求。',15,muted)
    return '\n'.join(out+['</g></svg>',''])


for dark in (False,True):
    destination=HERE.parents[2]/'assets'/('recheck-55'+('-dark' if dark else '')+'.svg')
    destination.write_text(render(dark),encoding='utf8',newline='\n')
