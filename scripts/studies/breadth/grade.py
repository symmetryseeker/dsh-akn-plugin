"""Standard-library scoring from the committed answers and frozen prediction tensor."""
from collections import Counter
import csv
import gzip
from hashlib import sha256
import json
from math import fsum
from pathlib import Path
from stats import exact,task_test,bootstrap,holm

HERE = Path(__file__).resolve().parent
PAIRS = ("SP","MP","GP","RP","SM","SG")


def read():
    lock = json.loads((HERE/"lock.json").read_bytes())
    for name,h in lock["versions"].items():
        assert sha256((HERE/name).read_bytes().replace(b"\r\n",b"\n")).hexdigest()==h
    raw = gzip.decompress((HERE/"predictions.bin.gz").read_bytes())
    assert sha256(raw).hexdigest()==lock["sha256"]
    keys = gzip.decompress((HERE/"targets.bin.gz").read_bytes())
    assert sha256(keys).hexdigest()==(HERE/"targets.sha256").read_text().strip()
    flow = json.loads((HERE/"flow.json").read_bytes())
    p=q=0
    data = {}
    for code,(models,runs,arms,n) in lock["shape"].items():
        assert (models,runs,arms)==(4,4,6) and n==flow[code]["test"]["kept"]
        y = keys[q:q+n]
        q+=n
        cls = flow[code]["classes"]
        assert len(y)==n and max(y)<cls
        rows = {}
        for m in lock["models"]:
            rows[m] = []
            for _ in range(runs):
                one = {}
                for arm in lock["arms"]:
                    one[arm] = raw[p:p+n]
                    assert len(one[arm])==n and max(one[arm])<cls
                    p+=n
                assert one["C"]==one["S"]
                rows[m].append(one)
        data[code] = (cls,y,rows)
    assert p==len(raw)==lock["bytes"] and q==len(keys) and len(data)==8
    return lock,data


def metrics(y,guess,c):
    predicted,expected = Counter(guess),Counter(y)
    right = Counter(a for a,b in zip(guess,y) if a==b)
    return 100*sum(right.values())/len(y),100*fsum(
        2*right[k]/max(1,predicted[k]+expected[k]) for k in range(c))/c


def mean(rows):
    return {k:fsum(r[k] for r in rows)/len(rows) for k in rows[0]}


def summarize(values):
    return {k:round(v,10) if isinstance(v,float) else v for k,v in values.items()}


def score():
    lock,data = read()
    models = lock["models"]
    cells,by_task,ps,ledger = {},{},{},[]
    for j,(code,(c,y,runs)) in enumerate(data.items()):
        cells[code] = {}
        n = len(y)
        diffs = [0]*n
        for model in models:
            samples = []
            for i,arms in enumerate(runs[model]):
                one = {}
                for k,values in arms.items():
                    one[k+"_acc"],one[k+"_macroF1"] = metrics(y,values,c)
                record = [code,model,i,n]
                for pair in PAIRS:
                    a,b = pair
                    extra = int(b=="P")
                    gain = loss = changed = 0
                    for t,(x,z,target) in enumerate(zip(arms[a],arms[b],y)):
                        win,reg,change = x==target and z!=target,x!=target and z==target,x!=z
                        gain+=win
                        loss+=reg
                        changed+=change
                        if pair=="SP":
                            diffs[t]+=1000*win-1500*reg-10*change-extra
                    unpriced = (1000*gain-1500*loss)/n
                    one.update({pair+"_"+k:v for k,v in
                                dict(deltaPP=100*(gain-loss)/n,gain=1000*gain/n,loss=1000*loss/n,
                                     changed=1000*changed/n,unpriced=unpriced,
                                     breakEven=unpriced-10*changed/n,
                                     V=unpriced-10*changed/n-extra).items()})
                    assert abs(one[a+"_acc"]-one[b+"_acc"]-one[pair+"_deltaPP"])<1e-8
                    record.extend((gain,loss,changed))
                ledger.append(record)
                samples.append(one)
            cells[code][model] = mean(samples)
        by_task[code] = mean(list(cells[code].values()))
        assert abs(sum(diffs)/(16*n)-by_task[code]["SP_V"])<1e-8
        ps[code] = task_test(diffs,4310+j)
    by_model = {m:mean([rows[m] for rows in cells.values()]) for m in models}
    overall = mean(list(by_task.values()))
    values = [r["SP_V"] for r in by_task.values()]
    test = dict(p=exact(values),**bootstrap(values))
    pm = {m:exact([rows[m]["SP_V"] for rows in cells.values()]) for m in models}
    for entries,raw in ((by_task,ps),(by_model,pm)):
        adjusted = holm(raw)
        for k,r in entries.items():
            r.update(p=raw[k],holm=adjusted[k],significantPositive=(r["SP_V"]>0 and adjusted[k]<.05))
    directions = {m:sum(r[m]["SP_V"]>0 for r in cells.values()) for m in models}
    test.update(positiveModels=sum(x["significantPositive"] for x in by_model.values()),
                positiveTasks=sum(x["significantPositive"] for x in by_task.values()),
                positiveCells=sum(directions.values()),byReceiver=directions)
    test["aggregate"] = overall["SP_V"]>=10 and test["p"]<.05 and min(test["omit"])>0 and overall["SP_deltaPP"]>=2
    test["breadth"] = test["aggregate"] and test["positiveModels"]==4 and test["positiveTasks"]>=6 and test["positiveCells"]>=24 and min(directions.values())>=6
    with (HERE/"paired.csv").open("w",newline="",encoding="utf8") as f:
        w=csv.writer(f,lineterminator="\n")
        w.writerow(["dataset","receiver","allocation","n",*(a+"_"+b for a in PAIRS for b in ("gain","loss","change"))])
        w.writerows(ledger)
    return dict(primary=test,overall=summarize(overall),
                matched=dict(p=exact([r["MP_V"] for r in by_task.values()]),
                             positiveTasks=sum(r["MP_V"]>0 for r in by_task.values())),
                tasks={k:summarize(v) for k,v in by_task.items()},
                receivers={k:summarize(v) for k,v in by_model.items()},
                cells={k:{m:summarize(v) for m,v in rows.items()} for k,rows in cells.items()})


if __name__=="__main__":
    r=score()
    (HERE/"summary.json").write_text(json.dumps(r,indent=2)+"\n",encoding="utf8",newline="\n")
    print(r["primary"],r["matched"])
    for name,obj in {"overall":r["overall"],**r["tasks"],**r["receivers"]}.items():
        print(name,*[round(obj[k],5) for k in ("P_acc","S_acc","SP_deltaPP","SP_V","M_acc","MP_V")],
              round(obj.get("holm",1),5))
