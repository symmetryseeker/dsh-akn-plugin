"""Synthetic controls. No data download or inference required."""
import itertools
import unittest
from metrics import score,sign_p,holm,comparison,paired_interval

def trial(kind,text,answers,stop="stop"):
    return score({"suite":kind,"text":text,"stop":stop},{"answers":answers})

class Controls(unittest.TestCase):
    def test_math(self):
        for text,expected in [("#### -1,300",1),("-1300",0),("#### 1300",0),("#### -1300.0",0),("#### 1 #### -1300",0)]:
            self.assertEqual(trial("gsm8k",text,["-1300"])["exact"],expected)
    def test_empty_is_not_an_abstention(self):
        self.assertEqual(trial("squad2","NO_ANSWER",[])["exact"],1)
        self.assertEqual(trial("squad2","",[])["exact"],0)
        self.assertEqual(trial("squad2","NO_ANSWER",[],"length")["exact"],0)
        self.assertEqual(trial("squad2","NO_ANSWER",["Paris"])["exact"],0)
    def test_spans(self):
        self.assertEqual(trial("squad2","The RIVER.",["River","river water"])["exact"],1)
        self.assertAlmostEqual(trial("squad2","deep river",["river"])["f1"],2/3)
        self.assertAlmostEqual(trial("squad2","river river",["river"])["f1"],2/3)
    def test_permutation(self):
        for d in [[1,-1,3,4,1],[0,0,0],[-5]*6]:
            null=[sum(x*y for x,y in zip(s,d)) for s in itertools.product((1,-1),repeat=len(d))]
            self.assertEqual(sign_p(d),sum(abs(k)>=abs(sum(d)) for k in null)/len(null))
        self.assertEqual(holm({"a":0.02,"b":0.03}),{"a":0.04,"b":0.04})
    def test_strata(self):
        self.assertEqual(paired_interval({"a":[0,0],"b":[1,1]},"fixed",100),[0.5,0.5])
    def test_questions_are_units(self):
        def make(i,y,r=1):
            return dict(task=i,exact=y,recipient="x",round=r,stratum="a")
        pairs=[(make(i,0,r),make(i,i,r)) for i in (0,1) for r in (1,2,3)]
        stats=comparison(pairs,"t")
        self.assertEqual([stats["items"],stats["cells"],stats["better"],stats["gains"]],[2,6,1,3])
        self.assertAlmostEqual(stats["delta"],0.5)
        self.assertRaises(AssertionError,comparison,pairs[:-1],"bad")

if __name__=="__main__":
    unittest.main()
