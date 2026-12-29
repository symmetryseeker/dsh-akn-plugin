"""Finite checks on the verification mechanism, independent of all benchmark outcomes."""
import unittest
from itertools import product
from decisions import select,corrected


class Budget(unittest.TestCase):
    def test_one_unchecked_source(self):
        # Re-index each source by its fixed conflict-priority order. Exhaust all
        # 2^12 error patterns of the unique late source under each identity.
        for late in range(3):
            for pattern in product((0,1),repeat=12):
                given=[0]*36
                truth=[0]*36
                truth[12*late:12*(late+1)]=pattern
                seen={}
                def ask(j):
                    if j not in seen:
                        seen[j]=truth[j]
                    return seen[j]
                plan=select(given,given,[False]*3,ask)
                self.assertEqual(len(seen),3)
                d=corrected(given,plan['D'],ask)
                r=corrected(given,plan['R'],truth.__getitem__)
                self.assertEqual(len(seen),6)
                self.assertEqual(sum(d)-sum(r),pattern[0]*(pattern[2]+pattern[3]))
                self.assertEqual(plan['D']==plan['R'],not pattern[0])

    def test_priority_does_not_read_future(self):
        local=[0]*36
        for i in (3,5,10,11,18,24):
            local[i]=1
        calls=[]
        def answer(j):
            self.assertIn(j,(3,18,24))
            calls.append(j)
            return int(j==3)
        plan=select([0]*36,local,[False]*3,answer)
        self.assertEqual(calls,[3,18,24])
        self.assertEqual(plan['D'],[3,18,24,5,10,11])
        self.assertEqual(plan['R'],[3,18,24,5,12,25])

    def test_extra_correction_can_hurt(self):
        # A single nearest neighbour is correctly relabelled to its own class,
        # different from the target's class. The target prediction becomes wrong.
        def nearest(labels):
            return labels[min(range(3),key=lambda i:abs([0,2,8][i]-3))]
        self.assertEqual(nearest([0,0,1]),0)
        self.assertNotEqual(nearest([0,1,1]),0)


if __name__=='__main__':
    unittest.main()
