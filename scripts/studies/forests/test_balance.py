"""Design invariants for the source-matching contrast. No benchmark data."""
from itertools import permutations, product
import unittest
from grade import mark

I = range(4)
OFFSETS = [tuple((r+d)%4 for r in I) for d in I]


def linear_contrast(a):
    # 16 times the diagonal mean minus 16 times the complete mean.
    return 4*sum(a[i][i] for i in I)-sum(map(sum,a))


class MatchedRouting(unittest.TestCase):
    def test_exposure(self):
        for assignment in OFFSETS:
            self.assertEqual(sorted(assignment),list(I))
            for owner in I:
                self.assertEqual(sum(j!=owner for j in assignment),3)
        self.assertEqual(sorted((r,s) for a in OFFSETS for r,s in enumerate(a)),
                         list(product(I,repeat=2)))

    def test_matrix_basis(self):
        # The payoff identities are linear. Equality on 16 basis matrices suffices.
        for r,s in product(I,repeat=2):
            a = [[int(i==r and j==s) for j in I] for i in I]
            def total(route):
                return sum(a[i][j] for i,j in enumerate(route))
            rotations = sum(map(total,OFFSETS))
            self.assertEqual(rotations,1)
            self.assertEqual(sum(map(total,permutations(I))),6*rotations)
            self.assertEqual(linear_contrast(a),4*total(OFFSETS[0])-rotations)
            b = [[a[i][j]+14*i-7*j-1 for j in I] for i in I]
            self.assertEqual(linear_contrast(b),linear_contrast(a))

    def test_positive_match_can_lose_to_best_column(self):
        a = [[2*int(i==j)+10*int(j==0) for j in I] for i in I]
        self.assertGreater(linear_contrast(a),0)
        self.assertLess(sum(a[i][i] for i in I),max(map(sum,zip(*a))))

    def test_fee_and_utility(self):
        for p,z,y in product(range(1,8),repeat=3):
            fee_free = mark(p,z,y,False)
            self.assertEqual(fee_free[0],int(p==y)+fee_free[1]-fee_free[2])
            self.assertEqual(fee_free[-1],0 if p==z else 990 if z==y else -1510 if p==y else -10)
            self.assertEqual(mark(p,z,y,True)[-1],fee_free[-1]-1)


if __name__ == '__main__':
    unittest.main()
