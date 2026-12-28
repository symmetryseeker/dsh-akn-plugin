"""Post-score diagnostics on frozen Study 43 arms. No changes to selection or tests."""
from math import comb,fsum
from pathlib import Path
import csv
import json

HERE=Path(__file__).resolve().parent


def avg(values):
    return fsum(values)/len(values)


def diagnostics():
    result=json.loads((HERE/"summary.json").read_bytes())
    cells=[r for rows in result["cells"].values() for r in rows.values()]
    tasks=list(result["tasks"].values())
    overall=result["overall"]
    out={}
    for measure in ("SP_deltaPP","SP_V"):
        vals=[t[measure] for t in tasks if t[measure]!=0]
        pos=sum(v>0 for v in vals)
        lo=min(pos,len(vals)-pos)
        p=min(1,2*sum(comb(len(vals),j) for j in range(lo+1))/2**len(vals))
        out[measure]=dict(positiveTasks=pos,nonzero=len(vals),signP=p,
                          positiveCells=sum(t[measure]>0 for t in cells))
    def price(row):
        return round((row["SP_gain"]-0.01*row["SP_changed"]-1)/row["SP_loss"],6)
    out["breakEvenPenalty"]=price(overall)
    out["byTask"]={k:price(v) for k,v in result["tasks"].items()}
    out["penalties"]={}
    for factor in (1,1.5,2,2.5,3):
        def value(row):
            return row["SP_gain"]-factor*row["SP_loss"]-.01*row["SP_changed"]-1
        out["penalties"][str(factor)]=dict(V=round(value(overall),6),
                positiveTasks=sum(value(r)>0 for r in tasks),positiveCells=sum(value(r)>0 for r in cells))
    with (HERE/"paired.csv").open(encoding="utf8") as f:
        ledger=list(csv.DictReader(f))
    slices=[]
    for j in range(4):
        rows=[r for r in ledger if int(r["allocation"])==j]
        assert len(rows)==32 and len({(r["dataset"],r["receiver"]) for r in rows})==32
        values=[(1000*int(r["SP_gain"])-1500*int(r["SP_loss"])-10*int(r["SP_change"]))/int(r["n"])-1
                for r in rows]
        slices.append(dict(allocation=j,V=round(avg(values),6),positiveCells=sum(v>0 for v in values)))
    assert abs(avg([v["V"] for v in slices])-overall["SP_V"])<1e-6
    out["perAllocation"]=slices
    out["neuralOnlyV"]=round(avg([r["SP_V"] for m,r in result["receivers"].items() if m!="word-tfidf"]),6)
    return out


if __name__=="__main__":
    data=diagnostics()
    (HERE/"robustness.json").write_text(json.dumps(data,indent=2)+"\n",encoding="utf8",newline="\n")
    print(data)
