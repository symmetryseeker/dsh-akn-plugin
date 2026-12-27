"""Reconstruct the feedback, action hashes and scores using the public tables only."""
from pathlib import Path
import csv
import hashlib
import json
import math
import statistics

ROOT=Path(__file__).resolve().parent
report=json.loads((ROOT/'summary.json').read_bytes())
def sha(s):
    return hashlib.sha256(s.encode()).hexdigest()
def digest(x):
    return sha(json.dumps(x,separators=(',',':')))
def draw(path):
    return int(sha(path)[:8],16)
def rows(name,pin):
    s=(ROOT/name).read_text(encoding='utf8')
    assert sha(s)==pin
    return list(csv.DictReader(s.splitlines()))

traces=rows('traces.csv',report['traces'])
arms='local random pooled biased bounded mix ipw uniform arrival ttl prefix adaptive'.split()
nodes=range(4)
times=range(16)
def panel(ds):
    history={}
    grouped=[[([],[]) for n in nodes] for t in times]
    seen=set()
    for row in rows(ds+'.csv',report['pins'][ds]):
        t,n=int(row['epoch']),int(row['self'])
        assert row['row'] not in seen
        seen.add(row['row'])
        hits={}
        for i in nodes:
            key=row['id'+str(i)]
            if key!='-1':
                y=int(row['label'+str(i)])
                assert history.setdefault(key,(i,y))==(i,y)
                hits[i]=(-int(row['score'+str(i)]),key)
        def winner(scope):
            return min((hits[j] for j in scope if j in hits),default=(0,'-1'))[1]
        scope=[winner([n,i]) for i in nodes]+[winner(nodes)]
        assert scope==[row['pair'+str(i)] for i in nodes]+[row['pooled']]
        grouped[t][n][int(row['kind']=='test')].append((int(row['gold']),scope,row['row']))
    assert not seen.intersection(history)
    return history,grouped

