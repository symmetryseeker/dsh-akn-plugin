"""Score a local run, or recheck the outcome-only publication without model access."""
import argparse
import csv
import hashlib
import itertools
import json
import random
from collections import Counter,defaultdict
from pathlib import Path

ARMS=['local','hop','flood','verified']
MODELS=['qwen2.5-14B','qwen3-32b','qwen3-8b','gpt-6.2-sol']
METRICS=['valid','component','queue','joint']
HERE=Path(__file__).resolve().parent
def load(path):
    return json.loads(path.read_text(encoding='utf8'))

def digest(s):
    return hashlib.sha256(s.encode()).hexdigest()

def pack(root,out):
    requests={x['id']:x for x in map(json.loads,(root/'calls.jsonl').read_text(encoding='utf8').splitlines())}
    usage={}
    for a in ARMS:
        group=[requests[q] for _,_,arm,_,q in load(root/'network.json')['inputs'] if a==arm]
        assert len(group)==84
        usage[a]=dict(requests=len(group),inputs=sum(x['input'] for x in group),outputs=sum(x['output'] for x in group),
                      invalid_batches=sum(not x['results'][0] for x in group))
    (out/'usage.json').write_text(json.dumps(usage,indent=2)+'\n',encoding='utf8',newline='\n')
    single=(root/'single.csv').read_text(encoding='utf8')
    assert digest(single)==load(root/'single-audit.json')['scores']
    (out/'single.csv').write_text(single,encoding='utf8',newline='\n')
    for name,file,audit,fields in [
        ('primary','scores.csv','audit.json',['batch','fault']+METRICS),
        ('diagnostic','diagnostic.csv','diagnostic-audit.json',['defer','valid','component','joint'])]:
        data=(root/file).read_text(encoding='utf8')
        assert digest(data)==load(root/audit)['scores']
        rows=list(csv.DictReader(data.splitlines()))
        keys=['repo','scope','item','node','arm']+fields
        with (out/(name+'.csv')).open('w',encoding='utf8',newline='') as f:
            writer=csv.DictWriter(f,fieldnames=keys,extrasaction='ignore',lineterminator='\n')
            writer.writeheader()
            writer.writerows(rows)

def paired(rows,diag=False):
    index=defaultdict(dict)
    for row in rows:
        k=(row['repo'],row['scope'],row['item'],int(row['node']))
        arm=row['arm']
        assert arm in ARMS and arm not in index[k]
        fields=['defer','valid','component','joint'] if diag else ['fault']+METRICS
        x={f:int(row[f]) for f in fields}
        assert set(x.values())<={0,1}
        assert x['joint']<=x['component']<=x['valid']
        if not diag:
            assert x['queue']<=x['valid'] and x['joint']==x['component']*x['queue']
        else:
            assert not (x['joint'] and x['defer'])
        index[k][arm]=x
    expected=144 if diag else 672
    assert len(index)==expected
    assert all(set(v)==set(ARMS) for v in index.values())
    assert all({k[3] for k in index if k[2]==i}==set(range(4)) for i in {k[2] for k in index})
    assert len({k[0]for k in index})==6 and len({k[1]for k in index})==9
    return index

def tally(idx):
    return {a:dict(n=len(idx),**{f:sum(row[a][f] for row in idx.values()) for f in next(iter(idx.values()))[a]}) for a in ARMS}

def quantile(xs,q):
    u=q*(len(xs)-1)
    j=int(u)
    return round(xs[j]+(u-j)*(xs[j+1]-xs[j]),3)

