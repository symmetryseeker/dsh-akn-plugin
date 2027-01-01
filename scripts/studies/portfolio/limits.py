"""Exploratory deterministic limits relative to B. No new hypothesis tests."""
import json
import sys
from itertools import combinations_with_replacement
from inputs import HERE
from audit import NODES, OPTIONS, choose, read, locked

ALL = list(combinations_with_replacement(NODES,4))
SCALE = 10**9


def bounds():
    # The same B duration serves all rotations of an instance. Aggregate
    # integer durations before division. Enclose each ratio by integer ticks.
    cells = []
    for c,actual in zip(locked(HERE,'choices'),read(HERE/'verified.json')['actual'],strict=True):
        b, = {actual[row[4]] for row in c['rows']}
        durations = [0]*4
        for r in NODES:
            table = {s:[actual[choose(c['forecast'],r,q,s)] for q in NODES] for s in ALL}
            local = [table[s] for s in OPTIONS[r]]
            values = [min(map(sum,local)),sum(map(min,zip(*local))),
                      sum(map(min,zip(*table.values()))),4*min(actual)]
            assert values==sorted(values,reverse=True)
            assert values[0]<=sum(actual[row[0]] for row in c['rows'][4*r:4*r+4])
            durations = [a+x for a,x in zip(durations,values)]
        cells.append([divmod(SCALE*100*(16*b-cost),16*b) for cost in durations])
    assert len(cells)==900
    out = {}
    for name,pairs in zip(['sharedMenu','perRotation','noLocal','allCandidates'],zip(*cells),strict=True):
        lower = sum(q for q,_ in pairs)
        upper = lower+sum(rem!=0 for _,rem in pairs)
        denominator = SCALE*len(cells)
        out[name] = dict(lowerTicks=lower,upperTicks=upper,ticksPerPoint=denominator,
                         percent=round(lower/denominator,7),rulesOutOnePercent=upper<=denominator)
    return out


if __name__=='__main__':
    result = bounds()
    path = HERE/'limits.json'
    if '--check' in sys.argv:
        assert result==read(path)
    else:
        path.write_text(json.dumps(result,indent=2)+'\n',newline='\n')
    for name,val in result.items():
        print(name,val['percent'],val['rulesOutOnePercent'])
