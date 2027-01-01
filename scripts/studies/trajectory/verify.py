"""Independent integer/Fraction check of the complete finite randomization."""
import json
import sys
from fractions import Fraction
from itertools import combinations, product
from pathlib import Path
from archive import HERE, HELD, sha


def locked(root):
    lock = json.loads((HERE/'lock.json').read_bytes())
    for name in ('inputs','choices','usage'):
        assert sha((root/(name+'.json')).read_bytes())==lock[name]
    return lock


def tick(num,den):
    return int(Fraction(num*1_000_000,den)+Fraction(1,2)) if den else 1_000_000


def verify(root):
    lock = locked(root)
    inputs = json.loads((root/'inputs.json').read_bytes())
    choices = json.loads((root/'choices.json').read_bytes())
    assert lock['history']==inputs['history'] and lock['totals']==HELD
    assert len(choices)==len(inputs['tasks'])==sum(HELD)
    assert [c[0] for c in choices]==[i for i,n in enumerate(HELD) for _ in range(n)]
    selected = [0]*3
    new = [0]*3
    banks = [range(4*m,4*m+4) for m in range(3)]
    for task,(d,best,private,panels) in zip(inputs['tasks'],choices):
        assert task['domain']==d
        rows = task['rows']
        prior = lock['history'][d]
        assert best==max(range(3),key=lambda m:prior[m]['wins'])
        weights = [tick(h['wins']+2,h['attempts']+4) for h in prior]
        actions = [set(r['actions']) for r in rows]
        similarity = [[tick(len(a&b),len(a|b)) for a in actions] for b in actions]

        def pick(ids,receiver,mode):
            def key(i):
                agreement = sum(similarity[i][j] for j in ids if i!=j)
                score = agreement + (3*weights[i//4] if mode!='fixed' else 0)
                return rows[i]['normal'],not rows[i]['toolError'],score,i//4==receiver,-i
            return max((i for i in ids if mode!='restricted' or i//4==receiver),key=key)

        for m,bank in enumerate(banks):
            assert private[m]==pick(bank,m,'all')
            peers = [b for j,b in enumerate(banks) if j!=m]
            expected = []
            for (i,j),x,y in product(combinations(bank,2),*peers):
                ids = (i,j,x,y)
                a,r,f = [pick(ids,m,k) for k in ('all','restricted','fixed')]
                novel = int(bool(actions[a]-actions[i]-actions[j]))
                selected[m] += int(a//4!=m)
                new[m] += novel
                expected.append([a,r,f,novel])
            assert panels[m]==expected and len(expected)==96
    assert selected==lock['peers'] and new==lock['novel']
    print('Checked',len(choices)*288,'matched windows, private trials, novelty flags and delegates')


if __name__=='__main__':
    verify(Path(sys.argv[1]))
