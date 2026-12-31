"""Rebuild selected rules and all paired decisions before scoring each task."""
from collections import Counter
from hashlib import sha256
import json
from math import comb,sqrt
from pathlib import Path
from statistics import mean,stdev
import sys

HERE=Path(__file__).resolve().parent
def read(name):
    return json.loads((HERE/name).read_bytes())


meta=read('inputs.json')
log=read('decisions.json')
arms='OBAPQDRSZ'
pairs='A-B A-P A-Q A-O A-D A-R A-S A-Z B-O P-B Q-B D-B R-B'.split()
assert __debug__ and log['header']==arms and len(log['report'])==115
models=range(5)


def delta(o,a,gold):
    return (int(a==gold)-int(o==gold))*(6000 if gold==o else 4000)


def anchors(z,r):
    k1,k5,k15,s=z[:4]
    o=z[r+4]
    return (o,k1,k5,k15,k5 if s>3 else o)


def fire(z,r,base,rule,admit=True,protect=True):
    x,y,m=rule
    o=z[4+r]
    if (protect and base!=o) or not admit or (m==1 and z[3]>3) or (m==2 and z[1]==o):
        return base,0
    t,u=z[9+x],z[14+y]
    return (t if t==u else base),2


def reconstruct(select,admit,r,row):
    def score(f):
        return sum(delta(z[r+4],f(z),z[-1]) for z in select)
    b=max(models,key=lambda i:score(lambda z:anchors(z,r)[i]))
    s=max(models,key=lambda i:score(lambda z:z[19+i]))
    assert (b,s)==(row['b'],row['single'])
    for kind in ('shared','solo'):
        def rule_gain(rule):
            total=0
            for z in select:
                fallback=anchors(z,r)[b]
                a,reads=fire(z,r,fallback,rule)
                total+=delta(fallback,a,z[-1])-reads*9//2
            return total
        candidates=[(r,r,m) for m in range(3)] if kind=='solo' else [
            (x,y,m) for x in models for y in models if len({r,x,y})==3 for m in range(3)]
        win=max(candidates,key=rule_gain)
        plan=row[kind]
        assert list(win)==plan['candidate'] and rule_gain(win)==plan['fit']
        diffs=[]
        for z in admit:
            v,n=fire(z,r,anchors(z,r)[b],win)
            diffs.append(delta(anchors(z,r)[b],v,z[-1])/4-2.25*(n>0))
        v=plan['totals']
        assert [v[k] for k in ['rows','requests','gains','losses']]==[
            len(diffs),sum(x!=0 for x in diffs),diffs.count(997.75),diffs.count(-1502.25)]
        assert (mean(diffs)-stdev(diffs)/sqrt(len(diffs))>10)==plan['pass']


def replay(z,r,row):
    b=anchors(z,r)[row['b']]
    o=z[4+r]
    q,p=row['shared'],row['solo']
    c=q['candidate']
    a=fire(z,r,b,c,q['pass'])
    if o!=b:
        assert a==(b,0)
    matched=fire(z,r,b,[r,r,c[2]],q['pass'])
    assert matched[1]==a[1]
    pool=z[19:24]
    return [(o,0),(b,0),a,fire(z,r,b,p['candidate'],p['pass']),matched,fire(z,r,b,c),
            fire(z,r,b,c,q['pass'],False),(pool[row['single']],0),(Counter(pool).most_common(1)[0][0],4)]


