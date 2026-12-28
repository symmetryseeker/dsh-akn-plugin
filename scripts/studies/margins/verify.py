"""Reconstruct the policy choices from the published pass flags. No network or model required."""
from collections import defaultdict
from fractions import Fraction
from itertools import product
import json
from math import comb
from pathlib import Path

HERE = Path(__file__).resolve().parent
report = json.loads((HERE/"summary.json").read_bytes())


def read(study, *names):
    by_id = defaultdict(dict)
    for name in names:
        path = HERE.parent/study/"results"/(name+".jsonl")
        for line in path.read_text(encoding="utf8").splitlines():
            r = json.loads(line)
            item = by_id[r["id"]]
            assert r["arm"] not in item and type(r["pass"]) is bool
            item[r["arm"]] = r
    return by_id


def check(data, base, treatment, expected, *, retry=False, peer=False, live=False):
    rows = []
    for options in data.values():
        if retry and options["A"]["pass"]:
            rows.append((options["A"],options["A"]))
        else:
            rows.append((options[base],options[treatment]))
    n = len(rows)
    w = sum(b["pass"] and not a["pass"] for a,b in rows)
    l = sum(a["pass"] and not b["pass"] for a,b in rows)
    value = sum((99 if b["pass"] else -151) if a["pass"]!=b["pass"] else 0
                for a,b in rows)*Fraction(10,n)-int(peer)
    ceiling = (100*w-(w+l)-Fraction(n*int(peer),10))/(100*l) if l else None
    assert [w,l,n]==[expected["wins"],expected["losses"],expected["n"]]
    assert [sum(a["pass"] for a,b in rows),sum(b["pass"] for a,b in rows)]==[expected["base"],expected["after"]]
    assert expected["fee"]==int(peer)
    assert abs(float(value)-expected["V"])<1e-7 and abs(float(value)-10-expected["margin10"])<1e-7
    if ceiling is None:
        assert expected["regressionLimit"] is None
    else:
        assert abs(float(ceiling)-expected["regressionLimit"])<1e-7
    if expected["extraBytes"] is not None:
        assert sum(b["contextBytes"]-a["contextBytes"] for a,b in rows)==expected["extraBytes"]
    if live:
        equal = lambda a,b: a["promptHash"]==b["promptHash"]
        assert sum(a["pass"]!=b["pass"] for a,b in rows if equal(a,b))==expected["samePromptFlips"]
        assert sum(int(b["pass"])-a["pass"] for a,b in rows if not equal(a,b))==expected["differentPromptNet"]
    return float(value)


def main():
    private = read("private","trial")
    matched = {k:v for k,v in private.items() if "M" in v}
    s = report["privatePanel"]
    assert len(private)==64 and len(matched)==32 and s["unobservedMethodCalls"]==32
    check(private,"G","P",s["allAgainstGeneric"])
    check(matched,"G","P",s["focusAgainstGeneric"])
    check(matched,"M","P",s["primary"])
    vs = []
    for template,row in s["templates"].items():
        sub = {k:v for k,v in matched.items() if k.rsplit("-",1)[0]==template}
        assert len(sub)==16
        vs.append(check(sub,"M","P",row))
    assert len(vs)==2 and sorted(vs)==s["deleteOneRange"]==s["exactPercentile95"]
    assert sorted((x+y)/2 for x,y in product(vs,repeat=2))==s["bootstrapMeans"]
    for assumed,item in zip([True,False],s["allWithHypotheticalM"],strict=True):
        complete = {k:{"M":{"pass":assumed},**v} for k,v in private.items()}
        check(complete,"M","P",item)
    for name,part in report["recovery"].items():
        rows = read("hard",*(["pilot","holdout"] if name=="all" else [name]))
        assert len(rows)==part["n"] and sum(not v["A"]["pass"] for v in rows.values())==part["failed"]
        check(rows,"R","B",part["B-R"],retry=True)
        check(rows,"B","C",part["C-B"],retry=True,peer=True)
    live = read("live","discovery","holdout")
    assert len(live)==24
    check(live,"A","B",report["first"]["B-A"],live=True)
    check(live,"B","C",report["first"]["C-B"],peer=True,live=True)
    for n,row in enumerate(report["planning"],1):
        cutoff = next((k for k in range(n+1) if 20*sum(comb(n,j) for j in range(k,n+1))<=2**n),None)
        power = sum(comb(n,j)*4**j for j in range(cutoff,n+1))/5**n if cutoff else 0
        assert n==row["n"] and cutoff==row["critical"] and abs(power-row["power"])<1e-7
        assert (power>=.8)==(n==len(report["planning"]))
    print("Verified private, recovery and live panels, both missing-arm bounds and exact planning tails.")


if __name__=="__main__":
    main()
