"""Descriptive decomposition of already frozen comparisons in study 82."""
from audit import HERE,meta,locked,read,by_family
from math import comb
from statistics import mean
import json,sys


def report():
    targets=read('targets.json')
    tables=read('summary.json')
    counts={}
    admission=[]
    for t in meta['datasets']:
        name=t['name']
        plan=locked['result'][name]
        n=len(t['groups'])
        m=comb(n-1,2)
        for g in plan['gates']:
            threshold=next(i for i in range(64) if 20*n*3**i<=5**i)
            d=g['wins']+g['losses']
            admission.append((threshold,d,g['delta']>10*g['count'],g['weighted']))
        counts[name]=dict(plans=n,decisions=len(plan['choices'])*n,
                          alternate_pairs=sum(set(p['F'])!=set(p['T']) for p in plan['plans']),
                          different_answers=0,above=0,below=0)
        accounting={k:[0,0] for k in ('FR','FP','WF','FT')}
        def delta(a,b,o,y):
            return (int(a==y)-int(b==y))*(1500 if o==y else 1000)
        for block,y in zip(plan['choices'],targets[name],strict=True):
            for row in block:
                o,p,_,f,w,top=row[:6]
                if f!=top:
                    counts[name]['different_answers']+=1
                    counts[name]['above']+=1500 if f==o else 1000
                    counts[name]['below']-=1500 if top==o else 1000
                for pair,(a,b) in zip(accounting,[(f,row[-1]),(f,[p]*m),(w,[f]*m),(f,[top]*m)],strict=True):
                    for x in b:
                        v=delta(a,x,o,y)
                        accounting[pair][int(v<0)]+=v
        for key,(positive,negative) in accounting.items():
            d=counts[name]['decisions']*m
            counts[name][key]=[positive/d,negative/d]
            data=tables['levels'][name]
            a,b=key
            assert abs((positive+negative)/d-(data[a]['utility']-data[b]['utility']))<1e-6
    def families(fn):
        return by_family({name:fn(d) for name,d in counts.items()})
    ceilings=families(lambda d:d['above']/d['decisions'])
    floors=families(lambda d:d['below']/d['decisions'])
    actual=tables['families']
    for f,v in ceilings.items():
        assert floors[f]-1e-6<=actual[f]['F']-actual[f]['T']<=v+1e-6
    parts={}
    for pair in ('FR','FP','WF','FT'):
        parts[pair]=[round(mean(families(lambda d:d[pair][j]).values()),6) for j in range(2)]
        assert abs(sum(parts[pair])-tables['effects'][pair]['mean'])<2e-6
    return dict(FT_ceiling=ceilings,FT_floor=floors,rows=counts,parts=parts,
                totals={k:sum(d[k] for d in counts.values()) for k in
                        ('plans','decisions','alternate_pairs','different_answers')},
                admission=dict(no_discordance=sum(d==0 for _,d,_,_ in admission),
                               insufficient=sum(d<t for t,d,_,_ in admission),
                               empirical_over=sum(b for _,_,b,_ in admission),
                               admitted=sum(a for _,_,_,a in admission)))


if __name__=='__main__':
    assert __debug__ and sys.argv[1] in ('--write','--check')
    result=report()
    dest=HERE/'diagnostics.json'
    blob=json.dumps(result,sort_keys=True,indent=2)+'\n'
    if sys.argv[1]=='--write':
        with dest.open('x',encoding='utf8',newline='\n') as f:
            f.write(blob)
    assert dest.read_text(encoding='utf8')==blob
    print(result['totals'],result['parts'],result['admission'])
    print('Upper bounds on F-T',result['FT_ceiling'])
