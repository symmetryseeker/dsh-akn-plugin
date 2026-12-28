"""Sanity checks for leakage, static predicates and order coupling."""
from hashlib import sha256
from itertools import permutations
from math import factorial
import unittest

from panel import read, allocate, fit, policy
from replay import decisions
from rules import select, features
from frontier import independent, shared
from filtering import couple, response, learn, flags_for


class TestReplay(unittest.TestCase):
    def test_static(self):
        rows = ["print(input())","print(input())","x=1","if :"]+[""]*6
        self.assertEqual(select(rows,False),(0,0,1,3,2))
        flags,again = features(rows,False)
        self.assertEqual(again,select(rows,False))
        self.assertTrue(flags[0]&4)
        self.assertEqual(flags[3:], [0]*7)
        self.assertEqual(select([""]*10,False),(0,0,0,0,0))
        self.assertEqual(select(["1","class Solution:\n def foo(self): pass"]+[""]*8,True),
                         (1,1,0,2,1))
        self.assertTrue(features(["[x for x in []]"]+[""]*9,False)[0][0]&32)
        self.assertFalse(policy([[1,0,100]])[0])

    def test_information_boundary(self):
        _,train,test,history,held = read()
        self.assertFalse(set(allocate(train)) & {k[0] for k in test})
        configs = fit(train,history)
        flags = flags_for({**train,**test})
        with self.assertRaises(AssertionError):
            fit(train,{**history,**held})
        with self.assertRaises(AssertionError):
            learn(train,{**history,**held},flags)
        def fingerprint():
            h = sha256()
            for _,act in decisions(test,configs):
                h.update(bytes(act))
            return h.digest()
        before = fingerprint()
        original = learn(train,history,flags)
        for key in held:
            held[key] = tuple(1-v for v in held[key])
            flags[key] = bytes(10)
        self.assertEqual(fingerprint(),before)
        self.assertEqual(learn(train,history,flags),original)

    def test_limits(self):
        for d in (0,1):
            for k in range(d,10+d):
                for check in (independent,shared):
                    self.assertEqual(check(d,k,0,0),(0,0,0,1))
                    reject = check(d,k,1,1)
                    self.assertEqual(reject[:3],(0,0,0))
                    self.assertAlmostEqual(reject[3],10,places=12)
                    g,l,m,_ = check(d,k,1,0)
                    self.assertAlmostEqual(g,float(not d and k>0))
                    self.assertAlmostEqual(l,0)
                    self.assertAlmostEqual(m,g)

    def test_shared_order(self):
        for mask in range(1,16):
            for other in range(1,16):
                for y in (1,5,12,15):
                    def pick(p,order):
                        return next(i for i in order if p&(1<<i))
                    g = l = 0
                    for order in permutations(range(4)):
                        a,b = (int(bool(y&(1<<pick(p,order)))) for p in (mask,other))
                        g += a>b
                        l += a<b
                    gain,loss = couple(mask,other,y)
                    self.assertAlmostEqual(gain,g/factorial(4))
                    self.assertAlmostEqual(loss,l/factorial(4))
        self.assertEqual(response(7,1),(2,0,1.))
        self.assertEqual(response(1,1),(1,1,6.))


if __name__=="__main__":
    unittest.main()
