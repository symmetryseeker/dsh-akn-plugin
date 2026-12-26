"""Independent Python scoring pass over the frozen per-shard retrieval traces.
No JS imports, prediction reads, or external packages. Compare commitments last.
"""
import csv,hashlib,json
from pathlib import Path

ROOT=Path(__file__).resolve().parent
ARMS='local newOnly ring random frozen prefix recent gated recentNewOnly'.split()
PAIRS=[(6,5),(6,3),(7,0),(0,1),(6,8),(6,4),(6,2),(5,3),(7,6)]
digest=lambda b:hashlib.sha256(b).hexdigest()
def commit(x):
    return digest(json.dumps(x,separators=(',',':')).encode())
def random_bits(ds,kind):
    return bytes.fromhex(digest(('aen15/'+ds+'/'+kind).encode()))
def table(ds):
    panel=[{'probe':[],'test':[]} for _ in range(16)]
    link={}
    seen=set()
    raw=(ROOT/(ds+'.csv')).read_text(encoding='utf8')
    for r in csv.DictReader(raw.splitlines()):
        t,n=int(r['epoch']),int(r['receiver'])
        uid=int(r['id'])
        assert (r['role'],uid) not in seen
        seen.add((r['role'],uid))
        menu=[]
        for slot in ('full','new'):
            hits=[]
            for i in range(4):
                field=slot+str(i)
                row=r[field+'ID']
                if row=='-1':
                    hits.append(None)
                    continue
                label=int(r[field+'label'])
                assert link.setdefault(row,(i,label))==(i,label)
                hits.append((-int(r[field+'score']),row,i,label))
            menu.append(hits)
        if t==0:assert menu[0]==menu[1]
        if r['role']=='probe':assert str(uid) not in link
        draw=int.from_bytes(random_bits(ds,'peer/'+str(uid))[:4],'big')%3
        neighbor=[i for i in range(4) if i!=n][draw]
        panel[t][r['role']].append((n,menu,int(r['gold']),neighbor))
    assert not {str(row) for role,row in seen if role=='probe'}.intersection(link)
    assert all(sum(r[0]==j for r in p['probe'])==8 for p in panel for j in range(4))
    return digest(raw.encode()),panel,link

def corruptions(ds,labels,seed):
    changes={}
    for key,(_,label) in labels.items():
        h=random_bits(ds,'noise/'+str(seed)+'/'+key)
        k=10 if ds=='digits' else 77
        if int.from_bytes(h[:4],'big')*5<3*2**32:
            changes[key]=(label+1+int.from_bytes(h[4:8],'big')%(k-1))%k
    return changes

def run(panel,mode,changes,seed):
    history=[[] for _ in range(4)]
    trace=[]
    stats=[]
    for t,p in enumerate(panel):
        faults={'clean':set(),'fixed':{0,1},'rotate':[{0,1},{1,2},{2,3},{0,3}][t//4]}[mode]
        def answer(n,records,peer):
            options=[records[n]]
            if peer>=0:options.append(records[peer])
            win=min((x for x in options if x is not None),default=None)
            if win is None:return -1
            _,row,owner,label=win
            if owner!=n and owner in faults:return changes.get(row,label)
            return label
        def best(n,observations,positive=False):
            if not observations:return -1 if positive else (n+1)%4
            scores=[sum(col) for col in zip(*observations)]
            v=max(scores[i] for i in range(4) if i!=n)
            if positive and v<=0:return -1
            return next(i for i in range(4) if i!=n and scores[i]==v)
        roster=[]
        for n,log in enumerate(history):
            ring=(n+1)%4
            short=best(n,log[-2:])
            roster.append([-1,-1,ring,-1,ring if t<4 else best(n,log[:4]),best(n,log),
                           short,best(n,log[-2:],True),short])
        score={k:[0]*9 for k in ['correct','covered','calls','gains','losses']}
        for n,menu,gold,draw in p['test']:
            peers=roster[n].copy()
            peers[3]=draw
            outputs=[answer(n,menu[int(j in (1,8))],peer) for j,peer in enumerate(peers)]
            trace.append(peers+outputs)
            for j,prediction in enumerate(outputs):
                score['correct'][j]+=prediction==gold
                score['covered'][j]+=prediction>=0
                score['calls'][j]+=peers[j]>=0
            for i,(a,b) in enumerate(PAIRS):
                score['gains'][i]+=outputs[a]==gold!=outputs[b]
                score['losses'][i]+=outputs[b]==gold!=outputs[a]
        stats.append(dict(n=len(p['test']),**score))
        # Apply newly revealed feedback only after scoring this period.
        for n in range(4):
            block=[r for r in p['probe'] if r[0]==n]
            base=sum(answer(n,x[0],-1)==y for _,x,y,_ in block)
            history[n].append([sum(answer(n,x[0],j)==y for _,x,y,_ in block)-base for j in range(4)])
    totals={k:[sum(row[k][a] for row in stats) for a in range(9)] for k in score}
    return dict(seed=seed,decisionHash=commit(trace),feedbackHash=commit(history),totals=totals,epochHash=commit(stats))

def main():
    evidence=json.loads((ROOT/'results.json').read_bytes())
    assert evidence['arms']==ARMS and evidence['pairs']==[[ARMS[a],ARMS[b]] for a,b in PAIRS]
    for ds in ('bank','digits'):
        key,panel,labels=table(ds)
        assert key==evidence['sources'][ds]
        count=0
        changes=[corruptions(ds,labels,s) for s in range(40)]
        for mode in ('clean','fixed','rotate'):
            cases=evidence[ds][mode]['hashes']
            assert len(cases)==(1 if mode=='clean' else 40)
            for seed in range(len(cases)):
                observed=run(panel,mode,changes[seed],seed)
                assert observed==cases[seed],(ds,mode,seed)
                count+=sum(len(p['test']) for p in panel)*len(ARMS)
        print(ds,count,'policy predictions including reused targets. Full trace and probe commitments agree.')

if __name__=='__main__':
    main()
