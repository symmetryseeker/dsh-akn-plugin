"""Recompute every recommendation, resource path and returned state."""
from base import HERE, NODES, SCOPE, locked, paths


def best(rows,field):
    def cost(k):
        return sum((2_000_000*row[field][k]+row['initial'])//(2*row['initial']) for row in rows)
    return min(range(len(rows[0][field])),key=cost)


def audit():
    cards,forest,choices = [locked(HERE,k) for k in ['cards','forest','choices']]
    assert len(cards)==82 and len(forest)==len(choices)==160
    assert len({group[0]['task'] for group in cards}|{item['task'] for item in forest})==242
    assert {item['task'] for item in forest}=={f'{s}/{s}{i:02}.txt' for s in ['dmu','ta'] for i in range(1,81)}
    for rank,group in enumerate(cards):
        assert len(group)==4
        for r,h in enumerate(group):
            assert h['task']==group[0]['task'] and h['scope']==SCOPE
            assert h['rank']==rank and h['source']==r and len(h['features'])==8
            assert len(h['early'])==3 and len(h['terminal'])==27
            assert min(h['early']+h['terminal']+[h['initial']])>0
    for h in forest:
        assert len(h['states'])==253 and len(h['features'])==8
        assert paths(h['states'])[1]==h['terminal']
    for r in NODES:
        personal = [group[r] for group in cards]
        mixed = [group[(r+k)%4] for k,group in enumerate(cards)]
        fixed = best(mixed,'terminal')
        for h,row in zip(forest,choices,strict=True):
            assert len(row)==4
            def distance(c):
                return sum(abs(x-y) for x,y in zip(h['features'],c['features'],strict=True)),c['rank']
            d = sorted(mixed,key=distance)[:12]
            p = sorted(personal,key=distance)[:12]
            expected = [best(d,'terminal'),best(p,'terminal'),fixed,13*best(d,'early'),0,13,26,27]
            assert row[r]==dict(indices=expected,mixed=[c['rank'] for c in d],personal=[c['rank'] for c in p])
    return forest,choices


if __name__=='__main__':
    audit()
    print('Verified script trees, four matched source pools and 5,120 choices')
