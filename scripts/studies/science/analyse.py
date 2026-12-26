"""Paired analysis on unmodified correct options. No treatment-specific filtering."""
import argparse, csv, hashlib, json, random
from collections import Counter, defaultdict
from pathlib import Path

BASE=Path(__file__).resolve().parent/'evidence'
SETS=('ai2_arc','openbookqa')
ARMS=('none','self','peer','governed','vote','expert','team','vote3','team3')
def paired(rows,arm,base='self'):
    use=[r for r in rows if r[arm] and r[base]]
    gains=sum(r[arm]==r['gold']!=r[base] for r in use)
    losses=sum(r[base]==r['gold']!=r[arm] for r in use)
    return dict(n=len(use),correct=sum(r[arm]==r['gold'] for r in use),
        invalid=sum(r[arm]=='-' for r in use),gains=gains,losses=losses,net=gains-losses,
        pp=round(100*(gains-losses)/len(use),4) if use else None)
def byarm(rows):
    return {arm:paired(rows,arm) for arm in ARMS if any(r.get(arm) for r in rows)}

def format_checks(rows):
    broken={(r['ds'],r['id']) for r in rows if r['self']=='-'}
    return dict(
        initially_invalid=sum(r['self']=='-' for r in rows),
        repaired_format=sum(r['self']=='-' and r['team']==r['gold'] for r in rows),
        repaired_choice=sum(r['self']!='-' and r['self']!=r['gold']==r['team'] for r in rows),
        valid_receiver=byarm([r for r in rows if r['self']!='-']),
        valid_entire_team=byarm([r for r in rows if (r['ds'],r['id']) not in broken]))
def inference(rows,arm,base):
    blocks=defaultdict(list)
    for r in rows:
        if r[arm] and r[base]:blocks[r['ds'],int(r['batch'])].append(r)
    sizes=set(map(len,blocks.values()))
    assert len(blocks)==32 and len(sizes)==1
    xs=[[paired(blocks[ds,i],arm,base)['net'] for i in range(16)] for ds in SETS]
    values=xs[0]+xs[1]
    dist=Counter({0:1})
    for x in values:
        nxt=Counter()
        for v,n in dist.items():
            nxt[v+x]+=n
            nxt[v-x]+=n
        dist=nxt
    assert sum(dist.values())==2**32
    exact=sum(n for k,n in dist.items() if abs(k)>=abs(sum(values)))/2**32
    gen=random.Random(10007)
    n=32*sizes.pop()
    boot=sorted(100*sum(sum(gen.choices(s,k=16)) for s in xs)/n for _ in range(10000))
    return dict(**paired(rows,arm,base),control=base,arm=arm,blocks=xs,
                interval=[round(boot[249],3),round(boot[9749],3)],p=exact)
def report():
    rows=list(csv.DictReader((BASE/'scores.csv').read_text().splitlines()))
    assert len(rows)==len({(r['ds'],r['id'],r['node']) for r in rows})==1024
    for r in rows:
        assert r['gold'] in list('ABCD')
        for arm in ARMS:
            assert r[arm] in ([''] if arm.endswith('3') and r['node']=='3' else list('ABCD-'))
    pernode={i:byarm([r for r in rows if r['node']==i]) for i in '0123'}
    perdata={ds:byarm([r for r in rows if r['ds']==ds]) for ds in SETS}
    strata={ds:{i:byarm([r for r in rows if r['ds']==ds and r['node']==i]) for i in '0123'} for ds in SETS}
    contrasts=[('peer','self'),('governed','none'),('governed','peer'),('vote','self'),('team','self'),
               ('team','vote'),('team','expert'),('vote3','self'),('team3','self'),('team3','vote3')]
    primary=inference(rows,'governed','self')
    used=json.loads((BASE/'usage.json').read_text())
    tokens={}
    for arm in ('self','peer','none'):
        calls=[x for x in used if '/test/'+arm+'/' in x['id']]
        assert len(calls)==128
        tokens[arm]={k:sum(c[k] for c in calls) for k in ('input','output','received','retries')}
    valid=[r for r in rows if '-' not in (r['none'],r['self'],r['peer'])]
    singles=list(csv.DictReader((BASE/'single-scores.csv').read_text().splitlines()))
    assert len(singles)==len({(r['ds'],r['id'],r['node']) for r in singles})==256
    followup=dict(all=byarm(singles),nodes={i:byarm([r for r in singles if r['node']==i]) for i in '0123'},
        sets={ds:byarm([r for r in singles if r['ds']==ds]) for ds in SETS},format=format_checks(singles))
    return dict(primary=primary,all=byarm(rows),nodes=pernode,sets=perdata,strata=strata,usage=tokens,
        exploratory=[inference(rows,*pair) for pair in contrasts],valid_only=byarm(valid),
        format=format_checks(rows),single=followup,
        inputs={p:hashlib.sha256((BASE/p).read_text(encoding='utf8').encode()).hexdigest()
                for p in ('scores.csv','lock.json','notes.json','rows.json','usage.json','single.json',
                          'single-usage.json','single-scores.csv','ablation.json')})
if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--write',action='store_true')
    args=p.parse_args()
    result=report()
    path=BASE/'results.json'
    if args.write:path.write_bytes((json.dumps(result,indent=2)+'\n').encode())
    else:assert json.loads(path.read_text())==result
    print(result['primary'])
    for label,d in [('all',result['all']),*result['nodes'].items(),*result['sets'].items()]:
        print(label,' '.join(f"{k}={v['correct']}/{v['n']}" for k,v in d.items()))
    for x in result['exploratory']:print(x['arm'],x['control'],x['pp'],x['interval'],x['p'])
