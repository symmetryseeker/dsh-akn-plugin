"""Constructed checks only. No real test labels."""
from fractions import Fraction as F
import unittest
from grade import count,metrics,correct,tail,COMPARISONS


class Checks(unittest.TestCase):
    def test_protect(self):
        rows=[(0,0,1,1,1,1,1),(0,1,0,1,1,1,0),(0,1,1,2,1,0,0)]
        raw=count(rows,[0,1,0])
        self.assertEqual(raw['G'],[1,1,2])
        self.assertEqual(raw['S'],[1,2,3])
        self.assertEqual(raw['R'],[2,1,3])
        self.assertEqual(raw['B'],[0,1,1])
        self.assertEqual(metrics([raw])['GB'],329)
        self.assertEqual(metrics([raw])['GS'],F(1510,3))

    def test_fees(self):
        a=count([(0,0,0,0,0,0,0)],[0])
        b=count([(0,0,0,0,0,0,0)]*3,[1,1,1])
        self.assertEqual(metrics([a,b])['Pacc'],25)
        self.assertEqual(metrics([a])['GB'],-1)
        self.assertEqual(metrics([a])['GR'],0)

    def test_family(self):
        self.assertLess(tail(91),F(1,20))
        self.assertGreater(tail(90),F(1,20))
        res={k:dict(p=tail(91),mean=11,deletion=[1,12]) for k in COMPARISONS}
        correct(res)
        self.assertTrue(res['new.GB']['pass'])
        self.assertFalse(res['new.GS']['pass'])


if __name__=='__main__':
    unittest.main()
