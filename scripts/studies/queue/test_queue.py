"""Small synthetic games check the utility identity and a strict common-truth bound."""
from itertools import product
import unittest


def score(p,z,t):
    return 0 if p==z else 990 if t==z else -1510 if t==p else -10


def gap(p,z,r,t):
    d=int(z!=p)-int(r!=p)
    return 1000*(int(z==t)-int(r==t))-500*d*int(p==t)-10*d


class QueueTests(unittest.TestCase):
    def test_common_truth_formula(self):
        for p,z,r,t in product(range(4),repeat=4):
            self.assertEqual(gap(p,z,r,t),score(p,z,t)-score(p,r,t))

    def test_opposite_predictions_cannot_both_win(self):
        games=[(0,0,1),(0,1,0)]
        loose=sum(max(gap(*g,t) for t in range(2)) for g in games)
        tight=max(sum(gap(*g,t) for g in games) for t in range(2))
        self.assertEqual((loose,tight),(2500,0))

    def test_pivotal_count_is_bounded_by_votes(self):
        # Fixed retrieval order. Vary votes, class and local substitute.
        for ids in [(0,),(1,),(0,1,2)]:
            for x in product(range(2),repeat=4):
                before=int(sum(x[j] for j in ids)>len(ids)//2)
                for j in range(4):
                    after=int(sum(x[h]^(j==h) for h in ids)>len(ids)//2)
                    self.assertLessEqual(int(before!=after),int(j in ids))
                    if len(ids)==1:
                        self.assertEqual(before!=after,j in ids)


if __name__=='__main__':
    unittest.main()
