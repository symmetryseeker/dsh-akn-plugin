"""Offline tests, including a slow per-observation reference for the random signs."""
from random import Random
import unittest
from stats import exact,holm,task_test,bootstrap


class Tests(unittest.TestCase):
    def test_exact(self):
        self.assertEqual(exact([3]*8),2/256)
        self.assertEqual(exact([-7]*8),2/256)
        self.assertEqual(exact([1,-1]*4),1.)
        self.assertEqual(exact([1,0,0,0,0,0,0,0]),1.)

    def test_multiplicity(self):
        self.assertEqual(holm(dict(a=.6,b=.01,c=.05,d=.03)),dict(b=.04,d=.09,c=.1,a=.6))
        self.assertEqual(bootstrap([4]*8),dict(interval=[4,4],omit=[4,4]))

    def test_compressed(self):
        x = [-16,354,2510,920,4340,-9020,5,9,11,-1008,13,-19,257]
        rng = Random(4310)
        n = 0
        for _ in range(50000):
            mask = rng.getrandbits(len(x))
            total = sum(v if (1<<i)&mask else -v for i,v in enumerate(x))
            n += abs(total)>=abs(sum(x))
        self.assertEqual((n+1)/50001,task_test(x,4310))


if __name__=="__main__":
    unittest.main()
