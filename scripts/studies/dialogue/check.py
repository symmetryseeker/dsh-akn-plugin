"""Synthetic tests only. No downloads, historical labels or development files required."""
import json
import unittest
from fractions import Fraction as Q
from prepare import HERE, file_digest, tokens
from receiver import Receiver, RULES, differs, past
from pilot import score


class Check(unittest.TestCase):
    def test_design(self):
        lock = json.loads((HERE/"inputs.json").read_text(encoding="utf8"))
        self.assertEqual(len(lock["files"]), 21)
        self.assertEqual(lock["services"], 17)
        for f, h in lock["source"].items():
            self.assertEqual(file_digest(f),h)
        for name, n, k in (("fit",1241,12878), ("choice",496,5242), ("screen",745,7957)):
            s = lock["splits"][name]
            self.assertEqual((s["pools"],s["dialogues"],s["frames"]),(n,n,k))
            self.assertEqual(len(s["sizes"]),n)
            self.assertEqual(sum(s["sizes"]),k)
            self.assertGreater(min(s["sizes"]),0)

    def test_causal_prefix(self):
        turns = [("USER",[str(j)]) for j in range(10)]
        self.assertEqual([t[0] for t in past(turns,7)], [6,5,4,3,2,1])
        self.assertEqual(past(turns,0), [])
        self.assertEqual(tokens("Ａ  b!! " + "1 "*70), ["a","b"]+["1"]*62)
        model = Receiver({"s":["A","B"]}).fit([])
        self.assertEqual(model.choose("s",turns[:8],7),model.choose("s",turns,7))
        self.assertEqual(model.choose("s",turns,7)[2][0],6)
        self.assertIsNone(model.choose("s",turns,0)[2])
        self.assertFalse(differs((1,"USER",["x"]),(3,"USER",["x"])))
        self.assertTrue(differs((1,"USER",["x"]),(3,"SYSTEM",["x"])))
        self.assertFalse(differs((1,"USER",["x"]),None))

    def test_model(self):
        def record(i, word, label):
            turns = [("SYSTEM",[word]),("USER",["ok"])]
            return [(str(i), turns, [(1,"s",{"state":{"active_intent":label}})])]
        block = [record(0,"book","B"),record(1,"find","A")]
        model = Receiver({"s":["A","B"]}).fit(block)
        now, choices, offer = model.choose("s",block[0][0][1],1)
        self.assertEqual(now,{"A":2,"B":2})
        self.assertEqual(model.scores("s","SYSTEM",["book"],False),{"A":Q(1,3),"B":Q(2,3)})
        self.assertEqual(model.predict("s",now,None),"A")
        self.assertEqual(model.predict("s",now,offer),"B")
        self.assertIsNone(choices["user"])
        totals, trace = score(model,block,RULES)
        self.assertEqual(len(trace),14)
        self.assertEqual(totals["system"]["net"],994)
        self.assertEqual(model.margin({"A":4,"B":1}),4)
        original = model.predict
        called = []
        def single(service, scores, card):
            called.append(card)
            return original(service,scores,card)
        model.predict = single
        _, screen = score(model,block,["none"])
        self.assertEqual(called,[None,None])
        self.assertEqual([row[-1] for row in screen],[1,1])


if __name__ == "__main__":
    unittest.main()
