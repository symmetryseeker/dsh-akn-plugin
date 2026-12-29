"""Produce both repository charts and the unrounded public table."""
import csv
import io
from ledger57 import HERE,COL,UNIT,N,read

LIMITS=read('limits.json')
DATA=read('results.json')['datasets']
n=UNIT*N


def table():
    out=io.StringIO()
    w=csv.writer(out,lineterminator='\n')
    w.writerow(['dataset','arm','accuracy_pct','fixes_per_1000','harms_per_1000','changes_per_1000',
                'peer_pct','utility_per_1000','errors_found_per_six','I_minus_arm','lower95','upper95',
                'positive','negative','above10','p','holm','min_leave_one','pass_all',
                'I_minus_arm_euclidean','I_minus_arm_5nn','I_minus_arm_weighted7','I_minus_arm_manhattan'])
    fields=('correct','fixes','harms','changes','peers','value')
    for name,s in DATA.items():
        for k in COL:
            row=[name,k]+[s['metrics'][f][k]*mult/n for f,mult in zip(fields,[100,1000,1000,1000,100,1])]
            row.append(sum(r['fixed'][k] for r in LIMITS[name])/(12*N) if k in 'IBVD' else '')
            if k in s['tests']:
                t=s['tests'][k]
                row.extend([t['mean'],*t['interval'],t['positive'],t['negative'],t['above10'],
                            t['p'],t['holm'],t['minLeaveOne'],t['met']])
            else:
                row.extend(['']*10)
            row.extend((v['I']-v[k])*4/n for v in s['algorithms'])
            assert len(row)==23
            w.writerow(row)
    (HERE/'summary.csv').write_text(out.getvalue(),encoding='utf8',newline='\n')


def chart(dark):
    bg,fg,sub,grid,span,accent,mark=(
        ('#102230','#edf5fb','#bfd1de','#3a5062','#556d81','#7de2d5','#ffbc7e') if dark else
        ('#ffffff','#122f41','#415e73','#d5e2e9','#adc0cf','#006b63','#9b4706'))
    svg=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1120 460" role="img" aria-labelledby="title desc">',
         '<title id="title">比较投票影响和当批检索频次</title>',
         '<desc id="desc">两项主比较均未通过。WISDM 平均增加 20.68，30 人超过门槛。MAGIC 在任何标签下最多增加 8.55。</desc>',
         f'<rect width="1120" height="460" rx="14" fill="{bg}"/>',
         '<g font-family="Segoe UI, Microsoft YaHei, Noto Sans CJK SC, sans-serif" style="font-variant-numeric:tabular-nums">']
    def label(x,y,s,size=16,c=fg,w=400,align='start'):
        svg.append(f'<text x="{x}" y="{y}" fill="{c}" font-weight="{w}" font-size="{size}" text-anchor="{align}">{s}</text>')
    def line(x,y,u,v,c=grid,w=1,dash='none'):
        svg.append(f'<line x1="{x}" x2="{u}" y1="{y}" y2="{v}" stroke="{c}" stroke-width="{w}" stroke-dasharray="{dash}"/>')
    def px(v):
        return round(489+6*v,2)
    label(28,44,'同样看到待处理任务，按投票影响排序能多获益多少？',26,fg,700)
    label(28,78,'每千次效用差  /  对照按当批检索频次排序  /  两种策略均核验六条',17,sub)
    line(28,100,1090,100)
    label(28,133,'独立单位',16,sub,600)
    for v in (-40,-20,0,10,20,40):
        c=mark if v==10 else sub
        label(px(v),133,str(v) if v<=0 else '+'+str(v),15,c,600,'middle')
        line(px(v),148,px(v),326,mark if v==10 else sub if v==0 else grid,1.5,'5 4' if v==10 else 'none')
    label(913,133,'平均差',16,sub,600,'end')
    label(1090,133,'超过 +10',16,sub,600,'end')
    for i,(name,caption) in enumerate([('wisdm','48 位参与者'),('magic','48 个模拟事件池')]):
        y=187+i*97
        t=DATA[name]['tests']['B']
        limits=LIMITS[name]
        lo,hi=[sum(r[k] for r in limits)/n for k in ('low','high')]
        label(28,y,name.upper(),20,fg,680)
        label(28,y+26,caption,15,sub)
        line(px(lo),y,px(hi),y,span,12)
        left,right=map(px,t['interval'])
        line(left,y,right,y,accent,4)
        for x in [left,right]:
            line(x,y-9,x,y+9,accent,2)
        svg.append(f'<circle cx="{px(t["mean"])}" cy="{y}" r="6" fill="{accent}"/>')
        label(913,y+6,'%+.2f'%t['mean'],21,accent,650,'end')
        label(1090,y+6,str(t['above10'])+' / 48',21,fg,650,'end')
        label(1090,y+32,'理论至多 '+str(sum(r['high']>10*UNIT for r in limits))+' 池',14,sub,400,'end')
    line(28,346,1090,346)
    line(28,375,64,375,span,11)
    label(76,381,'开封前可达范围',16,sub)
    line(252,375,288,375,accent,4)
    svg.append(f'<circle cx="270" cy="375" r="6" fill="{accent}"/>')
    label(300,381,'均值和按池重抽的 95% 区间',16,sub)
    line(596,375,630,375,mark,2,'5 4')
    label(641,381,'每千次 +10 的实用门槛',16,sub)
    label(28,426,'每库至少需要 31 个池超过 +10。WISDM 有 30 个。MAGIC 即使取最有利的真值，平均差也只有 +8.55。',17,fg,550)
    return '\n'.join(svg+['</g></svg>',''])


if __name__=='__main__':
    table()
    for dark in (False,True):
        name='queue-57'+('-dark' if dark else '')+'.svg'
        (HERE.parents[2]/'assets'/name).write_text(chart(dark),encoding='utf8',newline='\n')
