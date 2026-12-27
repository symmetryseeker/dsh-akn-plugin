"""One entry point for offline validation and analysis of all completed records."""
from collections import Counter, defaultdict
from statistics import mean
import csv, json
from plan import ROOT, SEED
from metrics import comparison, holm
from audit import inputs, grade

def metrics(rs):
    by_key=defaultdict(list)
    for x in rs:
        by_key[(x["task"],x["writer"],x["recipient"])].append(x["exact"])
    assert all(len(v)==3 for v in by_key.values())
    def avg(k):
        vals=[r[k] for r in rs if r.get(k) is not None]
        return mean(vals) if vals else None
    return dict(n=len(rs),correct=sum(r["exact"] for r in rs),exact=avg("exact"),f1=avg("f1"),
        invalid=sum(bool(r["invalid"]) for r in rs),input=avg("input"),output=avg("output"),
        latencyMs=avg("ms"),unstable=sum(len(set(v))>1 for v in by_key.values()),triples=len(by_key))

def export_csv(name,rs,keys):
    with (ROOT/name).open("w",encoding="utf-8",newline="") as fd:
        out=csv.DictWriter(fd,fieldnames=keys,extrasaction="ignore")
        out.writeheader()
        out.writerows(rs)

def run():
    plan,gold,raw=inputs()
    graded=grade(raw,gold)
    senders=[x for x in raw if x["arm"]=="W"]
    assert len(senders)==128 and len(graded)==1920
    out=dict(plan=raw[0]["plan"],items=len(gold),records=len(raw),writers=len(senders),
             attempts=sum(len(r["attempts"]) for r in raw),
             attemptStatus=Counter(a["status"] for r in raw for a in r["attempts"]),
             usageRows=sum(r.get("input")!=None and r.get("output")!=None for r in raw),
             inTokens=sum(r.get("input") or 0 for r in raw),
             outTokens=sum(r.get("output") or 0 for r in raw),
             invalid=Counter(r["invalid"] for r in graded if r["invalid"]),
             badWriters=sum(r.get("stop")!="stop" or not r.get("text") for r in senders),
             longNotes=sum(len(r.get("text","").split())>45 for r in senders),
             noteWords=mean(len(r.get("text","").split()) for r in senders),
             parityChecked=sum(not r["invalid"] for r in graded),models=plan["models"],suites={})
    def summary(rs,arms="VSP"):
        return {a:metrics([x for x in rs if x["arm"]==a]) for a in arms}
    items=[]
    for suite in ("gsm8k","squad2"):
        rs=[x for x in graded if x["suite"]==suite]
        stats=out["suites"][suite]={"arms":summary(rs)}
        stats["rounds"]={i:{a:mean(x["exact"] for x in rs if x["arm"]==a and x["round"]==i)
                            for a in "VSP"} for i in (1,2,3)}
        stats["byRecipient"]={m:summary([x for x in rs if x["recipient"]==m]) for m in plan["models"]}
        stats["byDirection"]={w+" -> "+m:summary([x for x in rs if x["recipient"]==m and x["writer"]==w],"SP")
                             for w in plan["models"] for m in plan["models"]}
        stats["byRelation"]={kind:summary([x for x in rs if x["writer"] and (x["recipient"]==x["writer"])==same],"SP")
                             for kind,same in [("self",True),("cross",False)]}
        stats["strata"]={k:summary([x for x in rs if x["stratum"]==k]) for k in sorted({x["stratum"] for x in rs})}
        exact={(x["task"],x["round"],x["recipient"],x["writer"],x["arm"]):x for x in rs}
        def pairs(a,b):
            return [(exact[x["task"],x["round"],x["recipient"],x["writer"] if a!="V" else None,a],x)
                    for x in rs if x["arm"]==b]
        stats["contrasts"]={b+"-"+a:comparison(pairs(a,b),SEED+"|"+suite+"|"+b+"-"+a)
                           for a,b in [("S","P"),("V","S"),("V","P")]}
        kept=[(a,b) for a,b in pairs("S","P") if not a["invalid"] and not b["invalid"]]
        stats["bothValid"]={"n":len(kept),"delta":mean(b["exact"]-a["exact"] for a,b in kept) if kept else None}
        for task in sorted({x["task"] for x in rs}):
            block=[x for x in rs if x["task"]==task]
            counts=summary(block)
            items.append(dict(task=task,suite=suite,stratum=block[0]["stratum"],**{a:counts[a]["exact"] for a in "VSP"},
                P_minus_S=counts["P"]["exact"]-counts["S"]["exact"],invalid=sum(x["invalid"]!="" for x in block)))
    adjusted=holm({k:v["contrasts"]["P-S"]["p"] for k,v in out["suites"].items()})
    for k,v in adjusted.items():
        out["suites"][k]["contrasts"]["P-S"]["holm"]=v
    export_csv("items.csv",items,list(items[0]))
    export_csv("ratings.csv",sorted(graded,key=lambda x:x["id"]),
        "id task suite stratum recipient writer arm round exact f1 invalid input output ms inputDigest".split())
    (ROOT/"results.json").write_text(json.dumps(out,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print({k:v for k,v in out.items() if k!="suites"})
    for name,d in out["suites"].items():
        print(name,{k:(m["correct"],m["n"],m["invalid"]) for k,m in d["arms"].items()})
        print(d["contrasts"]["P-S"])
    return out

if __name__=="__main__":
    run()
