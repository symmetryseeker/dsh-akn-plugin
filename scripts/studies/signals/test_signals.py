"""Offline verification of thresholds, matched selection and asymmetric utility."""
import unittest
from grade import pick,one,sign,contrast,adjust,SECONDARY


class Tests(unittest.TestCase):
    def test_primary(self):
        self.assertEqual(sign([10]*16),(0,1))
        self.assertEqual(sign([11]*12+[10]*4),(12,2517/65536))
        self.assertGreater(sign([11]*11+[0]*5)[1],.05)
        self.assertEqual(sign([12]*16),(16,1/65536))

    def test_holm(self):
        rows={k:{"p":p} for k,p in zip(SECONDARY,[.01,.01,.02,.03,.041,.9])}
        adjust(rows)
        self.assertEqual([row["holm"] for row in rows.values()],[.06,.06,.08,.09,.09,.9])

    def test_strict(self):
        sample=dict(count=[2,2],reviews=[[[2,2]]*3,[[2,2]]*3,[[2,0]]*3],errors=[0]*3)
        a=pick(sample,0,-1)
        self.assertEqual(a["G"],[3])
        self.assertEqual(a["M"],[3,5,6])
        self.assertEqual(a["T"],[3])
        y=bytes([0,1])
        wrong=bytes([1,0])
        opts=[y if i==3 else wrong for i in range(8)]
        result=one(y,opts,sample,1,0)
        self.assertEqual(result["GM_V"],660)
        self.assertEqual(result["GP_V"],989)
        self.assertEqual(contrast(y,wrong,y,0)["V"],-1510)

    def test_empty(self):
        sample=dict(count=[2,2,3],reviews=[[[1,1,0]]*3]*3,errors=[0]*3)
        a=pick(sample,1,1)
        self.assertEqual(a["G"],[0])
        self.assertEqual(a["T"],[3])
        self.assertEqual(a["M"],[0])
        self.assertEqual(one([0],[[0]]*8,sample,0,-1)["GP_V"],-1)


if __name__=="__main__":
    unittest.main()
