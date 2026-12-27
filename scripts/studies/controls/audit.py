"""Independent standard-library check of the nine arms and paired comparisons."""
import csv
import json
import hashlib
import statistics
from pathlib import Path

here=Path(__file__).resolve().parent
report=json.loads((here/'summary.json').read_bytes())
def sha(s):
    return hashlib.sha256(s.encode()).hexdigest()
def rows(name,digest):
    text=(here/name).read_text(encoding='utf-8')
    assert sha(text)==digest
    return csv.DictReader(text.splitlines())
def close(x,y):
    assert abs(x-y)<1e-7,(x,y)
def mean(xs):
    return statistics.mean(xs)

arms='local local3 bounded matched volume full full3 screened3 copy'.split()
times=range(16)
nodes=range(4)
def read(ds):
    panel=[[dict(probe=[],test=[]) for _ in nodes] for _ in times]
    history={}
    for r in rows(ds+'.csv',report['pins'][ds]):
        t,n=int(r['epoch']),int(r['self'])
        hits=[]
        for j in nodes:
            for k in range(3):
                i,d,y=[int(r[f'{field}{j}_{k}']) for field in ('id','distance','y')]
                assert history.setdefault(i,(j,y))==(j,y)
                hits.append((d,i,j))
        ranked=[i for d,i,j in sorted(hits)]
        pair=[next(i for i in ranked if history[i][0] in (n,j)) for j in nodes]
        own=[i for i in ranked if history[i][0]==n]
        panel[t][n][r['kind']].append((int(r['gold']),ranked,pair,own))
    return panel,history
def run(ds,mode,seed,trace,panel,history):
    base='aen22/'+ds+'/'
    def number(s):
        return int(sha(base+s)[:8],16)
    noise=int(mode[-2:])/100
    classes=6 if ds=='sat' else 10
    bad={}
    labels={i:y for i,(j,y) in history.items()}
    for i,y in labels.items():
        h=sha(base+f'noise/{seed}/{i}')
        if int(h[:8],16)<noise*2**32:
            bad[i]=(y+1+int(h[8:16],16)%(classes-1))%classes
    def source(t,n):
        start=t//4 if mode.startswith('rotate') else 0
        return labels|{i:y for i,y in bad.items() if history[i][0]!=n and (history[i][0]-start)%4<2}
    actions=[]
    feedback=[[] for n in nodes]
    for t in times:
        actions.append([])
        for n in nodes:
            past=[v for arrival,v in feedback[n] if arrival<=t][-2:]
            vals=[sum(v[j] for v in past) for j in nodes]
            peer=vals.index(max(vals)) if max(vals)>0 else n
            actions[t].append([peer]+[j for j in nodes if j==n or vals[j]>0])
            tail=f'{seed}/{t}/{n}'
            predictions=source(t,n)
            prefer=[]
            for k,(gold,_,pair,_) in enumerate(panel[t][n]['probe']):
                out=[predictions[i] for i in pair]
                prefer.append((4*(out[n]==gold)-out.count(gold),number(f'tie/{tail}/{k}'),k,out,gold))
            scores=[0]*4
            for index,(_,_,_,out,y) in enumerate(sorted(prefer)):
                for j in nodes:
                    if out[j]==out[n]:continue
                    if index>=4 or out[n]==y:scores[j]-=3
                    elif out[j]==y:scores[j]+=2
            lag=1 if number('lag/'+tail)<2**31 else 3
            feedback[n].append((t+lag,scores))
    assert sha(json.dumps(actions,separators=(',',':')))==trace['actions']

    N=0
    remote=0
    flips={a:[0,0] for a in arms}
    before=0
    for t in times:
        for n in nodes:
            peer,*available=actions[t][n]
            pred=source(t,n)
            def majority(ids):
                a,b,c=map(pred.get,ids[:3])
                if a==b or a==c:return a
                if b==c:return b
                return a
            for gold,ranked,pair,own in panel[t][n]['test']:
                N+=1
                remote+=peer!=n
                base_ok=pred[own[0]]==gold
                before+=base_ok
                keep=[i for i in ranked if history[i][0] in available]
                copy=next(i for i in ranked if history[i][0] in (n,peer))
                assert copy==pair[peer]
                for arm,out in (('local3',majority(own)),('bounded',pred[pair[peer]]),
                                ('full',pred[ranked[0]]),('full3',majority(ranked)),
                                ('screened3',majority(keep)),('copy',pred[copy])):
                    flips[arm][int(base_ok)]+=(out==gold)!=base_ok
                alternatives=sum((pred[pair[j]]==gold)!=base_ok for j in nodes if j!=n)
                flips['volume'][int(base_ok)]+=alternatives
                if peer!=n:flips['matched'][int(base_ok)]+=alternatives
    assert N==(2000 if ds=='sat' else 3498)
    result={}
    for k,(g,l) in flips.items():
        w={'volume':remote/(3*N),'matched':1/3}.get(k,1)
        g,l=g*w,l*w
        r=remote if k in ('bounded','matched','volume') else 0
        probes=1536 if k in ('bounded','matched','volume','copy','screened3') else 0
        u=g-1.5*l
        v=u-(r+probes)/100
        close(v,float(trace[k]))
        result[k]=dict(correct=before+g-l,gains=g,losses=l,remote=r,probes=probes,
            accuracy=(before+g-l)/N,U=u,V=v,freeCopy=u if k in ('copy','screened3') else v)
    return result

traces=iter(rows('traces.csv',report['traces']))
for ds in ('sat','pen'):
    panel,history=read(ds)
    for mode in ('rotate60','rotate00','rotate10','rotate30','fixed60'):
        ref=report['grid'][ds+'/'+mode]
        batch=[]
        for seed in range(40):
            trace=next(traces)
            assert (ds,mode,str(seed))==(trace['ds'],trace['mode'],trace['seed'])
            batch.append(run(ds,mode,seed,trace,panel,history))
        for k in arms:
            for metric in batch[0][k]:
                close(mean(r[k][metric] for r in batch),ref['stats'][k][metric])
        for pair,c in ref['comparisons'].items():
            a,b=pair.split('-')
            v=[r[a]['V']-r[b]['V'] for r in batch]
            assert c['wins']==sum(x>1e-9 for x in v) and c['ties']==sum(abs(x)<1e-9 for x in v)
            for k,f in [('min',min),('max',max),('delta',mean)]:close(c[k],f(v))
            for k,f in [('zeroPrice','U'),('freeCopy','freeCopy')]:
                close(c[k],mean(r[a][f]-r[b][f] for r in batch))
        print(ds,mode,'verified')
assert next(traces,None) is None
for i,key in enumerate(['bounded-local','bounded-matched','bounded-full3'],22):
    gate=report['gates'][str(i)]
    assert gate['k']==key
    for ds in ('sat','pen'):
        r=report['grid'][ds+'/rotate60']
        v=r['stats']['bounded']['V']
        c=r['comparisons'][key]
        assert gate['details'][ds]==dict(V=v,delta=c['delta'],wins=c['wins'],
            **{'pass':v>0 and c['delta']>0 and c['wins']>=32})
    assert gate['pass']==all(v['pass'] for v in gate['details'].values())
print('400 paired runs, 3600 scores, action traces, decompositions and three gates verified.')
