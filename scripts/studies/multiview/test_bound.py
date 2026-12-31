"""Exhaust the joint bound on pairs of binary cases with two recipients."""
from itertools import product
from audit import bound


def cases():
    for decisions in product(range(2),repeat=6):
        panels=[]
        for a,b,c in (decisions[:3],decisions[3:]):
            # O, P, A and unused shadow systems.
            panels.append([a,b,c,c,b,c,c,a])
        yield panels


def difference(panels,label):
    value=[0,0]
    for row in panels:
        o,p,a=row[:3]
        unit=1500 if label==o else 1000
        value[0]+=(int(a==label)-int(o==label))*unit-2.25
        value[1]+=(int(a==label)-int(p==label))*unit
    return value


if __name__=='__main__':
    assert __debug__
    count=0
    for x,y in product(cases(),repeat=2):
        result=bound([x,y])
        pairs=[[sum(z)/4 for z in zip(difference(x,u),difference(y,v))]
               for u,v in product(range(3),repeat=2)]
        assert all(result['ceiling'][k]==max(a[i] for a in pairs) for i,k in enumerate('OP'))
        assert max(map(min,pairs))<=result['joint']<=min(result['ceiling'][k] for k in 'OP')
        count+=1
    print('Verified joint and individual opportunity bounds on',count,'panels')
