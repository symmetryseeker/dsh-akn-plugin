"""Regenerate the compact table and the chart from the committed score ledger."""
from data56 import HERE,N,Q
import csv
import io
import json

data=json.loads((HERE/'results.json').read_bytes())['datasets']
limits=json.loads((HERE/'limits.json').read_bytes())
unit=N*4*3*Q
out=io.StringIO()
writer=csv.writer(out,lineterminator='\n')
writer.writerow(['dataset','arm','accuracy_pct','fixes_per_1000','harms_per_1000','changes_per_1000',
    'peer_pct','utility_per_1000','errors_found_per_six','I_minus_arm','lower95','upper95',
    'positive','negative','above10','p','holm','min_leave_one','pass_all',
    'I_minus_arm_euclidean','I_minus_arm_5nn','I_minus_arm_weighted7','I_minus_arm_manhattan'])
for name,s in data.items():
    for k in 'IDBRKTXF':
        row=[name,k]+[s['metrics'][f][k]*mult/unit for f,mult in
                     zip(('correct','fixes','harms','changes','peers','value'),(100,1000,1000,1000,100,1))]
        row.append(sum(r['fixed'][k] for r in limits[name])/(12*N) if k in 'IDBRX' else '')
        if k in s['tests']:
            t=s['tests'][k]
            row.extend([t['mean'],*t['interval'],t['positive'],t['negative'],t['above10'],
                        t['p'],t['holm'],t['minLeaveOne'],t['met']])
        else:
            row.extend(['']*10)
        row.extend((v['I']-v[k])*4/unit for v in s['algorithms'])
        assert len(row)==23
        writer.writerow(row)
(HERE/'summary.csv').write_text(out.getvalue(),encoding='utf8',newline='\n')


def figure(dark):
    bg,fg,muted,rule,primary,extra=(
        ('#101e2c','#edf5fb','#bdd1df','#36526a','#79dbce','#ffbf77') if dark else
        ('#ffffff','#112e40','#496374','#d7e3ed','#006a61','#a74d08'))
    svg=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1100 435" role="img" aria-labelledby="t d">',
         '<title id="t">依据哪一批查询安排核验？</title>',
         '<desc id="d">与自适应核验相比，历史代理查询对应的效用差为正4.26与正0.14。提前看到当批特征的诊断为正11.70与正10.18，未做显著性检验。</desc>',
         f'<rect width="1100" height="435" rx="14" fill="{bg}"/>',
         '<g font-family="Segoe UI, Microsoft YaHei, Noto Sans CJK SC, sans-serif" style="font-variant-numeric:tabular-nums">']
    def label(x,y,s,size=16,c=fg,w=400,align='start'):
        svg.append(f'<text x="{x}" y="{y}" fill="{c}" font-size="{size}" font-weight="{w}" text-anchor="{align}">{s}</text>')
    def line(x,y,u,v,c=rule,w=1,dash='none'):
        svg.append(f'<line x1="{x}" x2="{u}" y1="{y}" y2="{v}" stroke="{c}" stroke-width="{w}" stroke-dasharray="{dash}"/>')
    def px(x):
        return round(463+30*x,2)
    label(27,43,'同样核验六条，哪一批查询能帮助排序？',27,fg,700)
    label(27,77,'相对第 55 轮自适应分配的每千次效用差    /    每库 48 池    /    6,144 条评估记录',17,muted)
    line(27,99,1073,99)
    label(27,131,'任务',16,muted,600)
    label(183,131,'排序依据',16,muted,600)
    label(960,131,'平均差',16,muted,600,'end')
    label(1073,131,'达标池',16,muted,600,'end')
    for v in (-4,0,5,10,13):
        label(px(v),131,str(v) if v<=0 else '+'+str(v),15,muted,500,'middle')
        line(px(v),145,px(v),333,muted if v in (0,10) else rule,1.4,'4 4' if v==10 else 'none')
    for j,(name,desc) in enumerate([('avila','抄写员分类'),('gas','传感器分类')]):
        y=173+99*j
        label(27,y+26,desc,18,fg,630)
        t=data[name]['tests']['D']
        vals=data[name]['metrics']['value']
        xgap=(vals['X']-vals['D'])/unit
        label(183,y+6,'历史代理 · 主项',16,primary,600)
        label(183,y+47,'当批特征 · 诊断',16,extra,600)
        left,right=[px(v) for v in t['interval']]
        line(left,y,right,y,primary,3)
        for x in (left,right):
            line(x,y-6,x,y+6,primary,2)
        svg.append(f'<circle cx="{px(t["mean"])}" cy="{y}" r="6" fill="{primary}"/>')
        svg.append(f'<rect x="{px(xgap)-5}" y="{y+36}" width="10" height="10" fill="{extra}"/>')
        label(960,y+6,'%+.2f'%t['mean'],18,primary,650,'end')
        label(960,y+47,'%+.2f'%xgap,18,extra,650,'end')
        label(1073,y+6,str(t['above10'])+'/48',17,fg,600,'end')
        label(1073,y+47,'未检验',15,muted,400,'end')
    line(27,350,1073,350)
    label(27,383,'圆点和横线为主项均值及按池重抽的 95% 区间。每库至少需要 31 池超过 +10，两个库均未通过。',16,fg)
    label(27,413,'方块只说明预先知道当批查询特征时的表现。它没有读取答案，也不用于推断显著性。',16,muted)
    return '\n'.join(svg+['</g></svg>',''])


for dark in [False,True]:
    name='impact-56'+('-dark' if dark else '')+'.svg'
    (HERE.parents[2]/'assets'/name).write_text(figure(dark),encoding='utf8',newline='\n')
