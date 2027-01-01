"""Synthetic arithmetic checks for the asymmetric adoption lemma."""
from fractions import Fraction
from itertools import product


def decisions(p):
    return [0]+[1000*x-1500*p[0] for x in p[1:]]


def distance(p,q):
    return sum((x-y)**2 for x,y in zip(p,q,strict=True))


def check():
    # x denotes the mass on the original answer. In a binary problem the
    # strict threshold for adopting the alternative is x < 2/5.
    p=(43,57)
    a=(39,61)
    f=(49,51)
    assert distance(p,a)==32<distance(p,f)==72
    assert decisions(a)[1]>0 and decisions(f)[1]<0
    assert Fraction(decisions(p)[1],100)==-75
    assert decisions((40,60))==[0,0]
    grid=[(x,y,20-x-y) for x in range(21) for y in range(21-x)]
    for true,estimate in product(grid,repeat=2):
        u,v=decisions(true),decisions(estimate)
        regret=max(u)-u[v.index(max(v))]
        assert regret>=0 and regret**2<=3250000*distance(true,estimate)
    print('Verified binary counterexample and',len(grid)**2,'ternary regret inequalities')


if __name__=='__main__':
    assert __debug__
    check()
