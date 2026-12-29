"""Reconstruct the registered four-arm test, pool means and betting interval from move records."""
from collections import Counter
from decimal import Decimal as D, getcontext
from hashlib import sha256
from math import prod
from pathlib import Path
import csv
import json
import re
import sys
from path_witness import setup, replay

if not __debug__:
    raise RuntimeError("Keep assertions enabled")
assert sys.argv[1:] in ([], ["--data"])
getcontext().prec = 45
here = Path(__file__).resolve().parent


def text(name):
    return (here / name).read_text(encoding="utf8")


def digest(s):
    return sha256(s.encode()).hexdigest()


def near(actual, expected):
    assert abs(D(str(actual)) - D(expected)) < D("1e-11"), (actual, expected)


def evidence(values, m):
    return sum(prod(1 + (D(f) / 32) * (x/m - 1) for x in values)
               for f in (1, 2, 4, 8, 16, 24)) / 6


def solve_lower(values):
    # Independent direct products at high precision. No JS logs or fitted bets.
    lo, hi = D(0), D(1)
    for _ in range(60):
        m = (lo + hi) / 2
        if evidence(values, m) > 40:
            lo = m
        else:
            hi = m
    return lo


def read_data():
    data = Path(".work/boxoban-59-test.txt").read_bytes()
    assert sha256(data).hexdigest() == result["testSHA256"]
    pieces = data.decode("ascii").rstrip().split("\n\n")
    assert len(pieces) == 1000
    by_id = {}
    for i, block in enumerate(pieces):
        key, *rows = block.splitlines()
        assert key == f"; {i}" and len(rows) == 10 and all(len(r) == 10 for r in rows)
        by_id[i] = {complex(x, y): c for y, r in enumerate(rows) for x, c in enumerate(r) if c != "#"}
    return by_id


result = json.loads(text("heldout.json"))
registration = json.loads(text("registration.json"))
calibration = json.loads(text("calibration.json"))
report = result["report"]
assert result["study"] == 59 and result["phase"] == "held-out"
assert result["release"] == registration["release"]
assert result["testSHA256"] == registration["files"]["test"]
assert report["registeredDigest"] == registration["pairedRouteDigest"]
assert result["calibration"] == calibration["selectedDigest"]
assert result["winner"] == calibration["winner"] == "stall-128"
assert result["denominator"] == 512000 and result["independentHostSafety"] == "unknown"
assert registration["design"] == dict(correction=1, regression=1.5, armCostCap=0.015,
                                      minimumNet=0.01, familySize=1, familyAlpha=0.05)
assert set(result["source"]) == {"heldout.mjs", "checkpoint.mjs"}
for path, expected in result["source"].items():
    assert digest(text(path)) == expected
assert digest(text("heldout.csv")) == result["csvSHA256"]
with (here / "heldout.csv").open(encoding="utf8", newline="") as f:
    rows = list(csv.DictReader(f))
assert len(rows) == 4000
boards = read_data() if sys.argv[1:] else None
groups = {g[0]: g for g in registration["index"]["duplicates"]}
assert groups == {211: [211, 441], 446: [446, 866]}
pools = [groups.get(i, [i]) for i in range(1000) if i not in (441, 866)]
assert len(pools) == report["pools"] == 998 and report["complete"] and not report["stale"]
totals = {k: dict(solved=0, budget=0, exhausted=0, invalid=0, activations=0, reads=0, lookups=0,
                  bytes=0, expanded=0, costUnits=0, correctedVsL=0, regressedVsL=0) for k in "LPXD"}
counts = dict(pairs=0, corrected=0, regressed=0, missingLabels=0, missingCosts=0,
              silent=0, delivered=0, unknownDelivery=0, incompleteLookups=0, adverse=0)
