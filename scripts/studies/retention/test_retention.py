"""No real labels or graded outputs. Test the anchored estimator on constructed cases."""
import unittest
from fractions import Fraction as F
from grade import cell, metrics, tail, tests


class Checks(unittest.TestCase):
    def test_protect_and_trade(self):
        a=cell([(0,1,0),(0,1,0),(0,1,1),(0,2,1),(0,0,0)],[0,1,1,1,0],3)
        self.assertEqual((a['Ggain'],a['Gloss'],a['Gchange']),(1,0,2))
        t=metrics(a)
        self.assertEqual((t['saved'],t['forgone'],t['GS']),(200,200,104))
        self.assertEqual(t['RV'],(t['SV']+1)/2-1)
        self.assertEqual(t['Rchange'],400)

    def test_constant(self):
        t=metrics(cell([(0,0,0)],[1],2))
        self.assertEqual((t['GS'],t['GP'],t['GR'],t['SP']),(0,-1,0,-1))

    def test_direction(self):
        self.assertGreater(tail(12),F(1,20))
        self.assertLess(tail(13),F(1,20))
        z=tests({i:{'GS':F(10),'GP':F(12),'GR':F(15),'SP':F(-1)} for i in range(18)})
        self.assertEqual(z['GS']['above10'],0)
        self.assertEqual(z['GP']['holm'],3*tail(18))
        self.assertFalse(z['SP']['pass'])


if __name__=='__main__':
    unittest.main()
