"""Cluster the held-out block by article, keeping all six matched cells together."""
import json, collections, statistics
from audit import inputs, grade
from followup import DIR, SEED
from metrics import paired_interval, sign_p
from analyse import metrics, export_csv

def cluster(pairs,gold,key):
    deltas=collections.defaultdict(list)
    for a,b in pairs:
        assert (a["recipient"],a["task"],a["round"])==(b["recipient"],b["task"],b["round"])
        deltas[gold[a["task"]]["article"]].append(b["exact"]-a["exact"])
    assert len(deltas)==35 and {len(v) for v in deltas.values()}=={6}
    sums=[sum(deltas[k]) for k in sorted(deltas)]
    flat=[d for v in deltas.values() for d in v]
    return dict(delta=statistics.mean(flat),better=sum(x>0 for x in sums),worse=sum(x<0 for x in sums),
                gains=flat.count(1),losses=flat.count(-1),p=sign_p(sums),
                interval=paired_interval({"article":[s/6 for s in sums]},SEED+key))

def run():
    plan,gold,raw=inputs(True)
    graded=grade(raw,gold)
    notes=[x for x in raw if x["arm"]=="W"]
    assert len(notes)==70 and len(graded)==630
    def group(rs):
        return {a:metrics([x for x in rs if x["arm"]==a]) for a in "VSP"}
    out=dict(plan=raw[0]["plan"],records=len(raw),attempts=sum(len(r["attempts"]) for r in raw),
             attemptStatus=collections.Counter(a["status"] for r in raw for a in r["attempts"]),
             inTokens=sum(r.get("input") or 0 for r in raw),outTokens=sum(r.get("output") or 0 for r in raw),
             usageRows=sum(r.get("input")!=None and r.get("output")!=None for r in raw),
             badWriters=sum(r.get("stop")!="stop" or not r.get("text") for r in notes),
             longNotes=sum(len(r.get("text","").split())>45 for r in notes),
             parityChecked=sum(not r["invalid"] for r in graded),
             invalid=collections.Counter(r["invalid"] for r in graded if r["invalid"]),
             arms=group(graded),strata={s:group([x for x in graded if x["stratum"]==s]) for s in ("with","without")},
             receiver={m:group([x for x in graded if x["recipient"]==m]) for m in plan["models"]})
    out["rounds"]={i:{a:statistics.mean(x["exact"] for x in graded if x["arm"]==a and x["round"]==i)
                    for a in "VSP"} for i in (1,2,3)}
    idx={(r["task"],r["round"],r["arm"]):r for r in graded}
    assert len(idx)==630
    out["contrasts"]={}
    for a,b in [("S","V"),("P","V"),("S","P")]:
        pairs=[(idx[x["task"],x["round"],a],x) for x in graded if x["arm"]==b]
        c=cluster(pairs,gold,b+"-"+a)
        valid=[(x,y) for x,y in pairs if not x["invalid"] and not y["invalid"]]
        c["pairedValid"]=len(valid)
        c["pairedValidDelta"]=statistics.mean(y["exact"]-x["exact"] for x,y in valid) if valid else None
        out["contrasts"][b+"-"+a]=c
    itemrows=[]
    for task,t in gold.items():
        scores=group([x for x in graded if x["task"]==task])
        itemrows.append(dict(task=task,article=t["article"],stratum=t["stratum"],
                             **{a:round(scores[a]["exact"],6) for a in "VSP"}))
    export_csv("check/items.csv",itemrows,list(itemrows[0]))
    export_csv("check/ratings.csv",sorted(graded,key=lambda x:x["id"]),
        "id task suite stratum recipient writer arm round exact f1 invalid input output ms inputDigest".split())
    (DIR/"results.json").write_text(json.dumps(out,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print({k:v for k,v in out.items() if k not in ["receiver","strata","arms","rounds"]})
    print({a:(v["correct"],v["n"],v["invalid"],round(v["f1"],4)) for a,v in out["arms"].items()})
    return out

if __name__=="__main__":
    run()
