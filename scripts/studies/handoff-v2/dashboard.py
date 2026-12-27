"""Build a self-contained, local case browser from checked scores."""
import json
from plan import HERE,ROOT
from audit import inputs,grade

def load(follow):
    plan,gold,rows=inputs(follow)
    rated=grade(rows,gold)
    base=ROOT/"check" if follow else ROOT
    stats=json.loads((base/"results.json").read_bytes())
    assert stats["plan"]==rows[0]["plan"]
    blocks=[]
    for task in plan["jobs"]:
        k=task["id"]
        cases=[x for x in rated if x["task"]==k]
        notes={x["recipient"]:x.get("text","") for x in rows if x["arm"]=="W" and x["task"]==k}
        runs=[dict(a=x["arm"],w=x["writer"],m=x["recipient"],r=x["round"],val=x["exact"],
                   f1=x["f1"],ans=x["prediction"],bad=x["invalid"]) for x in cases]
        blocks.append(dict(t=task,g=gold[k],notes=notes,runs=runs))
    return stats,blocks

def build():
    first,items=load(False)
    second,more=load(True)
    study=[dict(name="复核 · SQuAD 2.0",data=second,cases=more,contrast="V-S"),
           dict(name="首批 · SQuAD 2.0",data=first["suites"]["squad2"],cases=[x for x in items if x["t"]["suite"]=="squad2"],contrast="P-S"),
           dict(name="首批 · GSM8K",data=first["suites"]["gsm8k"],cases=[x for x in items if x["t"]["suite"]=="gsm8k"],contrast="P-S")]
    assert sum(len(b["cases"]) for b in study)==134
    template=(HERE/"viewer.html").read_text(encoding="utf-8")
    serialized=json.dumps(study,ensure_ascii=False,separators=(",",":")).replace("<",r"\u003c")
    assert template.count("__STUDY__")==1
    (ROOT/"dashboard.html").write_text(template.replace("__STUDY__",serialized),encoding="utf-8")
    print("Built offline case browser for 134 questions")

if __name__=="__main__":
    build()
