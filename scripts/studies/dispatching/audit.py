"""Check windows and history-conditioned source selection against the public locks."""
import csv
import json
from collections import Counter
from project import HERE, ARMS, MODELS, digest
from verify import PAIRS, NODES, mix, pick


def load(name):
    data = (HERE/(name+'.json')).read_bytes().replace(b'\r\n',b'\n')
    assert digest(data)==lock[name]
    return json.loads(data)


lock = json.loads((HERE/'lock.json').read_bytes())
hist,choices = map(load,['calibration','choices'])
actual = json.loads((HERE/'actual.json').read_bytes())
assert len(hist)==82 and len(choices)==len(actual)==160
leader = min(NODES,key=lambda i:sum(row['solo'][i] for row in hist))
assert leader==lock['leader']


def pairs(history):
    return [list(options[min(range(3),key=lambda i:sum(c['pairs'][r][i] for c in history))])
            for r,options in enumerate(PAIRS)]


fixed = pairs(hist)
assert fixed==lock['fixed']
with (HERE/'windows.csv').open(newline='') as stream:
    records = list(csv.DictReader(stream))
assert len(records)==2560
directions = [Counter() for _ in NODES]
for k,entry in enumerate(choices):
    rows = records[16*k:16*k+16]
    n,m = int(rows[0]['jobs']),int(rows[0]['machines'])
    neighbors = sorted(hist,key=lambda x:(abs(x['n']-n)+abs(x['m']-m),x['name']))[:12]
    directed = pairs(neighbors)
    assert directed==entry['directed']
    costs = entry['forecast']
    assert len(costs)==len(actual[k])==16
    for r,p in enumerate(directed):
        directions[r][tuple(p)] += 1
    for i,(row,ids) in enumerate(zip(rows,entry['rows'],strict=True)):
        r,q = divmod(i,4)
        assert row['case']==entry['name']
        assert ids==[int(row[v+'id']) for v in ARMS]
        assert [actual[k][j] for j in ids]==[int(row[v]) for v in ARMS]
        allowed = mix(r,q,directed[r])
        d,p,nid,f,mixid,b = ids
        assert d==pick(costs,r,allowed)
        assert p==pick(costs,r,range(4*r,4*r+4))
        # The full adjacency test needs the orders in verify.py. These are necessary conditions.
        assert nid in allowed and costs[d]<=costs[nid]<=min(costs[j] for j in allowed[:2])
        assert f==pick(costs,r,mix(r,q,fixed[r]))
        assert mixid==pick(costs,r,[4*j+(q+j)%4 for j in NODES])
        assert b==pick(costs,leader,range(4*leader,4*leader+4))
for name,counts in zip(MODELS,directions):
    print(name,dict(counts))
