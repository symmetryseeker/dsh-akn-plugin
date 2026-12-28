"""Study 37. All strategies choose before held-out pass masks are consulted."""
from collections import defaultdict
import csv
from fractions import Fraction
from hashlib import sha256
import json
from math import fsum
from random import Random
from statistics import stdev

from panel import COLUMNS, HERE, LEVELS, METHODS, read, fit, decide

BASES = METHODS[:4]+("shift","full")
DIAGS = ("gain","loss","change")


def blank():
    return [0]*(1+len(METHODS)+len(BASES)*3)


def infer(days):
    n = len(days)
    assert n==64
    raw = [round(x*10**8) for x in days]
    threshold = abs(sum(raw))
    flip = Random(3701)
    tail = 0
    for _ in range(200000):
        total = 0
        for x in raw:
            total += x if flip.getrandbits(1) else -x
        tail += abs(total)>=threshold
    rng = Random(3702)
    floats = list(map(float,days))
    samples = sorted(fsum(floats[rng.randrange(n)] for _ in range(n))/n for _ in range(20000))
    leave = [(sum(days)-x)/(n-1) for x in days]
    p = (tail+1)/200001
    return dict(daysPositive=sum(x>0 for x in days), daysNegative=sum(x<0 for x in days),
                sd=stdev(floats), interval95=[samples[499],samples[19499]],
                dropDay=[float(min(leave)),float(max(leave))],tail=tail,p=p,
                positiveSignificant=p<0.05 and sum(days)>0)


def decisions(test, configs):
    for key in sorted(test):
        check = test[key]
        for _,rules in configs:
            action = decide(check,rules[check.model])
            assert action[4]==action[-1] and len(action)==len(METHODS)
            yield key,action


def compare(row,base):
    index = 1+len(METHODS)+3*BASES.index(base)
    gain,loss,change = row[index:index+3]
    assert gain-loss==row[1+METHODS.index("shared")]-row[1+METHODS.index(base)]
    assert gain+loss<=change<=row[0]
    fee = 0 if base=="shift" else 1
    return Fraction(1000*gain-1500*loss-10*change,row[0])-fee


def describe(rows):
    def ratio(i):
        return fsum(row[i]/row[0] for row in rows)/len(rows)
    accuracy = {k:100*ratio(i+1) for i,k in enumerate(METHODS)}
    stats = {}
    for j,base in enumerate(BASES):
        g,l,m = [1000*ratio(1+len(METHODS)+3*j+i) for i in range(3)]
        unpriced = g-1.5*l
        stats[base] = dict(gain=g,loss=l,changes=m,deltaPP=(g-l)/10,
                           unpriced=unpriced,breakEvenSurcharge=unpriced-0.01*m,
                           V=float(sum(compare(row,base) for row in rows)/len(rows)))
    return dict(days=len(rows),accuracy=accuracy,sharedVs=stats)


def run():
    meta,train,test,past,held = read()
    configs = fit(train,past)
    hashes = sha256()
    totals = defaultdict(blank)
    for key,action in decisions(test,configs):
        hashes.update(bytes(action))
        r = test[key]
        y = [held[key][t] for t in action]
        values = [1,*y]
        for base in BASES:
            k = METHODS.index(base)
            values.extend((int(y[4]>y[k]),int(y[4]<y[k]),int(action[4]!=action[k])))
        for scope in ("all",r.model,r.level):
            row = totals[scope,r.date]
            for j,v in enumerate(values):
                row[j] += v
    days = sorted({r.date for r in test.values()})
    def rows(scope):
        return [totals[scope,d] for d in days if (scope,d) in totals]
    overall = describe(rows("all"))
    tests = infer([compare(row,"private") for row in rows("all")])
    tests["replicationScreen"] = (tests["positiveSignificant"] and tests["dropDay"][0]>0
                                  and overall["sharedVs"]["private"]["V"]>=10
                                  and overall["sharedVs"]["central"]["V"]>0)
    with (HERE/"daily.csv").open("w",encoding="utf8",newline="") as fp:
        w = csv.writer(fp,lineterminator="\n")
        w.writerow(["date","positions",*METHODS,*(k+"_"+d for k in BASES for d in DIAGS)])
        for date in days:
            w.writerow([date,*totals["all",date]])
    network = []
    for packets,rules in configs:
        network.append(dict(packets=packets,shared=rules[0][1],private=[rule[0] for rule in rules]))
    return dict(fingerprint=hashes.hexdigest(),overall=overall,primary=tests,
                byLevel={k:describe(rows(k))["sharedVs"]["private"] for k in LEVELS},
                byModel={m:describe(rows(i))["sharedVs"]["private"] for i,m in enumerate(meta["models"])},
                network=network)


if __name__=="__main__":
    results = run()
    (HERE/"summary.json").write_text(json.dumps(results,indent=2)+"\n",encoding="utf8",newline="\n")
    for k in ("overall","primary","byLevel"):
        print(k,results[k])
