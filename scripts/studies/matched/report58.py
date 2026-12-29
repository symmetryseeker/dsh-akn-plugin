"""Derived tables, exact cost sensitivity, and the public figures."""
import csv
from fractions import Fraction
import io
from common58 import N,Q,A,METHODS,read,check,HERE
from grade58 import DEN,ARMS,TESTS

data=read('results.json')
pools=data['pools']
tests=data['tests']


def prices():
    routes,answers,y=map(read,('decisions.gz','pred.gz','labels.gz'))
    gains=[]
    for i,rows in enumerate(routes):
        truth=sum(y[i]['targets'],[])
        for j,u in enumerate(rows):
            p=u['P']
            def val(k,t):
                z=answers[i][j][k][t]
                return (0 if p[t]==z else 990 if z==truth[t] else -1510 if p[t]==truth[t] else -10)-int(k=='S')
            diff=[sum(val('S',t)-val('T',t) for t in range(b*Q,(b+1)*Q)) for b in range(2)]
            g=u['choice']['G']
            gains.append((diff[g],sum(diff)))
    # The oracle can switch when the price crosses (S-T)/(2Q).
    def advantage(c):
        return sum(v-Q*c-max(0,d-2*Q*c) for v,d in gains)
    size=N*DEN//2
    start=advantage(0)
    assert start==sum(r['value']['G']-r['value']['H'] for r in pools)//2
    private=Fraction(sum(v for v,_ in gains),Q*len(gains))
    assert float(private)==2*tests['G-T']['mean']
    assert start>0 and advantage(private)<=0
    left=Fraction(0)
    for right in sorted({Fraction(d,2*Q) for v,d in gains if d>0}|{private}):
        y1=advantage(right)
        if y1<=0:
            y0=advantage(left)
            root=left+(right-left)*y0/(y0-y1)
            assert advantage(root)==0
            return {'vsH':str(root),'vsT':str(private),'baseGH':str(Fraction(start,size))}
        left=right
    raise AssertionError('no break-even price')


def table(k,rows):
    out=io.StringIO()
    c=csv.writer(out,lineterminator='\n')
    c.writerows(rows)
    (HERE/k).write_text(out.getvalue(),encoding='utf8',newline='\n')


def tables():
    rows=[['arm','accuracy_pct','fixes_per_1000','harms_per_1000','changes_per_1000',
           'peer_pct','value_per_1000',*['value_'+k for k in METHODS]]]
    for k in ARMS:
        m=[sum(r['metrics'][v][k] for r in pools)*mult/(N*DEN)
           for v,mult in zip(('correct','fixes','harms','changes','peers'),(100,1000,1000,1000,100))]
        value=sum(r['value'][k] for r in pools)/(N*DEN)
        a=[sum(r['algorithms'][j][k] for r in pools)*A/(N*DEN) for j in range(A)]
        rows.append([k,*m,value,*a])
    table('metrics.csv',rows)
    rows=[['contrast','mean','lower95','upper95','positive','negative','above10',
           'minimum_leave_one','p','adjusted','pass']]
    for k in TESTS:
        t=tests[k]
        rows.append([k,t['mean'],*t['interval'],t['positive'],t['negative'],t['above10'],
                     t['minLeaveOne'],t['p'],t['adjusted'],t['met']])
    table('contrasts.csv',rows)


def chart(dark):
    bg,fg,sub,grid,accent,harm,highlight,shade=(
        ('#102331','#f4f9fd','#b6c9d9','#3b5366','#67dfce','#ff9d86','#ffd182','#1a3745') if dark else
        ('#ffffff','#142d40','#4a6073','#d8e2eb','#006d63','#ad3927','#925000','#eaf6f5'))
    s=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1120 579" role="img" aria-labelledby="title desc">',
       '<title id="title">配平历史数量和类别后，什么时候值得切换来源？</title>',
       '<desc id="desc">对最优固定来源，按批切换平均增加 55.39。相对本地追加，纯队列增加 77.63，均匀混合后只增加 2.03。强制换用同伴会在本地来源上造成损失。</desc>',
       f'<rect width="1120" height="579" rx="14" fill="{bg}"/>',
       '<g font-family="Segoe UI, Microsoft YaHei, Noto Sans CJK SC, sans-serif" style="font-variant-numeric:tabular-nums">']
    def label(x,y,t,size=16,c=fg,w=400,anchor='start'):
        s.append(f'<text x="{x}" y="{y}" fill="{c}" font-size="{size}" font-weight="{w}" text-anchor="{anchor}">{t}</text>')
    def line(x,y,u,v,c=grid,w=1,dash='none'):
        s.append(f'<line x1="{x}" x2="{u}" y1="{y}" y2="{v}" stroke="{c}" stroke-width="{w}" stroke-dasharray="{dash}"/>')
    def px(x):
        return round(608+1.41*x,2)
    label(28,44,'同样追加 31 条经验，什么时候值得换来源？',27,fg,700)
    label(28,78,'UJI Pen Characters v2   /   60 位书写者，30 个互斥配对   /   3,720 条第二轮输入',17,sub)
    line(28,100,1092,100)
    label(28,130,'每千次效用差',16,sub,600)
    label(990,130,'平均差',16,sub,600,'end')
    label(1091,130,'超过 +10',16,sub,600,'end')
    s.append(f'<rect x="14" y="169" width="1092" height="52" rx="8" fill="{shade}"/>')
    for v in (-200,-100,0,100,200):
        label(px(v),130,str(v) if v<=0 else '+'+str(v),15,sub,550,'middle')
        line(px(v),145,px(v),462,sub if v==0 else grid,1.3)
    line(px(10),145,px(10),462,highlight,1.4,'5 5')
    rows=[('G-H',195,'按批切换 − 最优固定来源'),
          ('G-T',253,'按批切换 − 本地追加'),
          ('M-T',307,'各半混合后切换 − 本地追加'),
          ('away',386,'同伴来源批 · 同伴 − 本地'),
          ('home',439,'本地来源批 · 同伴 − 本地')]
    line(28,344,1092,344)
    for k,y,name in rows:
        t=tests[k]
        v=t['mean']
        c=harm if v<0 else accent if t['met'] else sub
        label(28,y+6,name,18,fg,650 if k=='G-H' else 500)
        l,r=map(px,t['interval'])
        line(l,y,r,y,c,3)
        for x in [l,r]:
            line(x,y-7,x,y+7,c,2)
        s.append(f'<circle cx="{px(v)}" cy="{y}" r="5.5" fill="{c}"/>')
        label(990,y+6,'%+.2f'%v,18,c,700,'end')
        label(1091,y+6,str(t['above10'])+' / 30',17,fg,600,'end')
    line(28,479,1092,479)
    label(28,513,'圆点与横线为均值和按书写者配对重抽的 95% 区间。虚线为 +10。首行为预登记主项。',16,sub)
    label(28,548,'主项有 27 对超过门槛，3 对退步。将两个队列各混入一半其他来源的输入后，切换收益未通过检验。',17,fg,550)
    return '\n'.join(s+['</g></svg>',''])


if __name__=='__main__':
    cost=prices()
    print('Added price per 1000 peer uses at break-even',float(Fraction(cost['vsH'])),float(Fraction(cost['vsT'])))
    check('price.json',cost,'--record-price')
    tables()
    for dark in [False,True]:
        name='matched-58'+('-dark' if dark else '')+'.svg'
        (HERE.parents[2]/'assets'/name).write_text(chart(dark),encoding='utf8',newline='\n')
