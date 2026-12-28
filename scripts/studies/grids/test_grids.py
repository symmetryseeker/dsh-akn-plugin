"""Behavioral checks for the grammar, training boundary and prefix implementation."""
from collections import Counter
import json
import unittest

from blind import (HERE, PROGRAMS, MODES, data, orders, grid, rank, descriptor,
                   select, run, NODES, BUDGETS, IDS, matches, prediction)
from grade import read_locked


class TestGrids(unittest.TestCase):
    def test_programs(self):
        self.assertEqual(len(set(PROGRAMS)),275)
        for x in [("2",), ("0000","0110","0100"), ("210","021","102"), ("5"*30,)*30]:
            for p in PROGRAMS:
                y = run(x,p)
                if y is not None:
                    self.assertTrue(1<=len(y)<=30 and 1<=len(y[0])<=30)
                    self.assertTrue(all(len(r)==len(y[0]) and r.isdigit() for r in y))
            self.assertEqual(run(run(x,"cw"),"ccw"),x)
            self.assertEqual(run(run(x,"anti"),"anti"),x)
        self.assertEqual(run(("012","210"),"cw"),("20","11","02"))
        self.assertEqual(run(("00000","01110","01010","01110","00000"),"hole-8")[2],"01810")
        self.assertEqual(run(("010","000","100","010"),"split-h-union-2"),("220","020"))
        self.assertEqual(run(("0000","0210","0000"),"crop|lr"),("12",))

    def test_messages(self):
        bank = data("history")
        saved = json.loads((HERE/"messages.json").read_bytes())["cards"]
        self.assertEqual(Counter(c[1] for c in saved if c[-1]),Counter({0:6,1:4,2:10,3:8}))
        self.assertEqual(len({x for pairs in bank.values() for x,y in pairs}),8*len(bank))
        self.assertFalse(set(bank)&set(data("queries")["transfer"]))
        with self.assertRaises(AssertionError):
            data("labels")
        sig = ("same","2","known")
        self.assertEqual(rank([],sig),IDS)
        self.assertEqual(rank([(3,sig),(2,sig),(3,sig)],sig)[:2],(3,2))

    def test_true_prefix(self):
        # Re-evaluate short prefixes with no preview of any later programs.
        source = json.loads((HERE/"messages.json").read_bytes())
        router = orders(source["cards"])
        for phase,tasks in data("queries").items():
            limit = 40 if phase=="repeat" else 30
            for f in sorted(tasks)[::13]:
                ex,tests = tasks[f][0]
                demos = [(grid(x),grid(y)) for x,y in ex]
                xs = [grid(x) for x in tests]
                row = select(phase,f,demos,xs,router)
                plan = router(descriptor(demos),None)
                for i in NODES:
                    for tag,ordering in (("P",plan["private"][i]),("S",plan["shared"])):
                        for k in BUDGETS:
                            for n,j in enumerate(ordering[:k],1):
                                if matches(j,demos,limit) and prediction(j,xs,limit) is not None:
                                    want = (j,n)
                                    break
                            else:
                                want = (-1,k)
                            self.assertEqual(want,row["actions"][i][MODES.index(tag+str(k))])

    def test_scope(self):
        trace,labels = read_locked()
        self.assertEqual(len(trace),2000)
        repeat = data("queries")["repeat"]
        for f,episodes in repeat.items():
            seen = {x for x,y in data_cache[f]}
            for d,tests in episodes:
                self.assertEqual(len(d),3)
                self.assertEqual(len(tests),2)
                seen.update([x for x,y in d]+tests)
            self.assertEqual(len(seen),28)
        self.assertEqual(sum(len(e[0]) for e in labels["transfer"].values()),419)


data_cache = data("history")

if __name__=="__main__":
    unittest.main()
