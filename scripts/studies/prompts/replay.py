"""Score two fixed contrasts once per subject. Repeated allocations stay nested."""
from hashlib import sha256
import csv
import json
from math import fsum
from random import Random
from statistics import stdev

from panel import HERE, META, NAMES, MODELS, REPEATS, DEV, TEST, read, local_stats, masks
from transfer import prior_for, choose, POLICIES

CONTRASTS = (("cold","local"),("shared","private"))
STAT_KEYS = ("delta_pp","corrected_pp","regressed_pp","utility_per_1000")


def inference(diffs):
    n=len(TEST)
    assert all(len(x)==n==45 for x in diffs)
    a,b=[[round(x*10**9) for x in y] for y in diffs]
    threshold=[abs(sum(a)),abs(sum(b))]
    tail=[0,0]
    flip=Random(3501)
    for _ in range(200_000):
        v=w=0
        for x,y in zip(a,b):
            if flip.getrandbits(1):
                v+=x
                w+=y
            else:
                v-=x
                w-=y
        tail[0]+=abs(v)>=threshold[0]
        tail[1]+=abs(w)>=threshold[1]
    rng=Random(3502)
    boot=[[],[]]
    for _ in range(20_000):
        ix=[rng.randrange(n) for _ in range(n)]
        for h,values in enumerate(diffs):
            boot[h].append(fsum(values[i] for i in ix)/n)
    p=[(k+1)/200001 for k in tail]
    q=[0.,0.]
    running=0.
    for j,h in enumerate(sorted(range(2),key=p.__getitem__)):
        running=max(running,min(1.,(2-j)*p[h]))
        q[h]=running
    out=[]
    for h,values in enumerate(diffs):
        samples=sorted(boot[h])
        drop=[(fsum(values)-v)/(n-1) for v in values]
        delta=fsum(values)/n
        sig=delta>0 and q[h]<.05
        out.append(dict(positive=sum(x>0 for x in values),negative=sum(x<0 for x in values),
                        sd_pp=stdev(values),CI95_pp=[samples[499],samples[19499]],
                        leaveOneOut_pp=[min(drop),max(drop)],tail=tail[h],p=p[h],holm=q[h],
                        significant=sig,practical=sig and delta>=1 and min(drop)>0))
    return out


def average(rows):
    return {key:fsum(row[key] for row in rows)/len(rows) for key in rows[0]}


def effect(g,l,n):
    return dict(zip(STAT_KEYS,(100*(g-l)/n,100*g/n,100*l/n,1000*(g-1.5*l)/n)))


def grade():
    matrices=read()
    weights=json.loads((HERE/"weights.json").read_text())
    assert weights["development"]==DEV
    prior=prior_for(matrices,DEV)
    counts={}
    ledger=[]
    fingerprints=sha256()
    for s in TEST:
        matrix=matrices[s]
        evaluated=(META["subjects"][s]-60)*len(REPEATS)
        correct=[[0]*len(POLICIES) for _ in MODELS]
        pairs=[[[0,0] for _ in CONTRASTS] for _ in MODELS]
        random=[0]*len(MODELS)
        for r in REPEATS:
            pilots,held=masks(s,r)
            selections=choose(s,r,local_stats(matrix,pilots),prior,weights["weights"])
            for i,row in enumerate(selections):
                fingerprints.update(bytes(row))
                selected=[matrix[i][t]&held for t in row]
                for k,bits in enumerate(selected):
                    correct[i][k]+=bits.bit_count()
                for h,(tr,base) in enumerate(CONTRASTS):
                    x,y=selected[POLICIES.index(tr)],selected[POLICIES.index(base)]
                    pairs[i][h][0]+=(x&~y).bit_count()
                    pairs[i][h][1]+=(y&~x).bit_count()
                random[i]+=sum((bits&held).bit_count() for bits in matrix[i])
        counts[s]=[]
        for i in MODELS:
            summary=dict(zip(POLICIES,[100*v/evaluated for v in correct[i]]))
            summary["uniform"]=random[i]/evaluated
            for h,(tr,base) in enumerate(CONTRASTS):
                g,l=pairs[i][h]
                assert g-l==correct[i][POLICIES.index(tr)]-correct[i][POLICIES.index(base)]
                summary.update({f"H{h+1}_{k}":v for k,v in effect(g,l,evaluated).items()})
            counts[s].append(summary)
            ledger.append([s,i,evaluated,*correct[i],random[i],*pairs[i][0],*pairs[i][1]])
    with (HERE/"paired.csv").open("w",encoding="utf-8",newline="") as f:
        w=csv.writer(f,lineterminator="\n")
        w.writerow(["subject","model","denominator",*POLICIES,"uniform_sum","H1_gain","H1_loss","H2_gain","H2_loss"])
        w.writerows(ledger)
    subjects={s:average(counts[s]) for s in TEST}
    bymodel={NAMES[i]:average([counts[s][i] for s in TEST]) for i in MODELS}
    tests=inference([[subjects[s][h+"_delta_pp"] for s in TEST] for h in ("H1","H2")])
    for h,test in zip(("H1","H2"),tests):
        test["positiveModels"]=sum(m[h+"_delta_pp"]>0 for m in bymodel.values())
        test["negativeModels"]=sum(m[h+"_delta_pp"]<0 for m in bymodel.values())
    return dict(subjects=TEST,columns=sum(META["subjects"][s] for s in TEST),
                fingerprint=fingerprints.hexdigest(),overall=average(list(subjects.values())),
                H1=tests[0],H2=tests[1],byModel=bymodel)


if __name__=="__main__":
    report=grade()
    (HERE/"summary.json").write_text(json.dumps(report,indent=2)+"\n",encoding="utf-8",newline="\n")
    for key in ("overall","H1","H2"):
        print(key,report[key])
