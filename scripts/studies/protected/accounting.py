"""Post-scoring diagnostics for the locked policies. No alternative policy is fitted."""
from collections import Counter
import json
from pathlib import Path
from statistics import mean
import sys

from audit import arms, log, meta, read, replay

HERE=Path(__file__).resolve().parent


def ceiling(votes,left,right):
    """Upper bound in eighths, one common target across all recipients.

    The extra zero score also allows an unmentioned label. This relaxation
    can only raise the maximum. The argument contains no evaluation target.
    """
    values=Counter()
    cost=0
    for panel in votes:
        first=panel[0][0]
        a,r=panel[left]
        b,s=panel[right]
        values[a]+=12000 if a==first else 8000
        values[b]-=12000 if b==first else 8000
        cost+=9*(r-s)
    return max([0,*values.values()])-cost


def exposure(features,plans):
    agg=Counter()
    observations=[]
    for z in features:
        assert len(z)==24
        votes=[replay(z,r,p) for r,p in enumerate(plans)]
        for k in 'BPQ':
            agg[k]+=ceiling(votes,arms.index('A'),arms.index(k))
        for row in votes:
            a,n=row[arms.index('A')]
            b=row[arms.index('B')][0]
            agg['requests']+=n//2
            agg['changes']+=a!=b
        observations.append(votes)
    size=5*len(features)
    return dict(requests=agg['requests'],changes=agg['changes'],
                possible={k:agg[k]>80*size for k in 'BPQ'},
                upper={k:round(agg[k]/(8*size),6) for k in 'BPQ'}),observations


def effects(observations,labels):
    totals=Counter()
    for votes,target in zip(observations,labels,strict=True):
        for row in votes:
            (o,_),(b,_),(a,n)=row[:3]
            r,v=row[arms.index('R')]
            assert o==b or (a==b and n==0)
            totals.update(new_correct=1000*(a==target!=b),new_wrong=1500*(b==target!=a),
                          extra_cost=n*1.125,protected=(1000+500*(o==target))*(a==target!=r),
                          forgone=(1000+500*(o==target))*(r==target!=a),saved_cost=(v-n)*1.125)
    return {k:x/(5*len(labels)) for k,x in totals.items()}


def main():
    assert __debug__
    summary=read('summary.json')
    by={}
    for i,t in enumerate(meta['tasks']):
        test=read('panels/'+str(t['id'])+'.json')[2]
        plans=log['report'][5*i:5*i+5]
        coverage,votes=exposure([z[:-1] for z in test],plans)
        d=effects(votes,[z[-1] for z in test])
        rows=summary['tasks'][t['name']]
        def net(k):
            return rows['A']['utility']-rows[k]['utility']
        assert abs(d['new_correct']-d['new_wrong']-d['extra_cost']-net('B'))<1e-6
        assert abs(d['protected']-d['forgone']+d['saved_cost']-net('R'))<1e-6
        assert all(net(k)<=coverage['upper'][k]+1e-6 for k in 'BPQ')
        by[t['name']]=dict(coverage,terms=d,admitted=sum(p['shared']['pass'] for p in plans))
    report=dict(tasks=by,
                max_wins={k:sum(v['possible'][k] for v in by.values()) for k in 'BPQ'},
                changed_tasks=sum(v['changes']>0 for v in by.values()),
                requested_tasks=sum(v['requests']>0 for v in by.values()),
                means={k:mean(v['terms'][k] for v in by.values()) for k in d})
    payload=json.dumps(report,indent=2,sort_keys=True)+'\n'
    dest=HERE/'accounting.json'
    if sys.argv[1:]==['--write']:
        with dest.open('x',encoding='utf8',newline='\n') as f:
            f.write(payload)
    else:
        assert not sys.argv[1:] and dest.read_text(encoding='utf8')==payload
    print('Verified coverage bounds and realized net utility terms', {k:v for k,v in report.items() if k!='tasks'})


if __name__=='__main__':
    main()
