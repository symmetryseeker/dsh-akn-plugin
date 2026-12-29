"""Exhaust finite games, including the uniform-witness versus adaptive-oracle gap."""
from itertools import product
import unittest
from replay import bounds, support


class FiniteGames(unittest.TestCase):
    def test_games(self):
        cases=[(-4,),(-2,1),(-2,0,3),(0,1,4),(1,),(0,)]
        games=0
        for n in range(1,5):
            for model in product(cases,repeat=n):
                lo,hi,mask=bounds(list(map(min,model)),list(map(max,model)))
                table=[]
                for m in range(2**n):
                    table.append([sum(x[i] for i in range(n) if m>>i&1)-max(sum(x),0)
                                  for x in product(*model)])
                self.assertEqual(lo,max(map(min,table)))
                self.assertEqual(hi,max(map(max,table)))
                self.assertEqual(lo,min(table[mask]))
                games+=1
        self.assertEqual(games,1554)

    def test_incomplete(self):
        self.assertEqual(bounds([-10],[10])[:2],(-10,0))
        self.assertEqual(bounds([20,-17],[23,-11])[:2],(11,17))
        self.assertEqual(bounds([0,0],[0,0]),(0,0,0))

    def test_labels(self):
        self.assertEqual(support(0,1,1),(-1,))
        self.assertEqual(support(0,0,1),(-1511,-11,989))
        self.assertEqual(support(0,1,0),(-991,9,1509))
        self.assertEqual(support(0,1,2),(-1001,-1,999))


if __name__=='__main__':
    unittest.main()
