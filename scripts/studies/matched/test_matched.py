"""Exact synthetic checks. No access to evaluation labels."""
import unittest
from itertools import product
from common58 import Q,K,A,UNIT
from grade58 import group
from route58 import gate


class MatchedTests(unittest.TestCase):
    def test_pricing_interval(self):
        # x and y already include the baseline per-peer cost.
        for x,y,c in product(range(-30,31,3),range(-30,31,3),[0,1,9]):
            gain=(y-c)/2-max(0,(x+y-2*c)/2)
            self.assertEqual(gain,min(y-c,c-x)/2)
            self.assertEqual(gain>10,x+20<c<y-20)

    def test_queue_exchange(self):
        a,b=[1]*Q,[7]*Q
        self.assertEqual(gate(a+b),dict(G=1,V=1,M=0))
        self.assertEqual(gate(b+a),dict(G=0,V=0,M=0))
        self.assertEqual(gate(a+a),dict(G=0,V=0,M=0))
        self.assertEqual(gate([1]*K+[7]*K+[7]*K+[1]*K),dict(G=0,V=0,M=1))

    def test_matched_roles(self):
        truth=dict(flip=0,targets=[list(range(Q))]*2)
        rows,answers=[],[]
        for j in range(2*A):
            d=([1]*Q+[7]*Q) if j<A else ([7]*Q+[1]*Q)
            wrong=[(k+1)%Q for k in range(Q)]
            best=list(range(Q))
            rows.append(dict(P=wrong*2,choice=gate(d)))
            t,s=best+wrong,wrong+best
            answers.append(dict(T=t,S=s) if j<A else dict(T=s,S=t))
        result=group(rows,answers,truth)
        self.assertEqual(result['source'],dict(home=-991*2*UNIT,away=989*2*UNIT))
        self.assertEqual(result['value']['H'],result['value']['T'])
        self.assertEqual(result['value']['G']-result['value']['H'],989*UNIT)
        self.assertEqual(result['metrics']['correct']['G'],2*UNIT)
        self.assertEqual(result['metrics']['peers']['G'],UNIT)


if __name__=='__main__':
    unittest.main()
