"""Score one sealed ledger. Does not contact an agent or produce example results."""
import json, random, sys
from pathlib import Path
from collections import Counter
from prepare import HERE, WORK, digest
sys.path.insert(0,str(HERE.parent))
from paired import exact

ARMS=('none','local','localRaw','random','directory','network','raw')
OOS=150
N=28

def require(test,message):
    if not test:
        raise ValueError(message)

def unique(pairs):
    obj=dict(pairs)
    require(len(obj)==len(pairs),'Repeated JSON key')
    return obj

def read(path,expected=None):
    raw=path.read_bytes()
    if expected is not None:
        require(digest(raw)==expected,'Changed '+path.name)
    return json.loads(raw,object_pairs_hook=unique)

def valid(y):
    # -1 = invalid generated answer, -2 = exhausted transport retries.
    return type(y) is int and -2<=y<=OOS

def align(plan,schedule,gold,ledger):
    require(set(ledger)=={'schedule','history','responses'} and ledger['schedule']==plan['schedule'],'Wrong ledger')
    history,responses=ledger['history'],ledger['responses']
    targets={r['uid'] for r in schedule}
    require(len(targets)==len(schedule)==N*182 and targets==set(responses),'Incomplete target set')
    require(len(history)==N*448 and set(history)==set(gold)-targets,'Incomplete history')
    require(all(valid(y) for y in history.values()),'Invalid prior')
    rows=[]
    for r in schedule:
        uid=r['uid']
        preds=responses[uid]
        require(set(preds)==set(ARMS) and all(valid(y) for y in preds.values()),'Missing or invalid cell')
        shared={}
        for a in ARMS:
            card=r['cards'][a]
            if card is not None:
                require(card in history,'Unknown history')
            label=None if card is None else history[card] if a in ('raw','localRaw') else gold[card]
            # One physical call for identical inputs within a query. Differences
            # in model sampling must never masquerade as a treatment effect.
            key=(card,label)
            require(shared.setdefault(key,preds[a])==preds[a],'Identical inputs disagree')
        rows.append(dict(pool=r['pool'],node=r['node'],gold=gold[uid],**preds))
    for i in range(N):
        require(Counter(r['gold'] for r in rows if r['pool']==i)==Counter({**{j:1 for j in range(150)},150:32}),'Wrong pool')
    return rows

def deltas(rows,a,b):
    gains=losses=0
    vector=[0]*N
    for r in rows:
        x=int(r[a]==r['gold'])-int(r[b]==r['gold'])
        gains+=x==1
        losses+=x==-1
        vector[r['pool']]+=x
    return gains,losses,vector

def summary(rows,a,b):
    g,l,v=deltas(rows,a,b)
    return dict(n=len(rows),gains=g,losses=l,net=g-l,pp=100*(g-l)/len(rows),poolDeltas=v)

def bootstrap(vector,n,seed):
    rng=random.Random(seed)
    return sorted(100*sum(rng.choices(vector,k=N))/n for _ in range(10000))

def contrast(rows,a,b):
    core=[r for r in rows if r['gold']!=OOS]
    oos=[r for r in rows if r['gold']==OOS]
    s=summary(core,a,b)
    v=s['poolDeltas']
    interval=bootstrap(v,len(core),13007)
    o=summary(oos,a,b)
    # Any non-OOS result including failures counts as an OOS error.
    adverse=[-x for x in o['poolDeltas']]
    upper=bootstrap(adverse,len(oos),13007)[9499]
    return dict(arm=a,base=b,**s,p=exact(v),intervalPP=[interval[249],interval[9749]],
        leaveOneOutMinPP=100*(sum(v)-max(v))/(len(core)-150),
        oosErrorDeltaPP=-o['pp'],oosErrorUpper95PP=upper,
        netBeforeOverhead={str(cost):s['gains']-cost*s['losses'] for cost in (1,1.5,2)},
        byNode=[summary([r for r in core if r['node']==i],a,b) for i in range(4)],
        byIntent=[sum((r[a]==r['gold'])-(r[b]==r['gold']) for r in core if r['gold']==i) for i in range(150)])

def analyse(rows):
    def endpoint(a):
        ins=[r for r in rows if r['gold']!=OOS]
        oos=[r for r in rows if r['gold']==OOS]
        return dict(correct=sum(r[a]==r['gold'] for r in ins),oosCorrect=sum(r[a]==OOS for r in oos),
            falseAccept=sum(0<=r[a]<OOS for r in oos),falseReject=sum(r[a]==OOS for r in ins),
            invalid=sum(r[a]==-1 for r in rows),transport=sum(r[a]==-2 for r in rows))
    tests=[contrast(rows,a,b) for a,b in [('network','local'),('directory','random'),
                                        ('raw','localRaw'),('network','raw'),('local','localRaw'),
                                        ('network','none'),('directory','network')]]
    permitted=True
    for i,t in enumerate(tests):
        t['confirmatory']=i<2 and permitted
        t['positive']=t['confirmatory'] and t['pp']>0 and t['p']<.05
        permitted=t['positive']
        t['sensitivityPass']=t['leaveOneOutMinPP']>0 and t['oosErrorUpper95PP']<3
    cross=[x-y for x,y in zip(tests[0]['poolDeltas'],tests[2]['poolDeltas'])]
    interval=bootstrap(cross,N*150,13007)
    interaction=dict(confirmatory=False,pp=100*sum(cross)/(N*150),p=exact(cross),
                     intervalPP=[interval[249],interval[9749]],poolDeltas=cross)
    return dict(endpoints={a:endpoint(a) for a in ARMS},comparisons=tests,interaction=interaction)

def main():
    manifest=read(HERE/'panel.json')
    plan=read(HERE/'schedule.json')
    require(plan['panel']==manifest['commitments']['blind'],'Panel mismatch')
    schedule=read(WORK/'schedule.json',plan['schedule'])
    gold=read(WORK/'keys.json',manifest['commitments']['keys'])
    ledger=read(WORK/'observations.json')
    rows=align(plan,schedule,gold,ledger)
    print(json.dumps(analyse(rows),indent=2))

if __name__=='__main__':
    main()
