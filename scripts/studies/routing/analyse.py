"""Recompute observed paired differences and repository-cluster intervals."""
import csv
import hashlib
import json
import random
import sys
from collections import Counter, defaultdict
from pathlib import Path

SOL='gpt-6.2-sol'
def read(p):
    return json.loads(p.read_text(encoding='utf-8'))

def table(root):
    data=(root/'scores.csv').read_text(encoding='utf-8')
    if hashlib.sha256(data.encode()).hexdigest()!=read(root/'audit.json')['scores']:
        raise ValueError('Changed scores')
    grid=defaultdict(dict)
    for x in csv.DictReader(data.splitlines()):
        for field in ['ok','valid','available','abstain']:
            x[field]=int(x[field])
            if x[field] not in (0,1):
                raise ValueError(field)
        arm=x['arm'] if x['receiver']!=SOL else 'spot-'+x['arm']
        k=(x['repo'],x['task'],x['receiver'])
        if k in grid[arm]:
            raise ValueError('Duplicate row')
        grid[arm][k]=x
    return grid

def counts(xs):
    rows=list(xs)
    n=len(rows)
    correct=sum(x['ok'] for x in rows)
    hit=sum(x['ok'] and x['available'] for x in rows)
    avail=sum(x['available'] for x in rows)
    return dict(n=n,correct=correct,accuracy=round(100*correct/n,2),hit=hit,listed=avail,
                fetch=correct-hit,missing=n-avail,invalid=n-sum(x['valid'] for x in rows),
                unnecessary=sum(x['abstain'] and x['available'] for x in rows),
                requested=sum(x['abstain'] for x in rows))

def compare(a,b,draws=10000):
    if not a or a.keys()!=b.keys():
        raise ValueError('Incomplete matched comparison')
    group=defaultdict(Counter)
    wins=losses=0
    for k,x in a.items():
        if x['available']!=b[k]['available']:
            raise ValueError('Mismatched target')
        delta=x['ok']-b[k]['ok']
        wins+=delta>0
        losses+=delta<0
        group[k[0]]['diff']+=delta
        group[k[0]]['n']+=1
    strata=[(v['diff'],v['n']) for k,v in sorted(group.items())]
    def pct(sample):
        return 100*sum(x for x,_ in sample)/sum(n for _,n in sample)
    point=dict(pp=round(pct(strata),2),wins=wins,losses=losses,
               equal_repo=round(100*sum(d/n for d,n in strata)/len(strata),2))
    if not wins+losses:
        return {**point,'low':None,'high':None}
    rng=random.Random(5105)
    values=sorted(pct(rng.choices(strata,k=len(strata))) for _ in range(draws))
    def quantile(p):
        idx=(draws-1)*p
        left=int(idx)
        return round(values[left]+(values[left+1]-values[left])*(idx-left),2)
    return {**point,'low':quantile(.025),'high':quantile(.975)}

def summary(root,contrasts):
    grid=table(root)
    calls=[json.loads(x) for x in (root/'calls.jsonl').read_text(encoding='utf-8').splitlines()]
    assert len(calls)==len({x['id'] for x in calls})==read(root/'audit.json')['count']
    models=sorted({k[2] for v in grid.values() for k in v})
    for arm,v in grid.items():
        if arm.startswith('spot-'):
            assert len(v)==24 and len({k[0] for k in v})==12
        else:
            assert len(v)==900 and len({k[1] for k in v})==300 and len({k[0] for k in v})==12
    metrics={a:counts(v.values()) for a,v in grid.items()}
    local={m:{a:counts(x for k,x in v.items() if k[2]==m) for a,v in grid.items()
              if a.startswith('spot-')==(m==SOL)} for m in models}
    results={a+' vs '+b:compare(grid[a],grid[b]) for a,b in contrasts}
    costs={}
    for m in models+[SOL] if SOL not in models else models:
        xs=[x for x in calls if x['model']==m]
        costs[m]=dict(responses=len(xs),input=sum(x['input'] for x in xs),output=sum(x['output'] for x in xs),
                      test=sum(x['phase']=='test' for x in xs),invalid=sum(not x['text'] for x in xs))
    return dict(totals=metrics,by_model=local,contrasts=results,usage=costs)

def main(root):
    direct=summary(root,[('confirmed','baseline'),('own','baseline'),(SOL,'baseline'),('qwen2.5-14B','baseline')])
    out={'direct':direct}
    if (root/'review/audit.json').exists():
        review=summary(root/'review',[('guided','plain'),('guided','none'),('plain','none'),('confirmed','none')])
        assert direct['totals']['baseline']==review['totals']['none']
        out['review']=review
    (root/'results.json').write_text(json.dumps(out,indent=2)+'\n',encoding='utf-8',newline='\n')
    for name,r in out.items():
        print(name)
        for a,v in r['totals'].items():
            print(a,v['correct'],v['accuracy'],v['hit'],v['fetch'],v['invalid'])
        for a,v in r['contrasts'].items():
            print(a,v)
        print('Usage',sum(x['responses'] for x in r['usage'].values()))

if __name__=='__main__':
    main(Path(sys.argv[1] if len(sys.argv)>1 else '.work/study05'))