heads, decisions = [], set()
gains, costs, net, optimistic = [], [], [], []
changes, exposed = [], 0
# Descriptive, conditional on this fixed set. Do not treat the oracle as an arm.
work, extra_reads, attainable = D(0), D(0), D(0)
cell = Counter()
for pool, ids in enumerate(pools):
    gain, delta, perfect = D(0), D(0), D(0)
    for i in ids:
        offset = 4*counts["pairs"]
        group = rows[offset:offset+4]
        counts["pairs"] += 1
        l, p, x, d = group
        risk = int(l["risk"])
        assert risk in (0, 1)
        if boards is not None:
            start = setup(boards[i])
            assert start[3] == risk
        for arm, r in zip("LPXD", group):
            assert (int(r["level"]), int(r["pool"]), r["arm"], int(r["risk"])) == (i, pool, arm, risk)
            n, at = int(r["expanded"]), None if not r["read_at"] else int(r["read_at"])
            assert 0 <= n <= 512
            if arm == "L":
                assert at is None
            elif arm in "XD" and risk:
                assert at == 0
            else:
                assert at is None or 128 <= at < 512 and at <= n
            channel = ("none" if at is None else "direct" if arm == "D" else
                       "offer" if arm == "X" and risk else "lookup")
            assert r["channel"] == channel
            read = channel in ("offer", "lookup")
            assert int(r["bytes"]) == 1014 * read
            cost = 512 + 10*n + 1536*(at is not None) + 512*(arm == "X")
            assert cost == int(r["cost_units"]) <= 7680
            if arm in "PX":
                assert re.fullmatch("sha256:[a-f0-9]{64}", r["decision"])
                decisions.add(r["decision"])
            else:
                assert not r["decision"]
            if arm == "X":
                assert re.fullmatch("sha256:[a-f0-9]{64}", r["checkpoint"])
                heads.append(r["checkpoint"])
            else:
                assert not r["checkpoint"]
            moves, outcome = r["moves"], r["outcome"]
            assert outcome in ("solved", "budget", "exhausted")
            assert (outcome == "solved") == bool(moves)
            if not moves:
                assert (outcome == "budget") == (n == 512)
            assert re.fullmatch("[urdlURDL]*", moves) and len(moves) == int(r["steps"])
            assert sum(c.isupper() for c in moves) == int(r["pushes"]) <= n
            if boards is not None and moves:
                replay(boards[i], start, moves)
            t = totals[arm]
            t[outcome] += 1
            t["activations"] += at is not None
            t["reads"] += read
            t["lookups"] += channel == "lookup"
            t["bytes"] += int(r["bytes"])
            t["expanded"] += n
            t["costUnits"] += cost
            t["correctedVsL"] += bool(moves and not l["moves"])
            t["regressedVsL"] += bool(not moves and l["moves"])
        for key in ("moves", "outcome", "read_at", "expanded", "steps", "pushes"):
            assert x[key] == d[key]
            if not risk:
                assert p[key] == x[key]
        assert (p["read_at"] != x["read_at"]) == bool(risk)
        counts["delivered"] += risk
        counts["silent"] += 1 - risk
        a, b = bool(p["moves"]), bool(x["moves"])
        corrected, regressed = not a and b, a and not b
        counts["corrected"] += corrected
        counts["regressed"] += regressed
        gain += 512000*corrected - 768000*regressed
        delta += int(x["cost_units"]) - int(p["cost_units"])
        # With P fixed, a perfect intervention at zero cost pointwise
        # dominates every possible valid treatment, even on silent tasks.
        perfect += 512000*int(not a) + int(p["cost_units"])
        if risk:
            exposed += not a
            attainable += D(int(not a)) / len(ids)
            extra_reads += D(int(not p["read_at"])) / len(ids)
            work += D(p["expanded"]) / len(ids)
            cell[p["channel"], a, b] += 1
        if a != b:
            changes.append((i, p["read_at"], p["expanded"], x["expanded"], "gain" if b else "loss"))
    gains.append(gain / len(ids))
    costs.append(delta / len(ids))
    net.append((gain - delta) / len(ids))
    optimistic.append(perfect / len(ids) / 512000)

assert totals == result["stats"] and counts == report["counts"]
assert len(decisions) == 2000 and len(set(heads)) == result["sameDirect"] == 1000
assert report["asOf"] == "2026-01-01T00:00:00.000Z"
stamp = json.dumps([report["registeredDigest"], report["asOf"], heads], separators=(",", ":"))
assert "sha256:" + digest(stamp) == report["evidenceDigest"]
assert counts["delivered"] == result["changedTiming"] and exposed == result["exposedPullFailures"]
assert result["worst"] == [dict(pool=j, levels=pools[j], netUnits=v) for j, v in enumerate(net) if v == min(net)]
for side, arm in [("pull", "P"), ("push", "X")]:
    near(report["knownCost"][side], D(totals[arm]["costUnits"])/512000)
for key, values in [("gross", gains), ("incrementalCost", costs), ("observedNet", net)]:
    for bound in ["lower", "upper"]:
        near(report[key][bound], sum(values)/len(pools)/512000)
# Use the full registered support, never the observed extrema.
low, high = D("-1.515"), D("1.015")
xs = [(v/512000-low)/(high-low) for v in net]
lower = low + (high-low)*solve_lower(xs)
upper = high - (high-low)*solve_lower([1-x for x in xs])
near(report["confidence"]["lower"], lower)
near(report["confidence"]["upper"], upper)
assert result["statisticalGate"] == (lower > D("0.01"))
assert report["advice"] == ("pause" if upper < 0 else "hold")
ceiling = (attainable - D("0.001")*len(pools) - D("0.003")*extra_reads + 10*work/512000)*1000/len(pools)
assert all(v/512000 <= u <= high for v, u in zip(net, optimistic))
target = (D("0.01")-low)/(high-low)
max_e = evidence([(u-low)/(high-low) for u in optimistic], target)
assert max_e < 40
print("Validated", len(rows), "rows,", len(heads), "checkpoints,", len(net), "pools. Path replay:", boards is not None)
print("Net/1000, conditional confidence limits:", *(round(x*1000, 8) for x in (sum(net)/len(net)/512000, lower, upper)))
print("Changes:", changes)
print("Trigger cells:", cell, "optimistic ceiling/1000:", round(ceiling, 8))
print("Post hoc perfect zero-cost bound/1000:", round(sum(optimistic)*1000/len(pools), 8),
      "final e-value bound:", round(max_e, 8), "required > 40")
