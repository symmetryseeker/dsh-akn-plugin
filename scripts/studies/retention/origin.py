"""Reconstruct the disclosed Study 12 post-hoc observation. Excluded from Study 47."""
from pathlib import Path
import json
import csv

DATA = Path(__file__).resolve().parents[1]/'intent'/'evidence'
read = lambda name: json.loads((DATA/(name+'.json')).read_bytes())
support = {str(x['id']): str(x['gold']) for x in read('support')}
plan = dict(read('plan')['requests'])
tokens = {r['key']:r['input'] for r in read('attempts')}
rows = list(csv.DictReader((DATA/'scores.csv').read_text(encoding='utf8').splitlines()))
assert len(rows)==len({r['id'] for r in rows})==308
queries = set()
counts = [0,0,0]
wins = losses = 0
for r in rows:
    p,s=r['local'],r['network']
    key='test/'+r['node']+'/'+r['b']+'/'
    queries.add(plan[key+'local'])
    keep=p==support[r['localID']]
    if not keep:
        queries.add(plan[key+'network'])
    g=p if keep else s
    correct=[x==r['gold'] for x in (p,s,g)]
    counts=[a+b for a,b in zip(counts,correct)]
    wins+=correct[2]>correct[0]
    losses+=correct[2]<correct[0]
private={v for k,v in plan.items() if k.endswith('/local')}
cost=lambda keys:sum(tokens[k] for k in keys)
assert counts==[192,205,211] and (wins,losses)==(33,14)
assert (len(private),cost(private),len(queries),cost(queries))==(44,161313,85,319664)
print('Exploratory Study 12 replay only:',counts,'local, full, protected.',
      cost(private),'vs',cost(queries),'input tokens preserving seven-item batches.')
