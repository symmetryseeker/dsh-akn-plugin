"""Post-hoc feasibility bounds and sensitivity to dependent checking errors."""
from collections import Counter, defaultdict
from functools import lru_cache
import json
from math import fsum, isclose

from panel import HERE, read, fit
from replay import decisions

DEFAULTS = {"private":3, "central":2}
SIZES = ("adopt","binary","ten")


def potential():
    _,train,test,old,held = read()
    configs = fit(train,old)
    counts = {name:defaultdict(Counter) for name in DEFAULTS}
    for key,action in decisions(test,configs):
        y = held[key]
        for name,i in DEFAULTS.items():
            d = y[action[i]]
            adopt = int(not d and y[action[4]])
            binary = int(not d and (y[action[1]] or y[action[2]]))
            ten = int(not d and any(y))
            assert adopt <= binary <= ten
            row = counts[name][test[key].date]
            row[d,sum(y)] += 1
            row["adopt"] += adopt
            row["binary"] += binary
            row["ten"] += ten
            row["n"] += 1
    return counts


def distribution(days):
    keys = [(d,k) for d in (0,1) for k in range(d,10+d)]
    def per_thousand(key):
        return 1000*fsum(row[key]/row["n"] for row in days.values())/len(days)
    weights = {key:per_thousand(key) for key in keys}
    b = [per_thousand(k) for k in SIZES]
    assert isclose(fsum(weights.values()),1000)
    assert isclose(fsum(weights[0,k] for k in range(1,10)),b[-1])
    assert isclose(weights[0,0]+b[-1]+fsum(weights[1,k] for k in range(1,11)),1000)
    return weights,dict(noPass=weights[0,0],correctDefault=1000-weights[0,0]-b[-1],
                        recoverable=dict(zip(SIZES,b)),
                        added=[b[0],b[1]-b[0],b[2]-b[1]],
                        ceilingV={k:0.99*v-1 for k,v in zip(SIZES,b)})


@lru_cache(maxsize=None)
def search(g,b,t,f):
    # Good accepted, bad accepted and expected probes of g+b remaining candidates.
    if not g+b:
        return (0.,0.,0.)
    good,bad,cost = 0.,0.,1.
    for amount,ok,miss in ((g,1,f),(b,0,t)):
        if amount:
            p = amount/(g+b)
            x,y,z = search(g-ok,b-(1-ok),t,f)
            good += p*((1-miss)*ok + miss*x)
            bad += p*((1-miss)*(1-ok) + miss*y)
            cost += p*miss*z
    return good,bad,cost


def independent(d,k,t,f):
    x,y,z = search(k-d,9-k+d,t,f)
    reject = f if d else t
    return ((1-d)*reject*x,d*reject*y,reject*(x+y),1+reject*z)


def shared(d,k,t,f):
    # One all-or-none rejection bit per true class for this position.
    return tuple(fsum(pt*pf*independent(d,k,rt,rf)[i]
                      for rt,pt in ((1,t),(0,1-t)) for rf,pf in ((1,f),(0,1-f)))
                 for i in range(4))


def operating_point(weights,t,f,rho):
    buckets = [[],[],[],[]]
    for (d,k),w in weights.items():
        lo,hi = independent(d,k,t,f),shared(d,k,t,f)
        for col,a,b in zip(buckets,lo,hi):
            col.append(w*((1-rho)*a+rho*b))
    g,l,m,probes = map(fsum,buckets)
    v = g-1.5*l-0.01*m-1
    assert g+l <= m+1e-8 and 1000-1e-8 <= probes <= 10000+1e-8
    return dict(t=t,f=f,common=rho,gain=g,loss=l,changes=m,checks=probes/1000,
                VfreeChecks=v,V=v-0.001*probes,priceAtTen=(v-10)/probes)


def result():
    out = {}
    for name,days in potential().items():
        weights,summary = distribution(days)
        grid = [operating_point(weights,t,f,rho) for rho in (0,0.5,1)
                for t in (0.5,0.8,0.95,1) for f in (0,0.02,0.05,0.1,0.2)]
        for x in grid:
            if x["t"]==1 and x["f"]==0:
                assert isclose(x["VfreeChecks"],summary["ceilingV"]["ten"])
        out[name] = dict(bounds=summary,distribution={f"{d},{k}":w for (d,k),w in weights.items()},
                         grid=[{k:round(v,10) for k,v in x.items()} for x in grid])
    return out


if __name__=="__main__":
    report = result()
    (HERE/"frontier.json").write_text(json.dumps(report,indent=2)+"\n",encoding="utf8",newline="\n")
    for name,res in report.items():
        print(name,res["bounds"])
        for row in res["grid"]:
            if row["t"]==0.8 and row["f"]==0.05:
                print(row)
