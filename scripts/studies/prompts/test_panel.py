"""Boundary checks for split isolation, ties and counterfactual comparisons."""
import json
import unittest
from math import isclose

from panel import DEV, TEST, HERE, MODELS, REPEATS, read, masks, local_stats
from transfer import prior_for, choose, mix_choice, fit
from sources import ranks, corr, choices, neighbors, pilot_halves
from bounds import run


class CheckPanel(unittest.TestCase):
    def test_split_and_actions(self):
        panel = read()
        dev = {s:panel[s] for s in DEV}
        with self.assertRaises(AssertionError):
            fit(panel)
        with self.assertRaises(AssertionError):
            neighbors(panel)
        prior = prior_for(dev, DEV)
        weights = json.loads((HERE/"weights.json").read_bytes())["weights"]
        graph = neighbors(dev)
        for s in TEST:
            for r in REPEATS:
                pilots, held = masks(s, r)
                union = 0
                for p in pilots:
                    self.assertFalse(p & (union | held))
                    union |= p
                left, right = pilot_halves(s, r)
                self.assertEqual((left & right, left | right), (0, union))
                if r in (0,31):
                    def pick(x):
                        return (choose(s, r, local_stats(x,pilots),prior,weights),
                                choices(x,pilots,graph))
                    changed = [[v ^ held for v in row] for row in panel[s]]
                    self.assertEqual(pick(panel[s]), pick(changed))

    def test_ties(self):
        self.assertEqual(mix_choice([4,4], [0,0], [5,5], 11, (1,1,2)), 0)
        self.assertEqual(ranks([7,7,2,3])[0], [2,2,-3,-1])
        self.assertIsNone(corr(ranks([1,1]), ranks([2,1])))
        self.assertEqual(corr(ranks([0,1,1]), ranks([5,0,0])), -1)
        # All policies must fall back to template 0 on an entirely tied panel.
        rows = [[0]*100 for _ in MODELS]
        graph = neighbors({s:rows for s in DEV})
        pilots, _ = masks(TEST[0],0)
        self.assertEqual(choices(rows,pilots,graph), [[0]*6 for _ in MODELS])

    def test_accounting(self):
        bounds = run()
        for filename, labels in (("summary",("H1","H2")),("sources",("same_local","near_local"))):
            stats = json.loads((HERE/(filename+".json")).read_bytes())["overall"]
            for label in labels:
                for key in ("delta_pp", "utility_per_1000"):
                    self.assertAlmostEqual(bounds[label][key], stats[label+"_"+key], places=8)
        primary = json.loads((HERE/"summary.json").read_bytes())["overall"]
        self.assertTrue(isclose(stats["same_local_delta_pp"]-stats["same_cold_delta_pp"],
                                primary["H1_delta_pp"], abs_tol=1e-12))


if __name__ == "__main__":
    unittest.main()
