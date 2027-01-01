"""Exhaust the joint bound on tiny shared-label problems, including random peers."""
from itertools import product
from random import Random
from audit import bound,grade,gate
from math import comb

rng=Random(82)
for n in (4,6):
    for _ in range(20):
        def sample():
            return rng.randrange(3)
        cases=[[[sample() for _ in range(10)]+[[sample() for _ in range(comb(n-1,2))]]
                for _ in range(n)] for _ in range(2)]
        # Include the unseen class represented by a zero gain in the audit.
        outcomes=[]
        for ys in product(range(4),repeat=2):
            score=grade(cases,ys,n)
            f=score['F']['utility']
            outcomes.append((f-score['R']['utility'],f-score['P']['utility']))
        curve=bound(cases)
        for k,v in enumerate(curve):
            best=max((k*r+(10-k)*p)/10 for r,p in outcomes)
            assert abs(best-v)<1e-7
        assert max(min(p) for p in outcomes)<=min(curve)+1e-7

# Six receivers need at least ten discordant wins even with zero losses.
assert not gate([(0,1,0,0)]*9,6)['weighted']
assert gate([(0,1,0,0)]*10,6)['weighted']
assert not gate([(0,1,0,0)]*10+[(0,0,0,0)]*1490,6)['weighted']
assert not gate([(0,1,0,1)]*10,6)['weighted']
assert not gate([(0,1,0,2)]*20,6)['weighted']
print('Verified exact mixture bounds, shared labels, random-pair accounting and admission.')
