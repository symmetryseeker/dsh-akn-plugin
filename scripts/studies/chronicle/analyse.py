"""Design-based paired summaries for the fixed AEN 11 panel. Python standard library."""
import argparse,csv,hashlib,json,random
from pathlib import Path
from collections import defaultdict
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from paired import score,exact,dependence

ROOT=Path(__file__).resolve().parent/'evidence'
ARMS=['none','local','network','sham','case']
DATA=['ai2_arc','openbookqa']
def load(name):
    return json.loads((ROOT/(name+'.json')).read_text(encoding='utf8'))
def table(rows):
    return {a:score(rows,a) for a in ARMS}
def contrast(rows,arm,base):
    groups=defaultdict(list)
    for r in rows:
        groups[r['ds'],r['node'],r['b']].append(r)
    blocks=[]
    strata=[]
    for ds in DATA:
        for i in '0123':
            batches=[groups[ds,i,str(j)] for j in range(10)]
            assert all(len(b)==4 for b in batches)
            blocks+=batches
            strata.append([score(b,arm,base)['net'] for b in batches])
    deltas=sum(strata,[])
    rng=random.Random(11007)
    boot=sorted(100*sum(sum(rng.choices(x,k=10)) for x in strata)/len(rows) for _ in range(10000))
    return dict(**score(rows,arm,base),arm=arm,baseline=base,intervalPP=[round(boot[249],4),round(boot[9749],4)],
        p=exact(deltas),componentCheck=dependence(blocks,arm,base),batchDifferences=strata)
def report():
    rows=list(csv.DictReader((ROOT/'scores.csv').read_text(encoding='utf8').splitlines()))
    assert len(rows)==len({r['item'] for r in rows})==320
    assert all(r['gold'] in list('ABCD') and all(r[a] in list('ABCD-') for a in ARMS) for r in rows)
    plan=load('plan')
    calls={x['key']:x for x in load('attempts')}
    sources=load('source')
    def usage(xs):
        return dict(requests=len(xs),**{k:sum(x[k] for x in xs) for k in ('input','output','ms')})
    costs={arm:usage([calls[k] for rid,k in plan['requests'] if rid.split('/')[-1]==arm]) for arm in ARMS}
    costs.update(actual=usage(list(calls.values())),archive=usage(sources))
    foreign=[r for r in rows if r['author'] and r['author']!=r['node']]
    shared=[r for r in rows if r['networkID']==r['localID']]
    assert len(foreign)+len(shared)==320
    checks={'foreign':foreign,'sameRecord':shared,'bothValid':[r for r in rows if r['network']!='-' and r['local']!='-'],
            'allValid':[r for r in rows if all(r[a]!='-' for a in ARMS)],
            'bothNonempty':[r for r in rows if r['localID'] and r['networkID']],
            'noSolEndpoint':[r for r in foreign if '3' not in (r['node'],r['author'])],
            'priorWrong':[r for r in rows if r['priorResult']=='wrong'],
            'priorInvalid':[r for r in rows if r['priorResult']=='invalid'],
            'priorCorrect':[r for r in rows if r['priorResult']=='correct']}
    by_source={i:table([r for r in foreign if r['author']==i]) for i in '0123'}
    return dict(primary=contrast(rows,'network','local'),all=table(rows),
        agents={i:table([r for r in rows if r['node']==i]) for i in '0123'},
        targets={ds:table([r for r in rows if r['ds']==ds]) for ds in DATA},
        directional={ds:{i:table([r for r in rows if r['node']==i and r['ds']==ds]) for i in '0123'} for ds in DATA},
        origin=by_source,diagnostics={k:table(v) for k,v in checks.items()},
        flow={i:[sum(r['node']==i and r['author']==j for r in rows) for j in '0123'] for i in '0123'},
        distinct={field:len({r[field] for r in rows if r[field]}) for field in ['localID','networkID','shamID']},
        other=[contrast(rows,'network',b) for b in ['none','sham','case']],costs=costs,
        files={p.name:hashlib.sha256(p.read_text(encoding='utf8').encode()).hexdigest() for p in sorted(ROOT.iterdir())
               if p.is_file() and p.suffix in ['.json','.csv'] and p.name!='results.json'})
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--write',action='store_true')
    args=parser.parse_args()
    r=report()
    if args.write:(ROOT/'results.json').write_bytes((json.dumps(r,indent=2)+'\n').encode())
    else:assert r==load('results')
    for label,t in [('all',r['all']),*r['agents'].items(),*r['targets'].items()]:
        print(label,' '.join(f"{a}={v['correct']}/{v['n']} ({v['invalid']} invalid)" for a,v in t.items()))
    for e in [r['primary'],*r['other']]:
        print(e['baseline'],e['gains'],e['losses'],e['pp'],e['intervalPP'],e['p'],'clustered',e['componentCheck']['components'],e['componentCheck']['p'])
