"""Study 39. Calibrate candidate checks from paired evidence, then compare policies."""
from collections import Counter
from functools import lru_cache
from hashlib import sha256
import csv
import json
from math import fsum,isclose

from panel import HERE, COLUMNS, allocate, read
from frontier import operating_point

BITS = range(6)
POLICIES = ("private","shared","shift","full")


def flags_for(table):
    with (HERE/"flags.csv").open(encoding="utf8") as f:
        result = {(q,int(i)):bytes.fromhex(flags) for q,i,flags in list(csv.reader(f))[1:]}
    assert set(result)==set(table)
    assert all(len(v)==10 and max(v)<64 for v in result.values())
    return result


def learn(train, labels, features):
    assert set(labels)==set(train)
    order = allocate(train)
    def send(keys):
        rows = [[0,0] for _ in BITS]
        for k in keys:
            assert train[k].date < "2024-01-01"
            codes,marks = features[k],labels[k]
            good = sum(marks)
            for j in BITS:
                pos = sum(1 for x,y in zip(codes,marks) if y and x&(1<<j))
                neg = sum(1 for x,y in zip(codes,marks) if not y and x&(1<<j))
                rows[j][0] += pos*(10-good-neg)
                rows[j][1] += neg*(good-pos)
        return rows
    def rule(packets):
        return tuple(int(d>=5)-int(d<=-5) for d in
                     (sum(p[j][0]-p[j][1] for p in packets) for j in BITS))
    full = [rule([send([(q,i) for q in order])]) for i in COLUMNS]
    configs,packets = [],[]
    for r in COLUMNS:
        history = [(q,(j+r)%16) for j,q in enumerate(order)]
        private = [send([k for k in history if k[1]==i]) for i in COLUMNS]
        common = rule(private)
        assert common==rule([send(history)])
        packets.append(private)
        configs.append([(rule([private[i]]), common,
                         rule([p if i==j else p[-1:]+p[:-1] for j,p in enumerate(private)]),
                         full[i]) for i in COLUMNS])
    return configs,packets


@lru_cache(maxsize=2048)
def rating(rule):
    return [sum(v if x&(1<<j) else -v for j,v in enumerate(rule)) for x in range(64)]


def accept(rule,features):
    lookup = rating(rule)
    values = [lookup[x] for x in features]
    high = max(values)
    return sum(1<<i for i,v in enumerate(values) if v==high)


def response(allowed,default):
    if allowed & (1<<default):
        return 1<<default,0,1.
    return allowed,1,1+10/(1+allowed.bit_count())


def probability(s,y):
    return (s&y).bit_count()/s.bit_count()


def couple(s,p,y):
    # Condition on the first member of the union in a common random permutation.
    # If it belongs to both sets the outcomes agree. Otherwise the other choice
    # is uniform on its entire set, conditionally on the first element.
    a,b = s&~p,p&~s
    n = (s|p).bit_count()
    gain = ((a&y).bit_count()*(1-probability(p,y))+(b&~y).bit_count()*probability(s,y))/n
    loss = ((a&~y).bit_count()*probability(p,y)+(b&y).bit_count()*(1-probability(s,y)))/n
    return gain,loss


def evaluate():
    _,train,test,history,held = read()
    features = flags_for({**train,**test})
    configs,packets = learn(train,history,features)
    days = Counter(x.date for x in test.values())
    digest = sha256()
    sums = {p:[[],[],[],[]] for p in POLICIES}
    direct, rates, counts = [[],[]], [[],[],[],[],[],[]], Counter()
    for k in sorted(test):
        row,flags = test[k],features[k]
        weight = 1000/(len(days)*days[row.date]*16)
        alternatives = {}
        for group in configs:
            masks = []
            for rule in group[row.model]:
                if rule not in alternatives:
                    alternatives[rule] = accept(rule,flags)
                masks.append(alternatives[rule])
            for mask in masks:
                digest.update(mask.to_bytes(2,"little"))
            y = sum(x<<i for i,x in enumerate(held[k]))
            b = held[k][row.b]
            counts[b,y.bit_count()] += weight
            results = [response(m,row.b) for m in masks]
            for name,(pool,changed,checks) in zip(POLICIES,results):
                correct = probability(pool,y)
                for bucket,v in zip(sums[name],((1-b)*correct,b*(1-correct),changed,checks)):
                    bucket.append(weight*v)
            for bucket,v in zip(direct,couple(results[1][0],results[0][0],y)):
                bucket.append(weight*v)
            rejected = 1023 ^ masks[1]
            dropped = results[1][1]
            for bucket,v in zip(rates,((rejected&~y).bit_count(),(rejected&y).bit_count(),
                                      dropped*(1-b),dropped*b,dropped*(1-b)*bool(y),(1-b)*bool(y))):
                bucket.append(weight*v)
    contrasts = {}
    for name,values in sums.items():
        g,l,m,z = map(fsum,values)
        v = g-1.5*l-.01*m-.001*z-int(name in ("shared","shift"))
        contrasts[name] = dict(gain=g,loss=l,switch=m,checks=z/1000,deltaPP=(g-l)/10,V=v)
    shared,private = contrasts["shared"],contrasts["private"]
    g,l = map(fsum,direct)
    price = .01*(shared["switch"]-private["switch"])+shared["checks"]-private["checks"]+1
    assert isclose((g-l)/10, shared["deltaPP"]-private["deltaPP"],abs_tol=1e-8)
    a,b,c,d,e,h = map(fsum,rates)
    total_good = fsum(w*k for (_,k),w in counts.items())
    default_good = fsum(w*x for (x,_),w in counts.items())
    t,f = a/(10000-total_good),b/total_good
    projected = operating_point(counts,t,f,0)
    def tidy(values):
        return {k:round(v,9) for k,v in values.items()}
    return dict(fingerprint=digest.hexdigest(),features=sha256((HERE/"flags.csv").read_bytes()).hexdigest(),
                againstB={k:tidy(v) for k,v in contrasts.items()},
                sharedVsPrivate=tidy(dict(gain=g,loss=l,deltaPP=(g-l)/10,incrementalCost=price,
                                          V=g-1.5*l-price,differenceVsB=shared["V"]-private["V"])),
                refusal=tidy(dict(allBad=t,allGood=f,defaultBad=c/(1000-default_good),
                                  defaultGood=d/default_good,recoverableBad=e/h)),
                iidProjection=tidy(projected),
                rules=[list(cfg[0][1]) for cfg in configs], packets=packets)


if __name__=="__main__":
    result = evaluate()
    (HERE/"filtering.json").write_text(json.dumps(result,indent=2)+"\n",encoding="utf8",newline="\n")
    for k in ("againstB","sharedVsPrivate","refusal","iidProjection"):
        print(k,result[k])
