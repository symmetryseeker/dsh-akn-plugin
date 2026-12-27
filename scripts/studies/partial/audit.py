"""Second implementation of routing and scoring over frozen neighbors.
Also decomposes bounded-minus-observed utility after the primary replay.
"""
from collections import Counter
from pathlib import Path
import csv, hashlib, json, sys

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'drift'))
from verify import table, corruptions, commit
NODES=range(4)
NAMES=['local','gated','weighted','coarse','bounded']

def load():
    _,archive,labels=table('bank')
    streams=[[dict(probe=[],test=[]) for _ in NODES] for _ in range(16)]
    for t,period in enumerate(archive):
        for n,menu,gold,_ in period['probe']:
            streams[t][n]['probe'].append((menu[0],gold))
    seen=set()
    with (HERE/'targets.csv').open(encoding='utf8',newline='') as f:
        for r in csv.DictReader(f):
            assert r['id'] not in seen
            seen.add(r['id'])
            hits=[]
            for i in NODES:
                key=r[f'{i}_id']
                if key=='-1':
                    hits.append(None)
                    continue
                y=int(r[f'{i}_label'])
                assert labels.setdefault(key,(i,y))==(i,y)
                hits.append((-int(r[f'{i}_score']),key,i,y))
            streams[int(r['epoch'])][int(r['receiver'])]['test'].append((hits,int(r['gold'])))
    assert len(seen)==3072 and not set(labels).intersection(seen)
    return streams,labels

def make_blocks(rows,mode,changes,seed):
    def decision(candidates,peer,n,t):
        x=min((candidates[i] for i in {n,peer} if candidates[i] is not None),default=None)
        if x is None:return None
        _,key,i,y=x
        offset=t//4 if mode=='rotate' else 0
        if mode!='clean' and i!=n and (i-offset)%4 in (0,1):
            return changes.get(key,y)
        return y
    def block(t,n,group):
        sums=[Counter() for _ in NODES]
        probes=[]
        for role in ('test','probe'):
            for z,(hits,label) in enumerate(group[role]):
                y=[decision(hits,j,n,t) for j in NODES]
                d=[int(a==label)-int(y[n]==label) for a in y]
                if role=='test':
                    for j,s in enumerate(sums):
                        s['correct']+=y[j]==label
                        s['noMatch']+=y[j] is None
                        s['gains']+=d[j]>0
                        s['losses']+=d[j]<0
                else:
                    tag=hashlib.sha256(f'aen17/mask/{seed}/{t}/{n}/{z}'.encode()).hexdigest()
                    probes.append((tag,d,y))
        return probes,sums
    return [[block(t,n,group) for n,group in enumerate(epoch)] for t,epoch in enumerate(rows)]

def scores(n,records,setting):
    out=[[0]*4 for _ in range(5)]
    full=[0]*4
    order=sorted(records,key=lambda e:(-sum(e[1]) if setting=='positiveHalf' else 0,e[0]))
    for k,(_,d,answers) in enumerate(order):
        for j in NODES:
            weight=d[j]*2 if d[j]>=0 else d[j]*3
            full[j]+=weight
            if k<4 or setting=='full':
                for a in (2,3,4):out[a][j]+=weight
                out[1][j]+=d[j]
            else:
                out[3][j]-=3
                if answers[n] is not None and answers[n]!=answers[j]:out[4][j]-=3
    return out,full

def evaluate(blocks,setting,lag):
    windows=[[scores(n,group[0],setting) for n,group in enumerate(epoch)] for epoch in blocks]
    totals=[Counter() for _ in NAMES]
    decisions=[]
    rejected=switched=0
    for t,epoch in enumerate(blocks):
        choices=[]
        for n,(_,outcomes) in enumerate(epoch):
            arrived=[windows[i][n] for i in (t-lag-1,t-lag) if i>=0]
            edges=[]
            utility=[]
            for a,stat in enumerate(totals):
                values=[sum(x[a][j] for x,_ in arrived) for j in NODES]
                j=values.index(max(values)) if max(values)>0 else n
                edges.append(j if j!=n else None)
                stat.update(outcomes[j])
                u=outcomes[j]['gains']-1.5*outcomes[j]['losses']
                utility.append(u)
                if j!=n:
                    stat['chosen']+=1
                    stat['probeNonpositive']+=sum(y[j] for _,y in arrived)<=0
                    stat['testNonpositive']+=u<=0
            choices.append(edges)
            if edges[4]!=edges[2]:
                assert edges[2] is not None
                if edges[4] is None:rejected+=utility[4]-utility[2]
                else:switched+=utility[4]-utility[2]
        decisions.append(choices)
    for s in totals:
        s['utility']=s['gains']-1.5*s['losses']
    assert rejected+switched==totals[4]['utility']-totals[2]['utility']
    retain=totals[4]['chosen']/totals[2]['chosen'] if totals[2]['chosen'] else 0
    return [commit(decisions),*[s['utility'] for s in totals]],totals,[rejected,switched,retain*totals[2]['utility']]

def main():
    report=json.loads((HERE/'results.json').read_bytes())
    rows,labels=load()
    assert report['names']==NAMES
    diagnostic={}
    checked=0
    for mode in ('clean','fixed','rotate'):
        runs=[make_blocks(rows,mode,corruptions('bank',labels,s),s) for s in range(1 if mode=='clean' else 40)]
        for setting in ('full','randomHalf','positiveHalf'):
            for lag in (1,3):
                key=f'{mode}/{setting}/{lag}'
                ref=report['grid'][key]
                hist=[Counter() for _ in NAMES]
                parts=[]
                for seed,blocks in enumerate(runs):
                    trace,stats,change=evaluate(blocks,setting,lag)
                    assert ref['seedTable'][seed]==[seed,*trace],(key,seed)
                    for a,s in enumerate(stats):hist[a].update(s)
                    parts.append(change)
                    checked+=1
                for name,s in zip(NAMES,hist):
                    for f in ('correct','gains','losses','utility','noMatch','chosen','probeNonpositive','testNonpositive'):
                        assert ref['arms'][name][f]==s[f]/len(runs),(key,name,f)
                diagnostic[key]=dict(zip(['skipEffect','reselectEffect','randomRetentionExpectedUtility'],
                    [round(sum(x)/len(x),6) for x in zip(*parts)]))
    assert checked==486
    out=HERE/'diagnostic.json'
    if '--write' in sys.argv:
        with out.open('x',encoding='utf8',newline='\n') as f:
            json.dump(diagnostic,f,indent=2)
            f.write('\n')
    assert json.loads(out.read_bytes())==diagnostic
    print('Python verified',checked,'runs. Primary post-hoc decomposition:',diagnostic['rotate/positiveHalf/1'])

if __name__=='__main__':
    main()