def environment(ds,mode,seed,history,grouped):
    base='aen18/'+ds+'/'
    classes=77 if ds=='bank' else 26
    noisy={}
    for key,(_,y) in history.items():
        code=sha(f'{base}noise/{seed}/{key}')
        if int(code[:8],16)<.60*2**32:
            noisy[key]=(y+1+int(code[8:16],16)%(classes-1))%classes
    records,queries=[],[]
    for t in times:
        damaged=[] if mode=='clean' else [0,1] if mode=='fixed' else [t//4,(t//4+1)%4]
        records.append([])
        queries.append([])
        for n,(probes,targets) in enumerate(grouped[t]):
            def label(key):
                if key=='-1':return None
                owner,y=history[key]
                return noisy.get(key,y) if owner!=n and owner in damaged else y
            tail=f'{seed}/{t}/{n}'
            pref,rand,risks,utilities=[],[],[],[]
            for i,(gold,scope,_) in enumerate(probes):
                out=list(map(label,scope[:4]))
                ok=[int(y==gold) for y in out]
                pref.append((4*ok[n]-sum(ok),draw(f'{base}tie/{tail}/{i}')))
                rand.append(draw(f'{base}audit/{tail}/{i}'))
                utilities.append([2 if v>ok[n] else -3 if v<ok[n] else 0 for v in ok])
                risks.append([int(out[n]!=v and out[n] is not None) for v in out])
            order=sorted(range(8),key=pref.__getitem__)
            sample=sorted(range(8),key=rand.__getitem__)
            picks=[i for i in sample if i not in order[:2]][:2]
            feedback=[1 if draw(f'{base}lag/{tail}')<2**31 else 3]+[[] for _ in range(5)]
            for j in nodes:
                val=lambda indices:sum(utilities[i][j] for i in indices)
                p,q=val(order[:2]),val(picks)
                feedback[1].append(val(order[:4]))
                feedback[2].append(val(order[:4])-3*sum(risks[i][j] for i in order[4:]))
                feedback[3].append(p+q)
                feedback[4].append(p+3*q)
                feedback[5].append(2*val(sample[:4]))
            records[t].append(feedback)
            remote=[i for i in nodes if i!=n]
            queries[t].append([(gold,list(map(label,scope)),remote[draw(f'{base}random/{seed}/{key}')%3])
                               for gold,scope,key in targets])
    return records,queries

def decide(records,delay):
    actions=[]
    for t in times:
        actions.append([])
        for n in nodes:
            def time(e):
                return e+(records[e][n][0] if delay=='jitter' else int(delay))
            ready=[e for e in range(t) if time(e)<=t]
            def peer(events,field=4):
                totals=[sum(records[e][n][field][j] for e in events) for j in nodes]
                return totals.index(max(totals)) if max(totals)>0 else n
            choices=[n,-1,4]+[peer(ready[-2:],i) for i in range(1,6)]
            choices.extend([peer(sorted(ready,key=lambda e:(time(e),e))[-2:]),
                            peer([e for e in ready if t-e<=2]),peer(ready)])
            scores={i:sum(records[e][n][4][actions[e][n][i]] for e in ready[-4:])
                    for i in (0,9,6,10,8)}
            choices.append(choices[max(scores,key=scores.get)])
            actions[t].append(choices)
    return actions

def counts(queries):
    for t in times:
        for n in nodes:
            out={j:[0]*5 for j in range(-1,5)}
            for y,p,r in queries[t][n]:
                for key,a in out.items():
                    guess=p[key if key>=0 else r]
                    a[0]+=guess==y
                    a[1]+=guess is None
                    a[2]+=guess==y and p[n]!=y
                    a[3]+=guess!=y and p[n]==y
                    a[4]+=key not in (n,4)
            yield t,n,out

def verify(ds,mode):
    all_stats={d:[] for d in ('1','3','jitter')}
    for seed in range(40):
        records,queries=environment(ds,mode,seed,history,grouped)
        feedback=digest(records)
        actions={d:decide(records,d) for d in all_stats}
        table=list(counts(queries))
        for d,groups in all_stats.items():
            trace=next(source)
            assert [trace[k] for k in ('dataset','mode','seed','delay')]==[ds,mode,str(seed),d]
            assert trace['feedback']==feedback and trace['decisions']==digest(actions[d])
            stats={}
            for i,arm in enumerate(arms):
                c,m,g,l,r=map(sum,zip(*(out[actions[d][t][n][i]] for t,n,out in table)))
                u=g-1.5*l
                assert u==float(trace[arm])
                probes=1536 if i>=3 else 0
                stats[arm]=dict(correct=c,noMatch=m,gains=g,losses=l,remote=r,probes=probes,
                    accuracy=c/(2048 if ds=='bank' else 4000),U=u,net01=u-(r+probes)/100)
            groups.append(stats)
    for d,groups in all_stats.items():
        ref=report['grid']['/'.join((ds,mode,d))]
        for arm in arms:
            for metric in groups[0][arm]:
                assert abs(statistics.mean(s[arm][metric] for s in groups)-ref['stats'][arm][metric])<5.0001e-7
        for pair,vals in ref['contrasts'].items():
            a,b=pair.split('-')
            u=[s[a]['U']-s[b]['U'] for s in groups]
            net=statistics.mean(s[a]['net01']-s[b]['net01'] for s in groups)
            assert math.isclose(net,vals['net01'],abs_tol=1e-6)
            assert [vals[k] for k in ('delta','wins','ties','min','max')]==[
                statistics.mean(u),sum(x>0 for x in u),u.count(0),min(u),max(u)]
    print(ds,mode,'120 paired runs verified')

assert len(traces)==720
source=iter(traces)
for ds in ('bank','letter'):
    history,grouped=panel(ds)
    for mode in ('clean','fixed','rotate'):
        verify(ds,mode)
assert next(source,None) is None
for i,(pair,delay) in enumerate([('ipw-biased',1),('ttl-ipw','jitter'),
                                 ('adaptive-ipw','jitter'),('adaptive-local','jitter')],18):
    gate=report['gates'][str(i)]
    assert gate['test']==pair and gate['delay']==delay
    for ds,details in gate['details'].items():
        ref=report['grid'][f'{ds}/rotate/{delay}']
        contrast=ref['contrasts'][pair]
        u=ref['stats'][pair.split('-')[0]]['U']
        delta,wins=contrast['delta'],contrast['wins']
        assert details=={'delta':delta,'wins':wins,'U':u,'pass':u>0 and delta>0 and wins>=32}
    assert gate['pass']==all(v['pass'] for v in gate['details'].values())
print('Verified all 720 feedback and routing traces, 8640 scores, summaries and four gates.')
