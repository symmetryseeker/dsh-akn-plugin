"""Recount the public pilot records without running the receiver or the JS screen."""
from collections import Counter
from decimal import Decimal as D, getcontext
from fractions import Fraction as Q
from hashlib import sha256
from math import prod
from pathlib import Path
import csv
import json
import sys

if not __debug__:
    raise RuntimeError("Keep assertions enabled")
getcontext().prec = 52
here = Path(__file__).resolve().parent
sys.path.insert(0,str(here.parent/"feasibility"))
from power_bound import tail


def read(name):
    return json.loads((here/name).read_text(encoding="utf8"))


def fingerprint(x):
    return sha256(json.dumps(x,sort_keys=True,separators=(",",":")).encode()).hexdigest()


def decimal(q):
    return D(q.numerator)/q.denominator


def near(x, y):
    assert abs(D(str(x)) - y) < D("1e-10"), (x,y)


def trace(name, header):
    with (here/name).open(encoding="utf8",newline="") as f:
        reader = csv.reader(f)
        assert next(reader) == header.split(",")
        return [[v if i==2 and name=="choice.csv" else int(v) for i,v in enumerate(row)]
                for row in reader]


lock, design, pull, bounds = (read(f+".json") for f in ("inputs","design","pull","bounds"))
assert pull["phase"] == "dev-pull-only" and bounds["phase"] == "baseline-only"
assert pull["lock"] == fingerprint(lock)
assert bounds["bounds"]["registeredDigest"] == design["pairedRouteDigest"]
assert design["assumptions"] == dict(correction=1,regression=1.5,armCostCap=0.005,minimumNet=0.01,
                                     familySize=1,familyAlpha=0.05,savingCeiling=-0.001,pools=745)
rules = ["none","system","user","overlap","diagnostic","short-system","uncertain-diagnostic"]
choice = trace("choice.csv","pool,frame,rule,passed,lag")
assert fingerprint(choice) == pull["choiceDigest"]
sizes = lock["splits"]["choice"]["sizes"]
assert len(choice) == sum(sizes)*7
totals = {k:dict(correct=0,read=0,fixed=0,lost=0,net=Q(0)) for k in rules}
j = 0
for pool, n in enumerate(sizes):
    for frame in range(n):
        base = choice[j][3]
        for k in rules:
            p,i,rule,y,lag = choice[j]
            j += 1
            assert (p,i,rule)==(pool,frame,k) and y in (0,1) and 0 <= lag <= 6
            assert k != "none" or lag==0
            t = totals[k]
            t["correct"] += y
            t["read"] += lag>0
            t["fixed"] += y>base
            t["lost"] += y<base
            t["net"] += Q(1000*(y>base)-1500*(y<base)-3*(lag>0),n*len(sizes))
winner = max(rules,key=lambda k:totals[k]["net"])
for t in totals.values():
    t["net"] = str(t["net"])
assert totals == pull["choice"] and winner == pull["winner"] == bounds["selected"]
screen = trace("screen.csv","pool,frame,passed,lag,offer_lag,changed")
assert fingerprint(screen) == pull["screenDigest"] == bounds["screenDigest"]
sizes = lock["splits"]["screen"]["sizes"]
assert len(screen) == sum(sizes)
m = len(sizes)
restricted, free, opportunities = [], [], []
observed = Counter()
j = 0
for pool,n in enumerate(sizes):
    upper = relaxed = eligible = 0
    for frame in range(n):
        p,i,y,lag,offer,changed = screen[j]
        j += 1
        assert (p,i)==(pool,frame) and y in (0,1) and changed in (0,1)
        assert 0 <= lag <= 6 and 0 <= offer <= 6
        assert not changed or (offer and offer != lag)
        assert not offer or changed or lag
        observed[bool(offer),changed,y] += 1
        price = 1+3*(lag>0)
        eligible += changed*(1-y)
        upper += 1000*changed*(1-y) + (price-5 if changed else -1)
        relaxed += 1000*(1-y)+price
    opportunities.append(eligible)
    restricted.append(Q(upper,1000*n))
    free.append(Q(relaxed,1000*n))
assert pull["screen"] == dict(correct=sum(r[2] for r in screen),read=sum(bool(r[3]) for r in screen))
assert bounds["offerConditions"] == sum(bool(r[4]) for r in screen)
assert bounds["changedContexts"] == sum(r[5] for r in screen)
assert bounds["bounds"]["counts"] == dict(tasks=j,pools=m,pullFailures=j-pull["screen"]["correct"],
    eligibleFailures=sum(opportunities),missingLabels=0,missingCosts=0,unknownExposure=0,
    invariant=j-bounds["changedContexts"],possiblePools=sum(k>0 for k in opportunities))

bets = [D(k)/32 for k in [1,2,4,8,16,24]]
target = D("0.010")
def factor(f,u):
    return 1+f*(u-target)/D("1.515")


for name, values in [("restricted",restricted),("unrestricted",free)]:
    # Direct decimal product, independent of the log-mixture implementation.
    e = sum(prod(factor(f,decimal(v)) for v in values) for f in bets)/6
    mean = decimal(sum(values)/m)
    out = bounds["bounds"][name]
    near(out["meanCeiling"],mean)
    near(out["logEvidenceCeiling"],e.ln())
    assert out["meanBlocked"] == (mean < target)
    assert out["evidenceBlocked"] == (e < 40)
    print(name,"mean/1000",round(mean*1000,8),"e",round(e,8))
print("Offer, different context, baseline passed:",observed)
print("Eligible errors per pool:",Counter(opportunities))
k = design["frontier"]["minimumPools"]
def envelope(count):
    return sum(factor(f,D("0.999"))**count * factor(f,D("-0.001"))**(m-count) for f in bets)/6
assert envelope(k-1) <= 40 < envelope(k)
for pct in (1,2,5,10):
    print("Scenario q%",pct,"probability upper",float(tail(m,k,Q(pct,100))))

# Post-hoc explanation only. For each f, AM-GM bounds its product by
# the m-th power evaluated at the mean. No X predictions or new tests.
lo,hi = D(0),D(1)
for _ in range(80):
    mid = (lo+hi)/2
    if sum(factor(f,mid-D("0.001"))**m for f in bets) > 6*40:
        hi = mid
    else:
        lo = mid
mass = decimal(sum(Q(c,n) for c,n in zip(opportunities,sizes,strict=True))/m)
print("Post-hoc weighted opportunity share",round(mass,10),"minimum to clear evidence",round(lo,10))
assert mass < lo
