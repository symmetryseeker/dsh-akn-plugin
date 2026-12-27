"""Recompute BANKING77 results from normalized decisions. No model calls."""
import argparse,csv,hashlib,json,random,sys
from pathlib import Path
from collections import Counter
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from paired import score,exact,dependence

ROOT=Path(__file__).resolve().parent/'evidence'
ARMS=['none','local','network','raw']
def load(k):
    return json.loads((ROOT/(k+'.json')).read_text(encoding='utf8'))
def read(k):
    return list(csv.DictReader((ROOT/(k+'.csv')).read_text(encoding='utf8').splitlines()))
def table(rows):
    return {a:score(rows,a) for a in ARMS}
def contrast(rows,base):
    blocks=[]
    strata=[]
    for node in '0123':
        batches=[[r for r in rows if r['node']==node and r['b']==str(j)] for j in range(11)]
        assert all(len(b)==7 for b in batches)
        blocks+=batches
        strata.append([score(b,'network',base)['net'] for b in batches])
    rng=random.Random(12007)
    boot=sorted(100*sum(sum(rng.choices(x,k=11)) for x in strata)/len(rows) for _ in range(10000))
    return dict(**score(rows,'network',base),baseline=base,intervalPP=[round(boot[249],4),round(boot[9749],4)],
        p=exact(sum(strata,[])),componentCheck=dependence(blocks,'network',base),batchDifferences=strata)
def lookup(rows,support):
    def label(k,field):
        return str(support[k][field]) if k else '-1'
    out=[dict(gold=r['gold'],local=label(r['local'],'gold'),
              network=label(r['network'],'gold'),raw=label(r['network'],'guess')) for r in rows]
    return dict(local=score(out,'local'),network=score(out,'network'),raw=score(out,'raw'),
                feedback=score(out,'network','raw'))
def report():
    rows=read('scores')
    assert len(rows)==len({r['id'] for r in rows})==308
    ledger={r['key']:r for r in load('attempts')}
    plan=load('plan')
    def usage(xs):
        return dict(requests=len(xs),**{k:sum(r[k] for r in xs) for k in ('input','output','ms')})
    costs={arm:usage([ledger[k] for rid,k in plan['requests'] if rid.split('/')[-1]==arm]) for arm in ARMS}
    costs.update(archive=usage(load('source')),actual=usage(list(ledger.values())))
    support={str(r['id']):r for r in load('support')}
    allrows=read('retrieval')
    assert len(allrows)==3080 and len(support)==770
    foreign=[r for r in rows if r['author'] and r['node']!=r['author']]
    live_lookup=[dict(gold=r['gold'],local=r['localID'],network=r['networkID']) for r in rows]
    groups={'foreign':foreign,'sameRecord':[r for r in rows if r['localID']==r['networkID']],
        'bothValid':[r for r in rows if '-1' not in (r['local'],r['network'])],
        'allValid':[r for r in rows if all(r[a]!='-1' for a in ARMS)],
        'noSolEndpoint':[r for r in foreign if '3' not in (r['node'],r['author'])],
        'priorCorrect':[r for r in rows if r['priorResult']=='correct'],
        'priorWrong':[r for r in rows if r['priorResult']=='wrong']}
    return dict(primary=contrast(rows,'local'),all=table(rows),
        agents={i:table([r for r in rows if r['node']==i]) for i in '0123'},
        validAgents={i:table([r for r in groups['bothValid'] if r['node']==i]) for i in '0123'},
        flow={i:[sum(r['node']==i and r['author']==j for r in rows) for j in '0123'] for i in '0123'},
        distinct={f:len({r[f] for r in rows if r[f]}) for f in ['localID','networkID']},
        source=dict(n=len(support),correct=sum(x['guess']==x['gold'] for x in support.values()),
                    invalid=sum(x['guess']==-1 for x in support.values())),
        diagnostics={k:table(v) for k,v in groups.items()},
        feedback={k:score(v,'network','raw') for k,v in groups.items()},
        other=[contrast(rows,b) for b in ['none','raw']],
        lookupFull=lookup(allrows,support),lookupLiveSubset=lookup(live_lookup,support),
        costs=costs,errors=dict(Counter(r['reason'] for r in load('errors'))),
        files={p.name:hashlib.sha256(p.read_text(encoding='utf8').encode()).hexdigest() for p in sorted(ROOT.iterdir())
               if p.is_file() and p.suffix in ['.json','.csv'] and p.name!='results.json'})
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--write',action='store_true')
    args=parser.parse_args()
    r=report()
    if args.write:(ROOT/'results.json').write_bytes((json.dumps(r,indent=2)+'\n').encode())
    else:assert r==load('results')
    for label,t in [('all',r['all']),*r['agents'].items(),('lookup',r['lookupFull'])]:
        print(label,' '.join(f"{a}={v['correct']}/{v['n']} ({v['invalid']} invalid)" for a,v in t.items()))
    for e in [r['primary'],*r['other']]:
        print(e['baseline'],e['gains'],e['losses'],e['pp'],e['intervalPP'],e['p'],'clustered',e['componentCheck']['components'],e['componentCheck']['p'])
