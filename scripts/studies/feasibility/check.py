"""Verify the design grid using integer products and exact binomial enumeration."""
from fractions import Fraction as Q
from math import comb, exp
from pathlib import Path
import csv
import json
import sys
from power_bound import pilot_upper, power_upper, tail

if not __debug__:
    raise RuntimeError("Keep assertions enabled")
here = Path(__file__).resolve().parent
review = json.loads((here/"review.json").read_text(encoding="utf8"))
assert review["phase"] == "historical-audit-and-design-only"
hist = review["historical"]
assert abs(hist["restricted"]["meanCeiling"]*1000 - 7.12249498998) < 1e-9
assert abs(exp(hist["unrestricted"]["logEvidenceCeiling"]) - 10.57640750355) < 1e-8

for n in range(1, 17):
    for j in range(9):
        p = Q(j,8)
        mass = [comb(n,k)*p**k*(1-p)**(n-k) for k in range(n+1)]
        for k in range(n+1):
            assert tail(n,k,p) == sum(mass[k:])
        assert tail(n,None,p) == 0
        for choices in (1, 6):
            missed = sum(mass[k] for k in range(n+1) if pilot_upper(n,k,Q(1,20),choices) < p)
            assert missed <= Q(1,20*choices)
assert pilot_upper(10,10,Q(1,20),1) == 1
for args in [(0,0,Q(1,20),1), (1,2,Q(1,20),1), (1,1,0,1), (1,0,Q(1,20),0)]:
    try:
        pilot_upper(*args)
    except ValueError:
        continue
    raise AssertionError(args)


def above(n, k, savings):
    # Independent integer check of the original b=1, h=1.5, K=.015,
    # target=.01 design. Six fractions f/32, both sides, one primary test.
    den = 32*1525
    mixture_numerator = sum(
        (den+f*(savings+1000-10))**k * (den+f*(savings-10))**(n-k)
        for f in (1,2,4,8,16,24))
    return mixture_numerator > 40*6*den**n


def upward(x):
    # Upper bound rounded toward +infinity in parts per billion.
    return (10**9*x.numerator + x.denominator-1)//x.denominator


rates = [Q(1,200), Q(1,100), Q(1,50), Q(1,20)]
grid = []
for row in review["scenarios"]:
    inputs = row["inputs"].copy()
    n = inputs.pop("pools")
    saving = Q(str(inputs.pop("savingCeiling"))) * 1000
    assert saving.denominator == 1
    assert inputs == dict(correction=1, regression=1.5, armCostCap=0.015,
                          minimumNet=0.01, familySize=1, familyAlpha=0.05)
    k = row["minimumPools"]
    if k is None:
        assert not above(n,n,int(saving))
    else:
        assert above(n,k,int(saving)) and (not k or not above(n,k-1,int(saving)))
    # Illustrative pilot inputs only. No benchmark or unseen label here.
    p, bound = power_upper(n,k,pilot_pools=1000,possible=10,alpha=Q(1,20),choices=6)
    grid.append([n, int(saving), k, *(upward(tail(n,k,q)) for q in rates), upward(p), upward(bound)])
assert [(g[0],g[1]) for g in grid] == [(n,s) for n in (499,998,2000,4000) for s in (-1,0,5,15)]
header = ["pools","saving_per_1000","minimum_pools","q005_ppb","q010_ppb","q020_ppb","q050_ppb",
          "pilot_upper_ppb","pilot_power_upper_ppb"]
path = here/"planning.csv"
if sys.argv[1:] == ["--record"]:
    with path.open("x", newline="", encoding="utf8") as f:
        csv.writer(f, lineterminator="\n").writerows([header,*grid])
elif sys.argv[1:] in ([], ["--scipy"]):
    with path.open(newline="", encoding="utf8") as f:
        rows = list(csv.reader(f))
    assert rows[0] == header and [list(map(int,r)) for r in rows[1:]] == grid
    if sys.argv[1:]:
        from scipy.stats import binom, binomtest
        cp = binomtest(10,1000,alternative="less").proportion_ci(
            confidence_level=1-0.05/6, method="exact").high
        assert 0 <= float(p)-cp < 1e-9
        for n, _, k, *_ in grid:
            for rate in [*rates,p]:
                assert abs(float(tail(n,k,rate))-binom.sf(k-1,n,float(rate))) < 1e-12
        print("Verified 80 cells and the pilot upper endpoint against SciPy")
else:
    raise ValueError("Expected no arguments or --scipy for verification")
print("Checked all",len(grid),"designs, exact small binomial tails and pilot coverage")
