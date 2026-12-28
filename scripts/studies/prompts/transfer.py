"""Compute policies without seeing the receiver's responses on evaluation columns."""
from math import lcm

from panel import DEV, META, MODELS, NAMES, TEMPLATES, REPEATS, digest, family, local_stats, masks

FAMILIES=[family(m) for m in NAMES]
# Coefficients in quarters, ordered L, A, P. Resolve ties by smaller P then larger A.
MIXES=[(4-p-a,a,p) for p in range(5) for a in range(4-p,-1,-1)]
POLICIES=("local","cold","private","shared","peer","prior","equal","outside","scrambled")


def prior_for(data,subjects):
    # One common denominator makes ties exact even across unequal subject sizes.
    base=lcm(*(META["subjects"][s] for s in subjects))
    denominator=base*len(subjects)
    totals=[[0]*100 for _ in MODELS]
    for s in subjects:
        w=base//META["subjects"][s]
        for i in MODELS:
            for t,row in enumerate(data[s][i]):
                totals[i][t]+=row.bit_count()*w
    return denominator,totals


def mix_choice(local,peers,prior,denom,weights):
    # L=local/4, A=prior/denom and P=peers/56.
    l,a,p=weights
    u,v,w=14*l*denom,56*a,p*denom
    scores=[u*x+v*y+w*z for x,y,z in zip(local,prior,peers)]
    return scores.index(max(scores))


def fit(data):
    assert set(data)==set(DEV)
    accuracy=[[0.0]*len(MIXES) for _ in MODELS]
    for s in DEV:
        denominator,priors=prior_for(data,[k for k in DEV if k!=s])
        correct=[[0]*len(MIXES) for _ in MODELS]
        for r in REPEATS:
            pilots,held=masks(s,r)
            local=local_stats(data[s],pilots)
            all_scores=list(map(sum,zip(*local)))
            for i in MODELS:
                peers=[a-b for a,b in zip(all_scores,local[i])]
                for h,weights in enumerate(MIXES):
                    choice=mix_choice(local[i],peers,priors[i],denominator,weights)
                    correct[i][h]+=(data[s][i][choice]&held).bit_count()
        for i in MODELS:
            for h,x in enumerate(correct[i]):
                accuracy[i][h]+=x/((META["subjects"][s]-60)*len(REPEATS)*len(DEV))
    result={}
    for i,name in enumerate(NAMES):
        scores=[round(x,12) for x in accuracy[i]]
        private=max(range(5),key=scores.__getitem__)
        shared=max(range(len(MIXES)),key=scores.__getitem__)
        result[name]=dict(private=MIXES[private],shared=MIXES[shared],validation=scores)
    return result


def choose(s,r,counts,prior,weights):
    denominator,priors=prior
    pooled=list(map(sum,zip(*counts)))
    offsets=[1+int.from_bytes(digest(f"aen35/shuffle/{s}/{r}/{i}"),"big")%99 for i in MODELS]
    scrambled=[v[k:]+v[:k] for k,v in zip(offsets,counts)]
    null_total=list(map(sum,zip(*scrambled)))
    by_family={}
    for f in set(FAMILIES):
        others=[v for j,v in enumerate(counts) if FAMILIES[j]!=f]
        by_family[f]=(len(others),list(map(sum,zip(*others))))
    choices=[]
    for i,name in enumerate(NAMES):
        own=counts[i]
        peers=[a-b for a,b in zip(pooled,own)]
        count,other=by_family[FAMILIES[i]]
        cold=[14*x+3*y for x,y in zip(own,peers)]
        outside=[count*x+3*y for x,y in zip(own,other)]
        placebo=[14*x+3*(y-z) for x,y,z in zip(own,null_total,scrambled[i])]
        def best(v):
            return v.index(max(v))
        def warm(mode):
            return mix_choice(own,peers,priors[i],denominator,weights[name][mode])
        action=(best(own),best(cold),warm("private"),warm("shared"),best(peers),
                best(priors[i]),best(pooled),best(outside),best(placebo))
        assert len(action)==len(POLICIES)
        choices.append(action)
    return choices