def effect(index,a,b,field='joint'):
    by=defaultdict(Counter)
    wins=losses=valid=gain=0
    for k,r in index.items():
        d=r[a][field]-r[b][field]
        wins+=d>0
        losses+=d<0
        by[k[0]]['n']+=1
        by[k[0]]['delta']+=d
        if r[a]['valid'] and r[b]['valid']:
            valid+=1
            gain+=d
    stats=[(by[k]['delta'],by[k]['n']) for k in sorted(by)]
    observed=wins-losses
    flips=[sum(sign*d for sign,(d,_) in zip(s,stats)) for s in itertools.product((-1,1),repeat=len(stats))]
    extreme=sum(abs(x)>=abs(observed) for x in flips)
    rng=random.Random(7107)
    def sample():
        draw=rng.choices(stats,k=len(stats))
        return 100*sum(d for d,n in draw)/sum(n for d,n in draw)
    boot=sorted(sample() for _ in range(10000))
    return dict(n=len(index),wins=wins,losses=losses,net=observed,pp=round(100*observed/len(index),3),
                low=quantile(boot,.025),high=quantile(boot,.975),p=extreme/len(flips),extreme=extreme,
                permutations=len(flips),co_valid=valid,co_valid_gain=gain,
                by_repo={k:by[k]['delta'] for k in sorted(by)})

def analyse(path):
    def get(name):
        with (path/(name+'.csv')).open(encoding='utf8',newline='') as f:
            return paired(csv.DictReader(f),name=='diagnostic')
    idx=get('primary')
    diag=get('diagnostic')
    single=defaultdict(dict)
    with (path/'single.csv').open(encoding='utf8',newline='') as f:
        for r in csv.DictReader(f):
            k=(r['repo'],r['scope'],r['item'],int(r['node']))
            assert r['arm'] in ('local','verified') and r['arm'] not in single[k]
            x={field:int(r[field]) for field in METRICS}
            assert set(x.values())<={0,1} and x['joint']==x['component']*x['queue'] and max(x['component'],x['queue'])<=x['valid']
            single[k][r['arm']]=x
    assert set(single)==set(diag) and all(len(v)==2 for v in single.values())
    single_counts={a:{field:sum(x[a][field] for x in single.values()) for field in METRICS} for a in ('local','verified')}
    assert set(diag)<=set(idx)
    assert all(len({x['fault'] for x in r.values()})==1 for r in idx.values())
    assert sum(r['local']['fault'] for r in idx.values())==168
    by_node={model:tally({k:v for k,v in idx.items() if k[3]==n}) for n,model in enumerate(MODELS)}
    by_repo={repo:tally({k:v for k,v in idx.items() if k[0]==repo}) for repo in sorted({k[0] for k in idx})}
    primary=effect(idx,'verified','local')
    direct=effect(idx,'verified','hop')
    noise=effect(idx,'verified','flood')
    component=effect(idx,'verified','local','component')
    hit={key:tally({k:v for k,v in idx.items() if v['local']['fault']==f}) for key,f in [('affected',1),('other',0)]}
    common=tally({k:v for k,v in idx.items() if v['local']['valid'] and v['verified']['valid']})
    usage=load(path/'usage.json')
    for a in ARMS:
        assert usage[a]['requests']==84
        assert usage[a]['invalid_batches']*8==672-tally(idx)[a]['valid']
    return dict(primary=primary,verified_vs_hop=direct,verified_vs_flood=noise,component_delta=component,
        totals=tally(idx),by_node=by_node,by_repo=by_repo,by_fault=hit,diagnostic=tally(diag),
        both_valid=common,usage=usage,
        single=single_counts,single_delta=effect(single,'verified','local'),
        significant_positive=primary['pp']>0 and primary['p']<=.05,
        hashes={k:digest((path/(k+'.csv')).read_text(encoding='utf8')) for k in ['primary','diagnostic','single']})

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('--run',type=Path)
    ap.add_argument('--out',type=Path,default=HERE/'evidence')
    args=ap.parse_args()
    if args.run:
        args.out.mkdir(exist_ok=True,parents=True)
        pack(args.run,args.out)
    result=analyse(args.out)
    f=args.out/'results.json'
    if args.run:
        f.write_text(json.dumps(result,indent=2)+'\n',encoding='utf8',newline='\n')
    assert load(f)==result
    for k in ['primary','totals','verified_vs_flood','component_delta','diagnostic','significant_positive']:
        print(k,result[k])
