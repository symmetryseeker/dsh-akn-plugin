"""Registered paired tests on whole eight-node networks. No time-point replication."""
import json
import sys
from audit import audit
from grade import read_scores
from data import OUT,ARMS,FREQ,UNIT,NAMES
from score import infer,signs  # study 102 paired t procedure


def unpack():
    panels,choices = audit()
    scores = iter(read_scores())
    groups = []
    for (name,_,network),decisions in zip(panels,choices,strict=True):
        group = []
        for r,(row,dec) in enumerate(zip(network,decisions,strict=True)):
            key,_,p = row[:3]
            values = next(scores)
            assert len(values)==11 and all(type(v)==int and 0<=v<=200*UNIT for v in values[:10])
            base,bounded,flags = values[:5],values[5:10],values[10]
            assert len(flags)==5 and all(0<=n<=FREQ[name][0] for f in flags for n in f)
            assert flags[p]==[0,0] and bounded[p]==base[p]
            assert all(abs(z-base[p])<=5*UNIT for z in bounded)
            assert all((x==base[p] or k[1]) and (x==y or k[0]) for x,y,k in zip(bounded,base,flags))
            actions = [a for a,*_ in dec]+[p,dec[0][0]]
            loss = [bounded[a] for a in actions[:4]]+[base[p],base[actions[0]]]
            peers = [sum(slot//4!=r for slot in d[2:]) for d in dec]
            group.append(dict(name=name,key=key,node=r,loss=loss,best=min(bounded),peers=peers,
                      actions=actions,anchor=p,active=[a[1] for a in dec],flags=[flags[a] for a in actions]))
        groups.append(group)
    assert next(scores,None) is None
    return groups


def avg(raw):
    return round(sum(raw)/(len(raw)*UNIT),7)


def describe(rows):
    if not rows:
        return None
    outputs,contrasts = {},{}
    for i,arm in enumerate(ARMS):
        loss = [r['loss'][i] for r in rows]
        gain = [r['loss'][4]-r['loss'][i] for r in rows]
        outputs[arm] = dict(smape=avg(loss),vsAnchor=signs(gain),
            gross=avg([max(v,0) for v in gain]),harm=avg([max(-v,0) for v in gain]),
            maxHarm=round(max(0,-min(gain))/UNIT,7),beyondCap=sum(abs(v)>5*UNIT for v in gain),
            switched=sum(r['actions'][i]!=r['anchor'] for r in rows),
            changed=sum(bool(r['flags'][i][1] or (i==5 and r['flags'][i][0])) for r in rows),
            clamped=sum(r['flags'][i][0]>0 for r in rows) if i<4 else 0,
            stepsClamped=sum(r['flags'][i][0] for r in rows) if i<4 else 0)
        if i:
            d = [r['loss'][i]-r['loss'][0] for r in rows]
            contrasts[arm] = dict(mean=avg(d),**signs(d),
                ceiling=avg([r['loss'][i]-r['best'] for r in rows]))
    return dict(n=len(rows),outputs=outputs,contrasts=contrasts)


def report():
    groups = unpack()
    flat = [r for g in groups for r in g]
    n = len(flat)
    overall = describe(flat)
    for j,a in enumerate(ARMS[1:],1):
        d = [sum(r['loss'][j]-r['loss'][0] for r in g) for g in groups]
        overall['contrasts'][a].update(networks=signs(d),**infer([v/(8*UNIT) for v in d]))
    resources = dict(outerCards=n*4,innerOrigins=n*20,innerScores=n*100,
                     pairedTargets=n*20,heldOutCandidates=n*10,
                     horizonSteps=sum(FREQ[r['name']][0] for r in flat),policies={})
    for j,a in enumerate(ARMS):
        i = j if j<4 else 0
        active = [r['active'][i] if a!='B' else 0 for r in flat]
        peers = [r['peers'][i] if a!='B' else 0 for r in flat]
        resources['policies'][a] = dict(privateReads=n*4,extraReads=n*4 if a!='B' else 0,
                 extraCandidates=n*(32 if a in 'DHU' else (4 if a!='B' else 0)),
                 aboveMargin=sum(active),peerReads=sum(peers),counts=[peers.count(k) for k in range(5)])
    family = {name:describe([r for r in flat if r['name']==name]) for name in NAMES}
    passes = sum(w['passed'] for w in overall['contrasts'].values())
    broad = passes==5 and all(f['contrasts'][a]['mean']>0 for a in 'PH' for f in family.values())
    return dict(networks=len(groups),passes=passes,broad=broad,overall=overall,resources=resources,
                frequencies=family,receivers=[describe([g[r] for g in groups]) for r in range(8)],
                byPeerReads=[describe([r for r in flat if r['peers'][0]==k]) for k in range(5)])


if __name__=='__main__':
    s = report()
    text = json.dumps(s,indent=2,allow_nan=False)+'\n'
    dest = OUT/'summary.json'
    if '--check' in sys.argv:
        assert dest.read_text()==text
    else:
        dest.write_text(text,newline='\n')
    print(s['networks'],'independent network units',s['passes'],'of five tests passed')
    for a,w in s['overall']['contrasts'].items():
        print(a,w['mean'],w['ci95'],w['adjustedP'],w['networks'],w['passed'])
