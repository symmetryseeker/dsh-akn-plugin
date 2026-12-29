"""Small exact voting games. No benchmark labels."""
from itertools import product
import unittest


def winner(labels,weights):
    scores={k:0 for k in labels}
    for y,w in zip(labels,weights):
        scores[y]+=w
    return max(scores,key=scores.get)


def substitute(votes,labels,slot,new,weights):
    return winner([new if i==slot else labels[i] for i in votes],weights)


class LocalInfluence(unittest.TestCase):
    def test_skipping_non_voters_is_exact(self):
        # Seven candidate slots, three actual voters in distance order.
        for labels in product(range(3),repeat=7):
            for votes,weights in [([4],[1]),([6,1,2],[1,1,1]),([0,5,3],[3,2,1])]:
                baseline=winner([labels[i] for i in votes],weights)
                for slot in range(7):
                    for y in range(3):
                        direct=substitute(votes,labels,slot,y,weights)
                        local=(baseline if slot not in votes else substitute(votes,labels,slot,y,weights))
                        self.assertEqual(local,direct)

    def test_two_non_pivotal_edits_can_flip(self):
        v=[0,0,0,0,1]
        for slot in (0,1):
            self.assertEqual(substitute(range(5),v,slot,1,[1]*5),0)
        self.assertEqual(winner([1,1,0,0,1],[1]*5),1)

    def test_single_substitution_does_not_imply_correction(self):
        baseline=winner([1,0,0],[1]*3)
        edited=winner([1,1,0],[1]*3)
        self.assertNotEqual(baseline,edited)
        self.assertEqual([int(edited==t)-int(baseline==t) for t in range(3)],[-1,1,0])


if __name__=='__main__':
    unittest.main()
