"""Separate the evaluation side, build local training histories, never grade here."""
from hashlib import sha256
import json
from fetch import HERE,ROOT,NAMES,parse,get


def save(f,obj):
    f.write_text(json.dumps(obj,separators=(",",":"))+"\n",encoding="utf8",newline="\n")


def allocate(name,indices,targets,n_classes,r):
    def order(j):
        return sha256(f"aen45/{name}/{r}/{j}".encode()).digest()
    out=[]
    for c in range(n_classes):
        ids=sorted((j for j,y in zip(indices,targets) if y==c),key=order)
        k=min(len(ids)//4,8)
        assert k>=2
        out.extend([j,t%4] for t,j in enumerate(ids[:4*k]))
    return sorted(out,key=lambda pair:order(pair[0]))


def main():
    refs=json.loads((HERE/"inputs.json").read_bytes())
    targets={}
    for name in NAMES:
        assert get(name)==refs[name]
        train,test=[parse((ROOT/(name+"_"+s+".ts")).read_bytes()) for s in ("TRAIN","TEST")]
        queries={}
        for x,y in test:
            queries.setdefault(x,y)
        selected={}
        for j,(x,y) in enumerate(train):
            if x not in queries:
                selected.setdefault(x,(j,y))
        vocab=sorted({y for j,y in selected.values()})
        ids=[j for j,y in selected.values()]
        labels=[vocab.index(y) for j,y in selected.values()]
        targets[name]=[vocab.index(y) for y in queries.values()]
        assert len(ids)==refs[name]["usableTrain"] and len(queries)==refs[name]["uniqueTest"]
        pools=[allocate(name,ids,labels,len(vocab),r) for r in range(4)]
        take=set(j for pool in pools for j,_ in pool)
        save(ROOT/(name+".visible"),dict(ids=[j for j in ids if j in take],classes=len(vocab),
             X=[x for x,(j,y) in selected.items() if j in take]+list(queries),pools=pools))
        save(ROOT/(name+".training"),[v for j,v in zip(ids,labels) if j in take])
    save(ROOT/"evaluation.json",targets)
    print("Prepared",sum(map(len,targets.values())),"test rows.")


if __name__=="__main__":
    main()
