"""Reconstruct witnesses by explicit enumeration of combinations, not modular offsets."""
import json
import sys
from itertools import combinations,product
from pathlib import Path
from project import HERE, HELD, locked, sha


def frozen(old,root):
    previous = locked(old)
    lock = json.loads((HERE/'lock.json').read_bytes())
    assert previous['choices']==lock['source']
    for name in ('routes','effects'):
        assert sha((root/(name+'.json')).read_bytes())==lock[name]
    actions = json.loads((root/'effects.json').read_bytes())
    choices = json.loads((old/'choices.json').read_bytes())
    routes = json.loads((root/'routes.json').read_bytes())
    assert len(actions)==len(routes)==len(choices)==sum(HELD)
    assert [v[0] for v in choices]==[i for i,n in enumerate(HELD) for _ in range(n)]
    return choices,actions,routes,lock


def verify(old,root):
    choices,actions,routes,lock = frozen(old,root)
    banks = [list(range(i,i+4)) for i in (0,4,8)]
    totals = [[0]*5 for _ in banks]
    for (domain,_,_,panels),tasks,record in zip(choices,actions,routes,strict=True):
        signature = []
        for item in tasks:
            calls = item['calls']
            unknown = any(c['kind']=='unknown' for c in calls)
            signature.append(None if unknown else tuple(c['invocation'] for c in calls if c['kind']=='change'))
        for m,bank in enumerate(banks):
            expected = []
            for (local,a,b),(d,r,_,new) in zip(product(combinations(bank,2),
                    *(v for v in banks if v!=bank)),panels[m],strict=True):
                assert r in local and d in (*local,a,b)
                if d in local:
                    assert d==r
                    reason = 0
                elif signature[d] is None or signature[r] is None:
                    reason = 1
                elif signature[d]==signature[r]:
                    reason = 2
                else:
                    witness, = {a,b}-{d}
                    ok = tasks[witness]['clean'] and signature[d]==signature[witness]
                    reason = 4 if ok else 3
                totals[domain][reason] += 1
                expected.append([r if new else d,d if reason==2 else r,d if reason in (2,4) else r,reason])
            assert record[m]==expected
    assert totals==lock['counts']
    print('All 60,480 windows and third-party indices verified')


if __name__=='__main__':
    verify(Path(sys.argv[1]),Path(sys.argv[2]))
