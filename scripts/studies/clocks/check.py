"""Clock boundary tests and the finite-phase identity. No outcome fitted parameters."""
import unittest
from unittest.mock import patch
from policy import CATEGORIES, IDS, K, read, route_at, repair, one_step, schedule


class ClockTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        _, data = read()
        cls.seed = [data[c,-1] for c in CATEGORIES]
        cls.stream = [data[c,t] for c in CATEGORIES for t in range(10)]

    def test_every_cutoff(self):
        # Inspect exactly which batches reach selection. Includes warmup and the first delayed update.
        with patch("policy.preferred", side_effect=lambda rows: list(rows)):
            for t in range(50):
                for d in range(1,9):
                    revealed = [row for s,row in enumerate(self.stream) if s+d <= t]
                    for horizon in ("long","recent"):
                        wanted = self.seed+revealed if horizon=="long" else (revealed[-2:] or self.seed)
                        got = route_at(self.seed,self.stream,t,d,horizon)
                        self.assertEqual(got,wanted)

    def test_unreleased_feedback(self):
        # Replace all late, current and future batches, including those across a change point.
        for t in (0,2,10,11,26,40,49):
            for d in (1,4,8):
                altered = [b if s+d <= t else self.seed[(s+1)%5] for s,b in enumerate(self.stream)]
                for h in ("recent","long"):
                    self.assertEqual(route_at(self.seed,self.stream,t,d,h),
                                     route_at(self.seed,altered,t,d,h))

    def test_repair(self):
        action = tuple([1,0,3,4,4]+list(range(5,K)))
        self.assertFalse(one_step(action))
        self.assertEqual(repair(action,5)[:6],(5,5,5,4,4,5))
        self.assertEqual(repair(action,0)[:6],(0,0,0,4,4,5))

    def test_common_phase_decomposition(self):
        # E_ir = 5*K times the centered interaction residual on the raw utility scale.
        for b, maps in zip(self.stream, schedule(self.seed,self.stream), strict=True):
            for prefix in ("recent1","long1","recent4","long4"):
                sync = maps[prefix+"_sync"]
                shifted = maps[prefix+"_stagger"]
                u = [[b.utility4(i,a[i]) for i in IDS] for a in sync]
                sums = list(map(sum,u))
                row = list(map(sum,zip(*u)))
                total = sum(sums)
                for r,a in enumerate(shifted):
                    z = sum(b.utility4(i,a[i]) for i in IDS)
                    residual = 0
                    for i in IDS:
                        p = (r+i)%5
                        residual += 5*K*u[p][i]-K*row[i]-5*sums[p]+total
                    self.assertEqual(5*K*z, (K-1)*total+5*sums[r]+residual)


if __name__ == "__main__":
    unittest.main()
