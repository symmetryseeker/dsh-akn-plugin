"""Paired accuracy contrasts for the fixed historical panels."""
from collections import Counter

def score(rows,arm,base='local'):
    gain=sum(r[arm]==r['gold']!=r[base] for r in rows)
    loss=sum(r[base]==r['gold']!=r[arm] for r in rows)
    return dict(n=len(rows),correct=sum(r[arm]==r['gold'] for r in rows),
        invalid=sum(r[arm] in ('-','-1') for r in rows),gains=gain,losses=loss,net=gain-loss,
        pp=round(100*(gain-loss)/len(rows),4) if rows else None)
def exact(delta):
    distribution=Counter({0:1})
    for x in delta:
        nxt=Counter()
        for total,n in distribution.items():
            nxt[total+x]+=n
            nxt[total-x]+=n
        distribution=nxt
    assert sum(distribution.values())==2**len(delta)
    return sum(n for t,n in distribution.items() if abs(t)>=abs(sum(delta)))/2**len(delta)
def dependence(blocks,arm,base):
    # Join blocks that read the same episode in either arm. The shuffled route
    # and the placebo are not counted as independent replicates of a target.
    id_field={'none':None,'network':'networkID','case':'networkID','raw':'networkID','sham':'shamID','local':'localID'}
    groups=[{idx} for idx in range(len(blocks))]
    seen={}
    for i,rows in enumerate(blocks):
        for r in rows:
            for field in (id_field[arm],id_field[base]):
                if not field or not r[field]:continue
                k=(r.get('ds'),r[field])
                if k in seen:
                    merged=groups[i]|groups[seen[k]]
                    for member in merged:groups[member]=merged
                seen[k]=i
    sizes=[]
    deltas=[]
    for i,g in enumerate(groups):
        if i!=min(g):continue
        sizes.append(len(g))
        deltas.append(sum(score(blocks[j],arm,base)['net'] for j in g))
    assert sum(sizes)==len(blocks)
    return dict(components=len(deltas),largestBatches=max(sizes),deltas=deltas,p=exact(deltas))