def grade(trace,labels,flow):
    counts=Counter(labels)
    stats={a:Counter() for a in arms}
    for votes,y in zip(trace,labels,strict=True):
        (o,_),(b,_),(a,n)=votes[:3]
        unguarded,calls=votes[6]
        if n:
            flow['requests']+=1
        if b!=o:
            flow['locked']+=1
            flow['prior_corrected']+=int(b==y)
            flow['prior_damaged']+=int(o==y)
            assert (a,n)==(b,0)
            flow['prevented_reads']+=calls
            flow['saved']=flow['saved']+int(b==y!=unguarded)
            flow['missed']=flow['missed']+int(b!=y==unguarded)
        flow['new_gains']+=int(a==y!=b)
        flow['new_losses']+=int(a!=y==b)
        for name,(v,reads) in zip(arms,votes,strict=True):
            s=stats[name]
            s['gain']+=int(v==y!=o)
            s['loss']+=int(v!=y==o)
            s['accuracy']+=int(v==y)
            s['reads']+=reads
            s['balanced']+=(v==y)/(counts[y]*len(counts))
            s['utility']+=delta(o,v,y)/4-reads*1.125
    for name,s in stats.items():
        for k in list(s):
            if k!='balanced':
                s[k]/=len(labels)
    return stats


def average(xs):
    return {a:{k:mean(t[a][k] for t in xs) for k in xs[0][a]} for a in arms}


def effect(xs,key):
    a,b=key.split('-')
    ds=sorted(t[a]['utility']-t[b]['utility'] for t in xs)
    assert len(ds)==23
    wins=sum(x>10+1e-9 for x in ds)
    return dict(avg=mean(ds),median=ds[11],interval=[ds[6],ds[16]],wins=wins,
                losses=sum(x< -1e-9 for x in ds),positive=sum(x>1e-9 for x in ds),
                sign_p=sum(comb(23,i) for i in range(wins,24))/2**23,
                risk_lower=mean(ds)-2.82*stdev(ds)/sqrt(23))


def tidy(x):
    if isinstance(x,float):
        return round(x,8)
    if isinstance(x,dict):
        return {k:tidy(v) for k,v in x.items()}
    if isinstance(x,list):
        return [tidy(v) for v in x]
    return x


def main():
    by_task,receivers,flow={},[[] for r in models],Counter()
    for i,t in enumerate(meta['tasks']):
        select,admit,test=read('panels/'+str(t['id'])+'.json')
        traces=[]
        for r in models:
            row=log['report'][i*5+r]
            assert (row['id'],row['r'])==(t['id'],r)
            reconstruct(select,admit,r,row)
            trace=[replay(z[:-1],r,row) for z in test]
            check=sha256(bytes(x for votes in trace for vote in votes for x in vote)).hexdigest()
            assert check==row['trace']
            assert sum(row['reasons'].values())==len(test)
            assert sum(v[2][1] for v in trace)==2*sum(row['reasons'].get(k,0) for k in ['keep','consensus'])
            traces.append(trace)
            for key in ['shared','solo']:
                flow[key+'_passed']+=row[key]['pass']
        graded=[grade(trace,[z[-1] for z in test],flow) for trace in traces]
        for r in models:
            receivers[r].append(graded[r])
        by_task[t['name']]=average(graded)
    xs=list(by_task.values())
    effects={k:effect(xs,k) for k in pairs}
    protection=[effect(z,'A-B') for z in receivers]
    primary=all(effects[k]['wins']>=17 and effects[k]['avg']>10 for k in pairs[:3])
    passed=[]
    if primary:
        for k in pairs[3:8]:
            if effects[k]['wins']<17 or effects[k]['avg']<=10:
                break
            passed.append(k)
    result=dict(primary=primary,passed=passed,safety=all(t['risk_lower']>=-10 for t in protection),
                tasks=by_task,overall=average(xs),effects=effects,flow=flow,
                receivers={m:dict(levels=average(receivers[i]),paired=protection[i])
                           for i,m in enumerate(meta['models'])})
    payload=json.dumps(tidy(result),sort_keys=True,indent=2)+'\n'
    dest=HERE/'summary.json'
    if sys.argv[1:]==['--write']:
        with dest.open('x',encoding='utf8',newline='\n') as f:
            f.write(payload)
    else:
        assert not sys.argv[1:] and dest.read_text(encoding='utf8')==payload
    print('Verified both screens and every vote trace',primary,passed,result['safety'])


if __name__=='__main__':
    main()
