"""Offline routing and truth-free limits. Uses no evaluation labels."""
import json
from ledger57 import HERE,WIDTH,COL,Q,UNIT,read,blocks,check,sha

SEALED=['inputs.json','messages.gz','exchange.json','plans.gz','pred.gz','limits.json']


def lock():
    return {k:sha((HERE/k).read_bytes()) for k in SEALED}


def inspect(packet,plans,b,m):
    fixed=dict.fromkeys('IBVD',0)
    counts=[0]*4  # conflicts, retrievals, votes, pivotal substitutions
    changes=[0]*4
    for a,record in enumerate(plans):
        local,hits,votes=(record[k] for k in ('local','hits','votes'))
        assert len(local)==len(hits)==len(votes)==36
        for c,item in enumerate(record['choices']):
            view=[g if s==c else y for s,source in enumerate(packet) for g,y in source[6:]]
            wrong=lambda j:view[j]!=packet[j//12][j%12+6][1]
            impact=item['impact']
            for j in range(36):
                assert 0<=impact[j]<=votes[j]<=hits[j]<=Q
                if view[j]==local[j]:
                    assert impact[j]==0
                    continue
                if a in (0,3):
                    assert impact[j]==votes[j]
                for k,value in enumerate([1,hits[j],votes[j],impact[j]]):
                    counts[k]+=value
            for k,w in dict(I=impact,B=hits,V=votes,D=[0]*36).items():
                order=[]
                for s in range(3):
                    r=range(12*s,12*s+12)
                    diff=sorted((j for j in r if view[j]!=local[j]),key=lambda j:-w[j])
                    order.append(diff+[j for j in r if view[j]==local[j]])
                ids=[v[0] for v in order]
                bad=[j//12 for j in ids if wrong(j)]
                ids+=order[bad[0]][1:4] if bad else [v[1] for v in order]
                assert item['requests'][k]==ids and len(set(ids))==6
                fixed[k]+=sum(map(wrong,ids))
            if a in (0,3):
                assert item['requests']['I']==item['requests']['V']
    low=high=0
    for j in range(Q):
        w=[0]*m
        constant=0
        for a in range(4):
            off=(a*Q+j)*WIDTH
            p=b[off]
            for c in range(3):
                z,r=b[off+COL['I']+c],b[off+COL['B']+c]
                if a in (0,3):
                    assert z==b[off+COL['V']+c]
                if z==r:
                    continue
                changes[a]+=1
                change=int(z!=p)-int(r!=p)
                w[z]+=1000
                w[r]-=1000
                w[p]-=500*change
                constant-=10*change
        low+=constant+min(w)
        high+=constant+max(w)
    return dict(fixed=fixed,counts=counts,changes=changes,low=low,high=high)


if __name__=='__main__':
    assert sha(read('messages.gz'))==read('exchange.json')['readback']
    messages,plans=(json.loads(read(k+'.gz')) for k in ('messages','plans'))
    limits={}
    for name,i,b,m in blocks():
        limits.setdefault(name,[]).append(inspect(messages[name][i],plans[name][i],b,m))
    check('limits.json',limits,'--freeze')
    check('lock.json',lock(),'--freeze')
    for name,rows in limits.items():
        print(name,'pools with upper bound above +10',sum(r['high']>10*UNIT for r in rows),
              'changes',sum(sum(r['changes']) for r in rows))
