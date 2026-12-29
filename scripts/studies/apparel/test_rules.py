"""Toy invariants only. No benchmark files or inference."""
from itertools import product
import unittest

from routing import bounds, choose, gap, route, assignment


class StoppingTests(unittest.TestCase):
    def test_width_then_time_then_stream(self):
        pred = [(1, 1, 1)] * 128
        # Both widest disagreements are resolved before the narrow one is needed.
        pred[1] = (4, 2, 3)
        pred[32] = (2, 2, 3)
        pred[96] = (2, 2, 3)
        reads = []
        def oracle(j):
            reads.append(j)
            return 2
        r = choose(pred, oracle)
        self.assertEqual(reads, r['asked'])
        self.assertEqual(reads, [32, 96])
        self.assertFalse(r['passed'])

    def test_midpoint_when_no_query_is_needed(self):
        pred = [(0, 1, 1)] * 128
        pred[0] = (0, 1, 0)
        r = choose(pred, lambda j: self.fail('unneeded query'))
        self.assertFalse(r['passed'])
        self.assertEqual(r['masks'], [15, 15, 1])
        self.assertEqual(r['disagreements'], 1)

    def test_witness_survives_unseen_answers(self):
        pred = [(1, 1, 1)] * 128
        for j in (0, 1, 32, 33, 66):
            pred[j] = (0, 0, 1)
        def entry(last):
            rows = bytearray()
            for i, (p, t, s) in enumerate(pred):
                y = last if i == 66 else int(i < 32)
                rows.extend([p, t, s, y])
            return route(rows)
        results = [entry(y) for y in range(10)]
        self.assertTrue(all(r['passed'] for r in results))
        self.assertTrue(all(r['masks'][0] & 1 for r in results))
        self.assertTrue(all(66 not in r['asked'] for r in results))
        self.assertTrue(all(r['masks'][:3] == results[0]['masks'][:3] for r in results))

    def test_gap_for_every_class(self):
        for p, t, s, y in product(range(10), repeat=4):
            def value(z):
                if z == p:
                    return 0
                return 990 if z == y else -1510 if p == y else -10
            self.assertEqual(gap(p,t,s,y), value(s)-value(t)-1)

    def test_threshold_and_tie(self):
        self.assertEqual(bounds([1280,-1280,0,0], [1280,-1280,0,0]), (1280,1280,1))
        self.assertEqual(bounds([0]*4, [0]*4), (0,0,0))
        for pool in range(100):
            self.assertEqual(sorted(assignment(pool)), list(range(4)))

    def test_transport_floor(self):
        # l,h are calibration margins, e is a per-stream allowance for future change.
        for history in product((-5, 0, 4), repeat=4):
            for extra in product((0, 2), repeat=4):
                lo = [v-1-e for v, e in zip(history, extra)]
                hi = [v+1+e for v, e in zip(history, extra)]
                floor, _, selected = bounds(lo, hi)
                def gain(mask, d):
                    return sum(x for i,x in enumerate(d) if mask >> i & 1) - max(0, sum(d))
                corners = list(product(*zip(lo,hi)))
                guarantee = [min(gain(m,x) for x in corners) for m in range(16)]
                self.assertEqual((floor, selected), (max(guarantee), guarantee.index(max(guarantee))))


if __name__ == '__main__':
    unittest.main()
