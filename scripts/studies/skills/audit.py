"""Independent centralized mirror. No client library, relay objects or test labels."""
from itertools import combinations
import json
from engine import HERE, NODES, compact, digest, locked, split


def loss(cost,base):
    return (2_000_000*cost+base)//(2*base)


def selected(row,menu):
    return min(menu,key=lambda j:(row['offers'][str(j)]['forecast'],j))


def menus(ids):
    return [(0,*triple) for triple in combinations(sorted(ids),3)]


def derive(discovery):
    assert len(discovery)==4
    rules = []
    names = split([h['task'] for d in discovery for h in d['tasks']])
    for r,d in enumerate(discovery):
        rows = d['tasks']
        assert [h['task'] for h in rows]==names[r::4] and len(rows)==16
        assert all(len(h['costs'])==324 and min(h['costs'])>0 for h in rows)
        def cost(j):
            return sum(loss(h['costs'][j],h['costs'][0]) for h in rows)
        best = sorted(range(1,324),key=cost)[:6]
        assert best==d['rules']
        rules.append(best)
    def card(r,i):
        rule = rules[r][i]
        fields = dict(kind='discovery',scope='sha256:'+compact('aen101/jssp/frozen-v1'),
                      source=r,evidence='sha256:'+compact(discovery[r]['tasks']),rank=i,rule=rule)
        raw = json.dumps(['aen.local.priority.v1',fields],sort_keys=True,separators=(',',':')).encode()
        return dict(rule=rule,source=r,origin='sha256:'+digest(raw))
    windows = []
    for r in NODES:
        personal = [card(r,j) for j in range(6)]
        seen,extra = set(rules[r]),[]
        for offset in (1,2,3):
            peer = (r+offset)%4
            for j,candidate in enumerate(rules[peer]):
                if candidate not in seen:
                    seen.add(candidate)
                    extra.append(card(peer,j))
                    break
        windows.append(dict(personal=personal,mixed=personal[:3]+extra+personal[3:6-len(extra)]))
    return dict(windows=windows,union=sorted(set(sum(rules,[]))))


def audit():
    discovery,catalog,cal,choices = [locked(HERE,k) for k in ['discovery','catalog','calibration','choices']]
    derived = derive(discovery)
    assert derived==catalog
    names = [h['task'] for d in discovery for h in d['tasks']]+[h['task'] for h in cal]
    assert len(cal)==18 and len(set(names))==82 and split(names)[64:]==names[64:]
    assert len(choices)==160 and len(set(names+[z['task'] for z in choices]))==242
    assert {h['task'] for h in choices}=={f'{s}/{s}{i:02}.txt' for s in ['dmu','ta'] for i in range(1,81)}
    for i,h in enumerate(cal+choices):
        expected = [0,*derived['union']]+([324,325,326] if i>=18 else [])
        assert sorted(map(int,h['offers']))==expected
        assert len(h['features'])==7
        if i<18:
            assert set(h['actual'])==set(h['offers']) and min(h['actual'].values())>0
        else:
            assert set(h)=={'task','offers','features','near','menus','selected'}
        for offer in h['offers'].values():
            assert offer['forecast']>0 and 0<=offer['returned']<=18
            assert 0<=offer['cycles']<=offer['checks']<=18
            assert 0<=offer['changes']<=4*(offer['checks']-offer['cycles'])
    pooled = menus(derived['union'])
    costs = {m:[loss(z['actual'][str(selected(z,m))],z['actual']['0']) for z in cal] for m in pooled}
    def optimum(pool,indices):
        return list(min(pool,key=lambda m:(sum(costs[m][i] for i in indices),m)))
    for row in choices:
        def distance(i):
            return sum(abs(a-b) for a,b in zip(cal[i]['features'],row['features'])),cal[i]['task']
        near = sorted(range(18),key=distance)[:8]
        assert near==row['near'] and len(row['menus'])==len(row['selected'])==4
        central = optimum(pooled,near)
        for r,w in enumerate(derived['windows']):
            d,p = [menus(c['rule'] for c in w[k]) for k in ('mixed','personal')]
            expected = [optimum(d,near),optimum(p,near),optimum(d,range(18)),central,[0,324,325,326],[0]]
            assert row['menus'][r]==expected
            assert row['selected'][r]==[selected(row,m) for m in expected]
    return catalog,cal,choices


if __name__=='__main__':
    audit()
    print('Reproduced the complete six-arm allocation with a centralized mirror')
