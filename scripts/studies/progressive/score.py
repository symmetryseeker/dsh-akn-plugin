"""Registered development accounting. No new test targets or online agent outcomes."""
from math import comb
from statistics import mean,median
from replay import ARMS,PANEL,read,groups,save,check_pins
import sys


def evaluate(cases,ys):
    rows=[(r,ys[j]) for c in cases for j,r in enumerate(c['rows'])]
    n=len(rows)
    controls={}
    for pos,name in enumerate(['full','serial','progressive']):
        traces=[r[4][pos] for r,y in rows]
        controls[name]=dict(bytes=mean(z for z,path in traces),requests=mean(len(path) for z,path in traces),
            peers=mean(len(set(a//3 for a in path)) for z,path in traces),max_bytes=max(z for z,path in traces),
            max_requests=max(len(path) for z,path in traces))
    wire={k:1-controls['progressive']['bytes']/controls[k]['bytes'] for k in ['full','serial']}
    wire['more']=mean(int(row[4][2][0]>row[4][1][0]) for row,y in rows)
    wire['extra_requests']=controls['progressive']['requests']-controls['serial']['requests']
    wire['bytes_saved']=controls['serial']['bytes']-controls['progressive']['bytes']
    changed=sum(set(row[0])!=set(case['T']) for case in cases for row in case['rows'])
    silent=sum(4*r[1]<=9*r[2] for r,y in rows)
    levels={}
    for a,arm in enumerate(ARMS):
        right=gain=loss=den=0
        for (_,_,_,answers,_),y in rows:
            preds=answers[a] if arm=='R' else [answers[a]]
            o=answers[0]
            hits=preds.count(y)
            den+=len(preds)
            right+=hits
            gain+=hits if o!=y else 0
            loss+=len(preds)-hits if o==y else 0
        cost=0 if arm=='O' else 2.25*(1-silent/n if arm=='S' else 1)
        levels[arm]=dict(accuracy=right/den,gain=gain/den,loss=loss/den,cost=cost,
                         utility=(1000*gain-1500*loss)/den-cost)
    return dict(count=n,silent=silent,changed=changed,control=controls,wire=wire,levels=levels)


def effects(d,margin):
    vals=sorted(d.values())
    good=sum(v>margin+1e-9 for v in vals)
    return dict(mean=mean(vals),median=median(vals),interval=[vals[2],vals[9]],worst=vals[0],over=good,
                negative=sum(v< -1e-9 for v in vals),reference_tail=sum(comb(12,i) for i in range(good,13))/4096)


def main():
    check_pins()
    routes=read('routes.json')['results']
    opportunity=read('opportunity.json')
    tasks=read('../channels/inputs.json')['datasets']
    datasets,negative={},[]
    for t in tasks:
        name=t['name']
        labels=read(PANEL+name+'.json')['admission']
        cases=routes[name]['cases']
        assert len(labels)==t['counts'][2] and all(0<=v<t['classes'] for v in labels)
        assert all(len(c['rows'])==len(labels) for c in cases)
        datasets[name]=evaluate(cases,labels)
        for i,c in enumerate(cases):
            levels=evaluate([c],labels)['levels']
            negative.append(dict(name=name,receiver=i,DT=levels['D']['utility']-levels['T']['utility'],
                                 SD=levels['S']['utility']-levels['D']['utility']))
    def family(fn):
        return groups(tasks,{k:fn(v) for k,v in datasets.items()})
    def macro(fn):
        return mean(family(fn).values())
    wire={a:family(lambda d:d['wire'][a]) for a in ('full','serial','more','extra_requests','bytes_saved')}
    levels={a:{k:macro(lambda d:d['levels'][a][k]) for k in ('utility','gain','loss','accuracy','cost')} for a in ARMS}
    paths={a:{k:macro(lambda d:d['control'][a][k]) for k in ('peers','bytes','requests')} for a in ('full','serial','progressive')}
    utility={pair:family(lambda d:d['levels'][pair[0]]['utility']-d['levels'][pair[1]]['utility'])
             for pair in ('DT','DF','DV','DP','DR','DO','SD','ST','SO')}
    for name,z in utility['DT'].items():
        assert z<=opportunity['families'][name]+1e-7
    primary=effects(wire['serial'],0.10)
    return dict(datasets=datasets,receivers=negative,paths=paths,levels=levels,wire=wire,utility=utility,
                differences={a:effects(v,10) for a,v in utility.items()},
                diagnostics=dict(full=effects(wire['full'],0.10),silent=macro(lambda d:d['silent']/d['count']),
                                 overrun=mean(wire['more'].values())),
                primary=primary,wire_gate=primary['over']>=10,opportunity_gate=opportunity['possible']>=10)


if __name__=='__main__':
    assert __debug__ and sys.argv[1] in ('--write','--check')
    result=main()
    save('summary.json',result,sys.argv[1]=='--write')
    print('Development screen, wire and D-T opportunity',result['wire_gate'],result['opportunity_gate'])
