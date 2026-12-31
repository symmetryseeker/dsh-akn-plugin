"""Post-hoc attribution for the already fixed decisions. No policy is refit."""
from collections import Counter,defaultdict
import json
from pathlib import Path
import sys

HERE=Path(__file__).resolve().parent
def read(f):
    return json.loads((HERE/f).read_bytes())


source=read('panels.json')
run=read('choices.json')
summary=read('summary.json')
counts=defaultdict(Counter)
sums=defaultdict(Counter)
groups=Counter(row[1] for row in source if row[0]==2)
assert len(groups)==115
for row in run['result']:
    i,r,p,q,cell,b,method,_,calls,o,_,_,_,_,base,peer,_,a,private=row
    phase,g,u,_,_,votes,gold=source[i]
    assert phase==2
    if not calls:
        assert base==a==private
        continue
    scores=run['plans'][r][1][cell]
    edge=(scores[method]-scores[b])/4
    assert edge>10 and peer==a
    w=1/(len(groups)*groups[g]*5)
    x,y=votes[p+5][0],votes[q+10][0]
    event=Counter(calls=1,changed=int(a!=base),corrected=int(a==gold!=base),
                  broken=int(a!=gold==base),available=int(base!=gold and gold in (x,y)),
                  first_lost=int(o==gold==base!=a),prior_fix_lost=int(o!=gold==base!=a),
                  first_restored=int(o==a==gold!=base),new_fix=int(o!=gold==a!=base))
    terms=dict(forecast=w*edge,avoided=w*1500*event['first_restored'],
               gains=w*1000*event['new_fix'],lost_first=w*1500*event['first_lost'],
               lost_prior=w*1000*event['prior_fix_lost'],cost=w*2.25)
    terms['realized']=terms['avoided']+terms['gains']-terms['lost_first']-terms['lost_prior']-terms['cost']
    for key in ('all',f'{r}.{cell}'):
        counts[key].update(event)
        sums[key].update(terms)
        sums[key]['mass']+=w

out={}
for key,c in counts.items():
    v=sums[key]
    assert c['broken']==c['first_lost']+c['prior_fix_lost']
    assert c['corrected']==c['first_restored']+c['new_fix']
    out[key]=dict(counts=c,contribution={k:round(x,6) for k,x in v.items()},
                  predicted_per_call=round(v['forecast']/v['mass'],4),
                  realized_per_call=round(v['realized']/v['mass'],4))
assert abs(sums['all']['realized']-summary['all']['paired']['A-B'][0])<.00001
assert abs(sums['all']['mass']-summary['all']['metrics']['A']['request'])<.000001
assert counts['all']['calls']==summary['flow']['asked']
assert counts['all']['changed']==summary['flow']['changed_local']

# Separate raw within-cell calibration from shrinkage, using the same two
# actions and sources that were locked before any test decisions were made.
def check_cells():
    from statistics import mean
    for name,record in out.items():
        if name=='all':
            continue
        receiver,c=map(int,name.split('.'))
        (p,q),table,_=run['plans'][receiver]
        scores=table[c]
        b=max(range(3),key=scores.__getitem__)
        m=max([3,4],key=scores.__getitem__)
        by=defaultdict(list)
        for phase,g,u,_,nn,votes,gold in source:
            if phase!=1:
                continue
            def order(z):
                return [z]+sorted({1,2,3}-{z})
            counts=Counter(order(source[j][2]).index(source[j][6]) for j in nn)
            o,x,y=votes[receiver][0],votes[p+5][0],votes[q+10][0]
            if 2*(counts[0]>=8)+(o==u)!=c:
                continue
            k=order(u)[max(range(3),key=lambda i:counts[i])]
            base=[o,k,u if counts[0]>=8 else o][b]
            peer=x if x==y and x else o
            if m==4 and len({o,x,y})==3:
                peer=x or y
            by[g].append((int(peer==gold)-int(base==gold))*(1500 if o==gold else 1000)-2.25)
        record['historical_groups']=len(by)
        record['historical_items']=sum(map(len,by.values()))
        record['raw_historical']=round(mean(mean(xs) for xs in by.values()),5)
check_cells()
payload=json.dumps(out,indent=2,sort_keys=True)+'\n'
dest=HERE/'accounting.json'
if sys.argv[1:]==['--write']:
    with dest.open('x',encoding='utf8',newline='\n') as f:
        f.write(payload)
else:
    assert __debug__ and not sys.argv[1:] and dest.read_text(encoding='utf8')==payload
print('Reconciled forecast, corrections, displaced answers and read cost')
