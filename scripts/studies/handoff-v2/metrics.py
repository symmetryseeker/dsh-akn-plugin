"""Offline scoring, matched resampling and exact sign randomization."""
import collections, math, random, re, string
from statistics import mean

NUM = re.compile(r"#### (-?[\d,.]+)",re.ASCII)
DROP = str.maketrans("", "", string.punctuation)
ARTICLES = re.compile(r"\b(?:a|an|the)\b")

def tokens(span):
    return ARTICLES.sub(" ",span.lower().translate(DROP)).split()

def overlap(p,g):
    if not p or not g:
        return float(p==g)
    matched=sum((collections.Counter(p)&collections.Counter(g)).values())
    return 2*matched/(len(p)+len(g))

def score(row,gold):
    raw=row.get("text","").strip()
    bad=row.get("error") or ("incomplete" if row.get("stop")!="stop" else "empty" if not raw else None)
    if bad:
        return dict(exact=0,f1=0.0,invalid=bad,prediction="")
    if row["suite"]=="gsm8k":
        match=NUM.search(raw)
        pred=match[1].replace(",","") if match else ""
        ok=int(bool(pred) and pred==gold["answers"][0])
        return dict(exact=ok,f1=float(ok),invalid="" if match else "no_marker",prediction=pred)
    pred="" if raw=="NO_ANSWER" else raw
    keys=[tokens(x) for x in gold["answers"] if tokens(x)] or [[]]
    p=tokens(pred)
    return dict(exact=int(p in keys),f1=max(overlap(p,g) for g in keys),invalid="",prediction=pred)

def quantile(values,q):
    a=sorted(values)
    u=(len(a)-1)*q
    i=math.floor(u)
    return a[i]+(a[math.ceil(u)]-a[i])*(u-i)

def paired_interval(strata,seed,draws=10000):
    """Resample questions (never individual calls). Preserve size of each stratum."""
    rng=random.Random(seed)
    n=sum(len(v) for v in strata.values())
    sim=[sum(sum(rng.choices(v,k=len(v))) for v in strata.values())/n for _ in range(draws)]
    return [quantile(sim,q) for q in (0.025,0.975)]

def sign_p(deltas):
    """Two-sided sign flips on integer within-item sums, conditioning on magnitudes."""
    dist={0:1}
    for x in deltas:
        if not x:
            continue
        nxt=collections.Counter()
        for u,n in dist.items():
            nxt[u+x]+=n
            nxt[u-x]+=n
        dist=nxt
    return sum(n for u,n in dist.items() if abs(u)>=abs(sum(deltas)))/sum(dist.values())

def holm(ps):
    out={}
    previous=0
    for i,k in enumerate(sorted(ps,key=ps.get)):
        previous=max(previous,min(1,ps[k]*(len(ps)-i)))
        out[k]=previous
    return out

def comparison(pairs,seed):
    assert pairs
    by_id=collections.defaultdict(list)
    gain=loss=0
    for a,b in pairs:
        assert (a["task"],a["recipient"],a["round"])==(b["task"],b["recipient"],b["round"])
        d=b["exact"]-a["exact"]
        gain+=int(d==1)
        loss+=int(d==-1)
        by_id[(b["stratum"],b["task"])].append(d)
    assert len({len(v) for v in by_id.values()})==1
    strata=collections.defaultdict(list)
    for key in sorted(by_id):
        strata[key[0]].append(mean(by_id[key]))
    effects=[sum(v) for v in by_id.values()]
    return dict(delta=(gain-loss)/len(pairs),cells=len(pairs),gains=gain,losses=loss,
                items=len(effects),better=sum(x>0 for x in effects),worse=sum(x<0 for x in effects),
                interval=paired_interval(strata,seed),p=sign_p(effects))
