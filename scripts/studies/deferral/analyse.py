"""Predeclared paired network analysis. No M3 tuning or scoring of new rules."""
import json
import sys
from learn import HERE,ARMS,NAMES,UNIT
from mirror import frozen
from evaluate import scores
from score import infer,signs  # study 102 test at a 0.10 point margin


def cases():
    panels,plans = frozen()
    labels = iter(scores())
    groups = []
    for (freq,_,panel),decisions in zip(panels,plans,strict=True):
        network = []
        for pos,(row,(fixed,gate,raw)) in enumerate(zip(panel,decisions,strict=True)):
            label = next(labels)
            assert len(label)==11 and all(type(v)==int and 0<=v<=200*UNIT for v in label[:10])
            anchor = label[row[2]]
            assert anchor==label[row[2]+5] and all(abs(x-anchor)<=5*UNIT for x in label[5:10])
            d,p,h,f = fixed
            routes = [gate[2],p,h,d,f,raw[2]]
            cost = [label[5+arm[0]] for arm in routes]
            peers = [sum(j//4!=pos for j in arm[2:]) for arm in routes]
            assert peers[1]==0 and peers[4]==3 and cost[0] in cost[1:4]
            network.append(dict(freq=freq,node=pos,leaf=gate[0],source=gate[1],loss=cost,
                                peers=peers,above=[r[1] for r in routes],
                                changed=[label[10][r[0]][1]>0 for r in routes],
                                bound=min(cost[1:4]),anchor=anchor))
        groups.append(network)
    assert next(labels,None) is None
    return groups


def mean(raw):
    return round(sum(raw)/(len(raw)*UNIT),7)


def describe(rows):
    effects = {}
    for i,a in enumerate(ARMS[1:],1):
        delta = [r['loss'][i]-r['loss'][0] for r in rows]
        effects[a] = dict(mean=mean(delta),**signs(delta),
                         gross=mean([max(d,0) for d in delta]),harm=mean([max(-d,0) for d in delta]))
    return dict(n=len(rows),contrasts=effects,source={a:sum(r['source']==a for r in rows) for a in 'PHD'},
                smape={a:mean([r['loss'][i] for r in rows]) for i,a in enumerate(ARMS)})


def report():
    groups = cases()
    flat = [r for g in groups for r in g]
    n = len(flat)
    overall = describe(flat)
    leaves = {k:[r for r in flat if r['leaf']==k] for k in sorted(set(r['leaf'] for r in flat))}
    oracle = sum(min(sum(r['loss'][j] for r in part) for j in range(1,4)) for part in leaves.values())
    for i,a in enumerate(ARMS[1:],1):
        d = [sum(r['loss'][i]-r['loss'][0] for r in g) for g in groups]
        u = sum(r['loss'][i] for r in flat)
        overall['contrasts'][a].update(networks=signs(d),**infer([v/(8*UNIT) for v in d]),
               leafCeiling=round((u-oracle)/(n*UNIT),7),
               individualCeiling=mean([r['loss'][i]-r['bound'] for r in flat]))
    resources = {}
    for i,a in enumerate(ARMS):
        num = [r['peers'][i] for r in flat]
        resources[a] = dict(initialReads=n*4,extraReads=n*4,
            candidateSlots=n*(4 if a in 'PF' else 32),peerReads=sum(num),
            peerCount=[num.count(q) for q in range(5)],aboveMargin=sum(r['above'][i] for r in flat),
            changed=sum(r['changed'][i] for r in flat),vsAnchor=signs([r['anchor']-r['loss'][i] for r in flat]),
            maxHarm=round(max(0,max(r['loss'][i]-r['anchor'] for r in flat))/UNIT,7))
    freq = {f:describe([r for r in flat if r['freq']==f]) for f in NAMES}
    passed = sum(c['passed'] for c in overall['contrasts'].values())
    broad = passed==5 and all(c['contrasts'][a]['mean']>0 for c in freq.values() for a in 'PH')
    return dict(networks=len(groups),passed=passed,broad=broad,failures=0,overall=overall,
                resources=resources,frequencies=freq,
                receivers=[describe([g[i] for g in groups]) for i in range(8)],
                leaves={k:describe(part) for k,part in leaves.items()})


if __name__=='__main__':
    s = report()
    text = json.dumps(s,indent=2,allow_nan=False)+'\n'
    path = HERE/'summary.json'
    if '--check' in sys.argv:
        assert path.read_text()==text
    else:
        path.write_text(text,newline='\n')
    print(s['networks'],'network units,',s['passed'],'of five tests passed')
    for a,w in s['overall']['contrasts'].items():
        print(a,w['mean'],w['ci95'],w['networks'],w['adjustedP'],w['passed'])
