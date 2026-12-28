"""Study 44. Score every fault placement and integrate over all size-matched subsets."""
from fractions import Fraction
from itertools import combinations,product
from functools import lru_cache
from pathlib import Path
import gzip
from hashlib import sha256
import json
from math import comb
from grade import read,mean,summarize

HERE=Path(__file__).resolve().parent


def accept(correct,counts):
    assert len(correct)==len(counts)>1
    assert all(0<=g<=n and n>0 for g,n in zip(correct,counts))
    return sum(Fraction(g,n) for g,n in zip(correct,counts))>1


def subsets(mask,k):
    return [tuple(v if j in keep else 0 for j,v in enumerate(mask))
            for keep in combinations(range(3),k)]


def contrast(y,a,b,fee):
    g=l=m=ok=0
    for t,x,z in zip(y,a,b):
        ok+=x==t
        if x!=z:
            m+=1
            g+=x==t
            l+=z==t
    n=len(y)
    return dict(acc=100*ok/n,gain=1000*g/n,loss=1000*l/n,changed=1000*m/n,
                V=(1000*g-1500*l-10*m)/n-fee)


def one(y,options,info):
    passes=[[accept(seq,info["size"]) for seq in peer] for peer in info["correct"]]
    assert len(passes)==3 and all(len(p)==2 for p in passes)
    groups=[[] for _ in range(4)]
    private=(0,0,0)

    @lru_cache(None)
    def pair(a,b,fee):
        return contrast(y,options[a],options[b],fee)

    for mask in product((1,2),repeat=3):
        bad=mask.count(2)
        chosen=tuple(v if passes[j][v-1] else 0 for j,v in enumerate(mask))
        k=3-chosen.count(0)
        choices=subsets(mask,k)
        assert len(choices)==comb(3,k) and chosen in choices
        row=dict(kept=k,P_acc=pair(private,private,0)["acc"])
        if bad<3:
            row["cleanPass"]=chosen.count(1)/(3-bad)
        if bad:
            row["faultPass"]=chosen.count(2)/bad
        pairs={"all":pair(mask,private,1),"gate":pair(chosen,private,1),
               "random":mean([pair(x,private,1) for x in choices]),
               "gateVsAll":pair(chosen,mask,0),
               "gateVsRandom":mean([pair(chosen,x,0) for x in choices])}
        for name,res in pairs.items():
            row.update({name+"_"+key:val for key,val in res.items()})
        groups[bad].append(row)
    assert list(map(len,groups))==[1,3,3,1]
    return list(map(mean,groups))


def score():
    lock,panels=read()
    info=json.loads((HERE/"audits.json").read_bytes())
    raw=gzip.decompress((HERE/"interventions.bin.gz").read_bytes())
    assert len(raw)==info["bytes"] and sha256(raw).hexdigest()==info["sha256"]
    assert info["study43"]==lock["sha256"]
    pos=0
    by_task={}
    overall=[]
    for code,(c,y,runs) in panels.items():
        n=len(y)
        rows=[]
        checks=info["audit"][code]
        assert len(checks)==16
        for model in lock["models"]:
            for anchor in runs[model]:
                options={}
                for mask in product(range(3),repeat=3):
                    part=raw[pos:pos+n]
                    assert len(part)==n and max(part)<c
                    options[mask]=part
                    pos+=n
                for state,arm in enumerate(("P","S","R")):
                    assert options[(state,)*3]==anchor[arm]
                check=checks[len(rows)]
                assert len(check["size"])==c and sum(check["size"])>0
                rows.append(one(y,options,check))
        by_task[code]=[mean(list(group)) for group in zip(*rows)]
    assert pos==len(raw)
    for group in zip(*by_task.values()):
        overall.append(summarize(mean(list(group))))
    original=json.loads((HERE/"summary.json").read_bytes())["overall"]
    for i,prefix in ((0,"SP"),(3,"RP")):
        assert abs(overall[i]["all_V"]-original[prefix+"_V"])<1e-8
    return dict(overall=overall,tasks={k:list(map(summarize,v)) for k,v in by_task.items()})


if __name__=="__main__":
    result=score()
    (HERE/"faults.json").write_text(json.dumps(result,indent=2)+"\n",encoding="utf8",newline="\n")
    for n,row in enumerate(result["overall"]):
        print(n,{k:round(v,4) for k,v in row.items() if k.endswith(("_V","Pass","_acc","kept"))})
