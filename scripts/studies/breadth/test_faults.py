"""Study 44 boundary cases and a deterministic matched-size example."""
import unittest
from itertools import product
from faults import accept,subsets,one,contrast


class Audit(unittest.TestCase):
    def test_threshold(self):
        self.assertFalse(accept([1,3],[4,4]))
        self.assertFalse(accept([1,1,1],[3,3,3]))
        self.assertTrue(accept([1,1,2],[3,3,3]))
        self.assertFalse(accept([7,0],[8,1]))

    def test_subsets(self):
        self.assertEqual(set(subsets((1,2,1),2)),{(1,2,0),(1,0,1),(0,2,1)})
        self.assertEqual(subsets((1,2,2),0),[(0,0,0)])

    def test_gate(self):
        y=bytes([0,1])
        bad=bytes([1,0])
        options={s:(y if 1 in s and 2 not in s else bad) for s in product(range(3),repeat=3)}
        result=one(y,options,dict(size=[2,2],correct=[[[2,2],[0,0]]]*3))
        self.assertEqual(result[0]["gateVsAll_V"],0)
        self.assertEqual(result[3]["gate_V"],-1)
        self.assertEqual(result[1]["kept"],2)
        self.assertAlmostEqual(result[1]["random_acc"],100/3)
        self.assertAlmostEqual(result[1]["gateVsRandom_V"],660)
        self.assertEqual(contrast(y,bad,y,0)["V"],-1510)


if __name__=="__main__":
    unittest.main()
