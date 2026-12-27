"""Separate, post-pilot confirmation sample. No reuse of source paragraphs."""
from datetime import datetime,timezone
import json
from plan import MODELS, HERE, ROOT, DATA, make, sources, encode, digest

DIR=ROOT/"check"
SEED="aen-followup-reading-20261226"
def rank(x):
    return digest((SEED+"|"+x).encode())

def runner():
    # Only the directory, number of items and assignment schedule change.
    code=(HERE/"request.mjs").read_text(encoding="utf-8")
    for a,b in [
        ("../../../.work/study02/","../../../.work/study02/check/"),
        ("jobs.length,64","jobs.length,70"),
        ("maxRows,2048","maxRows,700"),
        ("for(const t of plan.jobs)for(const m of plan.models){",
         "for(const t of plan.jobs)for(const m of [round?t.receiver:t.writer]){"),
        ("for(const w of plan.models)","for(const w of [t.writer])")
    ]:
        assert code.count(a)==1
        code=code.replace(a,b)
    return code.encode()

def prepare():
    sources()
    original,_=make()
    assert digest(encode(original))=="d7f72e405edec08d51ee4809c237871dbe2939960c5dd25ae0836ccfdf8c18f3"
    seen={t["source"] for t in original["jobs"]}
    docs=json.loads((DATA/"squad-st.json").read_bytes())["data"]
    cases=[]
    gold={}
    for i,a in enumerate(sorted(docs,key=lambda a:rank(a["title"]))):
        for impossible in [False,True]:
            eligible=[(rank(q["id"]),p["context"],q) for p in a["paragraphs"] if p["context"] not in seen
                      for q in p["qas"] if q["is_impossible"]==impossible]
            _,source,q=min(eligible)
            seen.add(source)
            w=(i+int(impossible))%2
            cases.append(dict(id=q["id"],suite="squad2",source=source,query=q["question"],
                              writer=MODELS[w],receiver=MODELS[1-w]))
            gold[q["id"]]=dict(article=a["title"],stratum="without" if impossible else "with",
                               answers=[x["text"] for x in q["answers"]])
    assert len(cases)==70 and len(seen)==134
    plan={**original,"version":"aen.handoff.public/2-confirmation","seed":SEED,"jobs":cases,
          "runner":digest(runner()),"maxRows":700,"maxAttempts":1400,"caps":{"write":144,"squad2":128},
          "answersHash":digest(encode(gold)),"writers":"One writer per item, cross model only. Both directions in every article.",
          "design":"Post-pilot SQuAD2 dev followup: 35 articles x 2 distinct new passages (answerable and unanswerable). Three receiver repeats. Cap raised from 64 to 128. Shared article pool, distinct paragraphs.",
          "scoring":"One primary difference V minus S on normalized exact match, two sided alpha 0.05. Secondary V minus P, P minus S, F1, strata and directions. Missing, truncated or blank = failure. NO_ANSWER maps to empty.",
          "inference":"Average paired scores per article over both questions and all repeats. Percentile CI via 10000 article bootstrap draws, two-sided exact sign flips of 35 article sums. No tuning on followup outcomes."}
    del plan["eligibleMath"]
    return plan,gold

def freeze_check():
    plan,gold=prepare()
    DIR.mkdir(exist_ok=True)
    pin=digest(encode(plan))
    for file,raw in [("request.mjs",runner()),("plan.json",encode(plan)),("gold.json",encode(gold))]:
        p=DIR/file
        if p.exists():
            assert p.read_bytes()==raw
        else:
            p.write_bytes(raw)
    stamp=DIR/"freeze.json"
    if not stamp.exists():
        stamp.write_bytes(encode(dict(plan=pin,utc=datetime.now(timezone.utc).isoformat())))
    assert json.loads(stamp.read_bytes())["plan"]==pin
    print("Frozen followup",pin,"70 questions from 35 article pairs")

if __name__=="__main__":
    freeze_check()
