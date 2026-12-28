"""Frozen scoring. Python standard library only. Independent units are the 16 datasets."""
from fractions import Fraction
import gzip
from hashlib import sha256
import json
from math import comb,fsum
from pathlib import Path
from random import Random

HERE=Path(__file__).resolve().parent
PRIMARY="shifted.GM"
SECONDARY=["shifted.GP","shifted.GA","shifted.GT","forecast.GM","clean.GP","clean.GA"]
PAIRS=("GM","GP","GA","GT","AP","MP","TP")


def avg(rows):
    return {k:fsum(r[k] for r in rows)/len(rows) for k in rows[0]}


def contrast(y,a,b,fee):
    gain=loss=change=0
    for x,z,v in zip(a,b,y):
        if x!=z:
            gain+=x==v
            loss+=z==v
            change+=1
    n=len(y)
    return dict(gain=1000*gain/n,loss=1000*loss/n,change=1000*change/n,
                deltaPP=100*(gain-loss)/n,V=(1000*gain-1500*loss-10*change)/n-fee)


def pick(info,kind,pos):
    denominators=info["count"]
    assert min(denominators)>=2
    scores=[]
    for j,options in enumerate(info["reviews"]):
        numerators=options[kind if j==pos else 0]
        assert len(numerators)==len(denominators)
        assert all(0<=v<=d for v,d in zip(numerators,denominators))
        scores.append(sum(Fraction(v,d) for v,d in zip(numerators,denominators)))
    assert len(scores)==3
    gate=sum(1<<i for i,v in enumerate(scores) if v>1)
    top=sum(1<<i for i in sorted(range(3),key=lambda i:-scores[i])[:2])
    matched=[m for m in range(8) if m.bit_count()==gate.bit_count()]
    assert len(matched)==comb(3,gate.bit_count()) and gate in matched
    return dict(P=[0],A=[7],T=[top],G=[gate],M=matched)


def one(y,options,info,kind,pos):
    masks=pick(info,kind,pos)
    gate=masks["G"][0]
    row=dict(kept=gate.bit_count(),records=gate.bit_count()*sum(info["count"]))
    if kind:
        row.update(specialPass=(gate>>pos)&1,cleanPass=(gate&~(1<<pos)).bit_count()/2,
                   specialError=info["errors"][pos]/sum(info["count"]) if kind==2 else 1)
    else:
        row["cleanPass"]=gate.bit_count()/3
    for a,choices in masks.items():
        row[a+"_acc"]=fsum(100*sum(x==t for x,t in zip(options[m],y))/len(y)
                           for m in choices)/len(choices)
    for ab in PAIRS:
        a,b=ab
        results=avg([contrast(y,options[u],options[v],int(b=="P"))
                     for u in masks[a] for v in masks[b]])
        assert abs(row[a+"_acc"]-row[b+"_acc"]-results["deltaPP"])<1e-8
        row.update({ab+"_"+k:v for k,v in results.items()})
    return row


def panel():
    load=lambda k:json.loads((HERE/(k+".json")).read_bytes())
    lock,refs,book=map(load,["lock","inputs","reviews"])
    for k,h in lock["versions"].items():
        assert sha256((HERE/k).read_bytes().replace(b"\r\n",b"\n")).hexdigest()==h
    raw=gzip.decompress((HERE/"predict.gz").read_bytes())
    assert sha256(raw).hexdigest()==lock["sha256"]
    target=gzip.decompress((HERE/"target.gz").read_bytes())
    assert sha256(target).hexdigest()==(HERE/"target.sha256").read_text().strip()
    assert len(refs)==16 and list(refs)==list(book)
    p=q=0
    datasets={}
    for name,ref in refs.items():
        n,c=ref["uniqueTest"],len(ref["counts"])
        y=target[q:q+n]
        q+=n
        assert len(y)==n and max(y)<c
        nodes=datasets[name]={}
        assert len(book[name])==16
        for i,model in enumerate(lock["models"]):
            allocations=nodes[model]=[]
            for r in range(4):
                info=book[name][4*i+r]
                assert info["count"]==[min(8,num//4) for num in ref["counts"].values()]
                runs={}
                for kind,key in enumerate(lock["scenarios"]):
                    placements=[]
                    for pos in (range(3) if kind else [-1]):
                        opts=[raw[p+t*n:p+(t+1)*n] for t in range(8)]
                        p+=8*n
                        assert all(len(x)==n and max(x)<c for x in opts)
                        if not kind:
                            clean=opts
                        else:
                            assert all(opts[j]==clean[j] for j in range(8) if not (j>>pos&1))
                        placements.append(one(y,opts,info,kind,pos))
                    runs[key]=avg(placements)
                allocations.append(runs)
    assert p==len(raw)==lock["bytes"] and q==len(target)
    return lock,datasets


def sign(vals):
    assert len(vals)==16
    k=sum(round(v,8)>10 for v in vals)
    return k,sum(comb(16,j) for j in range(k,17))/65536


def adjust(tests):
    order=sorted(SECONDARY,key=lambda k:tests[k]["p"])
    bound=0
    for j,key in enumerate(order):
        res=tests[key]
        bound=min(1.,max(bound,(len(order)-j)*res["p"]))
        res["holm"]=bound


def inference(tasks):
    rng=Random(4501)
    draws=[[rng.randrange(16) for _ in range(16)] for _ in range(20000)]
    results={}
    for key in [PRIMARY]+SECONDARY:
        env,pair=key.split(".")
        vs=[r[env][pair+"_V"] for r in tasks.values()]
        k,p=sign(vs)
        sampling=sorted(fsum(vs[j] for j in ix)/16 for ix in draws)
        omit=[(fsum(vs)-v)/15 for v in vs]
        results[key]=dict(V=fsum(vs)/16,over10=k,p=p,interval=[sampling[499],sampling[19499]],
                          omit=[min(omit),max(omit)])
    adjust(results)
    main=results[PRIMARY]
    main["passes"]=main["p"]<.05 and main["V"]>10 and main["omit"][0]>0
    return results


def tidy(obj):
    if isinstance(obj,dict):
        return {k:tidy(v) for k,v in obj.items()}
    if isinstance(obj,list):
        return list(map(tidy,obj))
    return round(obj,10) if isinstance(obj,float) else obj


def score():
    lock,data=panel()
    env=lock["scenarios"]
    blend=lambda rows:{key:avg([row[key] for row in rows]) for key in env}
    cells={n:{m:blend(group) for m,group in rows.items()} for n,rows in data.items()}
    tasks={n:blend(list(by_model.values())) for n,by_model in cells.items()}
    models={m:blend([d[m] for d in cells.values()]) for m in lock["models"]}
    overall=blend(list(tasks.values()))
    summary=tidy(dict(tests=inference(tasks),overall=overall,tasks=tasks,receivers=models))
    (HERE/"results.json").write_text(json.dumps(summary,indent=2)+"\n",encoding="utf8",newline="\n")
    (HERE/"cells.json").write_text(json.dumps(tidy(cells),separators=(",",":"))+"\n",encoding="utf8",newline="\n")
    print(summary["tests"])


if __name__=="__main__":
    score()
