"""Open evaluation outputs only after verifying the blind action manifest."""
from collections import Counter, defaultdict
import csv
from hashlib import sha256
import gzip
import json
from random import Random
from statistics import stdev

from blind import HERE, PHASES, MODES, BUDGETS, write_json

PAIRS = [(f"S{k}",f"P{k}",1) for k in BUDGETS]+[
    ("S8","static",1), ("S8","unchecked",0), ("S8","provisional",0),
    ("S8","frequency",0), ("S8","exclude",0), ("S8","exhaustive",1)]
PRIMARY = "S8-P8"


def read_locked():
    lock = json.loads((HERE/"lock.json").read_bytes())
    for filename in ("actions.csv","messages.json"):
        assert sha256((HERE/filename).read_bytes()).hexdigest()==lock[filename]
    raw = gzip.decompress((HERE/"trace.json.gz").read_bytes())
    assert sha256(raw).hexdigest()==lock["trace"]
    answers = gzip.decompress((HERE/"labels.json.gz").read_bytes())
    assert sha256(answers).hexdigest()==json.loads((HERE/"source.json").read_bytes())["labels"]
    return {(phase,f,n):row for phase,f,n,row in json.loads(raw)},json.loads(answers)


def collect():
    trace,answers = read_locked()
    counts = {phase:defaultdict(Counter) for phase in PHASES}
    solved = set()
    with (HERE/"actions.csv").open(encoding="utf8") as fp:
        for row in csv.DictReader(fp):
            phase,f,n,i = row["phase"],row["family"],int(row["episode"]),int(row["receiver"])
            y = answers[phase][f][n]
            choices = trace[phase,f,n]["outputs"]
            key = phase,f,n,i
            assert key not in solved
            solved.add(key)
            tally = counts[phase][f]
            tally["n"]+=1
            out,tries,hit = {},{},{}
            for name in MODES:
                slot,k = row[name].split("/")
                out[name] = choices[slot]
                tries[name] = int(k)
                hit[name] = int(out[name]==y)
                tally[name] += hit[name]
                tally[name+"_checks"] += tries[name]
                tally[name+"_fallback"] += int(slot=="-1")
            assert row["central"]==row["S8"]
            for a,b,surcharge in PAIRS:
                p = a+"-"+b
                g,l = int(hit[a]>hit[b]),int(hit[a]<hit[b])
                change = int(out[a]!=out[b])
                extra = tries[a]-tries[b]
                tally[p+"_gain"] += g
                tally[p+"_loss"] += l
                tally[p+"_change"] += change
                tally[p+"_units"] += 1000*g-1500*l-10*change-extra-surcharge
    assert len(solved)==8000
    return counts


def report(rows):
    total = Counter()
    for row in rows:
        total.update(row)
    n = total["n"]
    out = dict(positions=n,arms={},pairs={})
    for m in MODES:
        out["arms"][m] = dict(accuracy=100*total[m]/n,attempts=total[m+"_checks"]/n,
                             fallback=total[m+"_fallback"]/n)
    for a,b,_ in PAIRS:
        p = a+"-"+b
        g,l,c,u = [total[p+"_"+s] for s in ("gain","loss","change","units")]
        assert total[a]-total[b]==g-l and g+l<=c<=n
        out["pairs"][p] = dict(gain=g,loss=l,change=c,deltaPP=100*(g-l)/n,
                               unpriced=(1000*g-1500*l)/n,V=u/n)
    return out


def infer(values,denom,seed):
    n = len(values)
    assert n==400
    total = sum(values)
    flip = Random(seed)
    tail = 0
    for _ in range(200000):
        trial = 0
        for x in values:
            trial += x if flip.getrandbits(1) else -x
        tail += abs(trial)>=abs(total)
    resample = Random(seed+1)
    boot = sorted(sum(values[resample.randrange(n)] for _ in range(n))/(denom*n) for _ in range(20000))
    leave = [(total-x)/(denom*(n-1)) for x in values]
    return dict(n=n,positive=sum(x>0 for x in values),negative=sum(x<0 for x in values),
                sd=stdev(values)/denom,interval95=[boot[499],boot[19499]],dropOne=[min(leave),max(leave)],
                tail=tail,p=(tail+1)/200001)


def grade():
    data = collect()
    result = {}
    ledger = []
    fields = sorted(next(iter(data["repeat"].values())))
    for phase,seed,denom in zip(PHASES,(4001,4101),(16,4)):
        groups = sorted(data[phase].items())
        rows = [row for f,row in groups]
        assert all(row["n"]==denom and sorted(row)==fields for row in rows)
        ledger.extend([[phase,f,*(row[k] for k in fields)] for f,row in groups])
        r = report(rows)
        units = [row[PRIMARY+"_units"] for row in rows]
        stats = infer(units,denom,seed)
        stats.update(wins=sum(row["S8"]>row["P8"] for row in rows),
                     losses=sum(row["S8"]<row["P8"] for row in rows))
        result[phase] = dict(**r,primary=stats)
    prev = 0.
    for i,phase in enumerate(sorted(PHASES,key=lambda p:result[p]["primary"]["p"])):
        s = result[phase]["primary"]
        v = result[phase]["pairs"][PRIMARY]["V"]
        prev = min(1.,max(prev,(2-i)*s["p"]))
        s.update(holm=prev,positiveSignificant=(v>0 and prev<.05),
                 practical=(v>=10 and s["dropOne"][0]>0))
    with (HERE/"paired.csv").open("w",encoding="utf8",newline="") as fp:
        w = csv.writer(fp,lineterminator="\n")
        w.writerow(["phase","family",*fields])
        w.writerows(ledger)
    return result


if __name__=="__main__":
    result = grade()
    write_json("summary",result)
    for phase,r in result.items():
        print(phase,r["primary"])
        print(r["pairs"][PRIMARY])
        print({k:round(v["accuracy"],4) for k,v in r["arms"].items()})
        print({k:round(v["V"],3) for k,v in r["pairs"].items()})
