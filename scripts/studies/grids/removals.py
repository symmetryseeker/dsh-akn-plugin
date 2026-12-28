"""Matched message deletion and source-family dependence. Exploratory."""
from collections import Counter,defaultdict
import csv
from fractions import Fraction as Q
import gzip
from hashlib import sha256
from math import comb
import json
from blind import HERE,write_json
from grade import read_locked

ARMS = ("P","S","Pminus","Sminus","full","other")


def read_all():
    trace,labels = read_locked()
    lock = json.loads((HERE/"deletion-lock.json").read_bytes())
    assert sha256((HERE/"deletions.csv").read_bytes()).hexdigest()==lock["actions"]
    more = gzip.decompress((HERE/"natural-trace.json.gz").read_bytes())
    assert sha256(more).hexdigest()==lock["trace"]
    trace.update({("natural",f,0):row for f,row in json.loads(more)})
    raw = gzip.decompress((HERE/"keys.json.gz").read_bytes())
    assert sha256(raw).hexdigest()==json.loads((HERE/"original.json").read_bytes())["keys"]
    labels["natural"] = json.loads(raw)
    return trace,labels


def compare(x,y,fee):
    a,b = int(x[1]>y[1]),int(x[1]<y[1])
    return a,b,1000*a-1500*b-10*int(x[0]!=y[0])-x[2]+y[2]-fee


def summarize(c):
    n = c["n"]
    return dict(n=n,accuracy={k:float(100*c[k]/n) for k in ARMS},
                noProgram=float(100*c["none"]/n),anyCorrect=float(100*c["oracle"]/n),
                contrasts={k:dict(deltaPP=float(100*(c[k+"G"]-c[k+"L"])/n),V=float(c[k+"V"]/n),
                                  gainPerK=float(1000*c[k+"G"]/n),lossPerK=float(1000*c[k+"L"]/n))
                           for k in ("all","minus","matched")})


def exact(w,l):
    n = w+l
    return min(1.,2*sum(comb(n,k) for k in range(min(w,l)+1))/2**n)


def measure():
    trace,labels = read_all()
    results = {phase:defaultdict(Counter) for phase in ("repeat","natural")}
    rows = defaultdict(Counter)
    with (HERE/"deletions.csv").open(encoding="utf8") as fp:
        for r in csv.DictReader(fp):
            phase,f,n = r["phase"],r["family"],int(r["episode"])
            owner,i = int(r["owner"]),int(r["node"])
            relation = "absent" if owner==-1 else "owner" if owner==i else "peer"
            y = labels[phase][f][n]
            record = trace[phase,f,n]
            def read(s):
                j,k = s.split("/")
                out = record["outputs"][j]
                return out,int(y==out),int(k)
            arms = {a:read(r[a]) for a in ARMS[:-1]}
            counts = Counter({a:v[1] for a,v in arms.items()})
            counts["n"] = 1
            counts["none"] = int(not record["passed"])
            counts["oracle"] = int(any(y==record["outputs"][str(j)] for j in record["passed"]))
            for name,x,z in (("all","S","P"),("minus","Sminus","Pminus")):
                for suffix,value in zip("GLV",compare(arms[x],arms[z],1)):
                    counts[name+suffix] = value
            others = r["other"].split(";")
            assert len(others)==(27 if owner>=0 else 1)
            for alt in others:
                v = read(alt)
                counts["other"] += Q(v[1],len(others))
                for suffix,value in zip("GLV",compare(v,arms["Sminus"],0)):
                    counts["matched"+suffix] += Q(value,len(others))
            for key in ("overall",relation):
                results[phase][key].update(counts)
            rows[phase,f].update(counts)
    out = {p:{k:summarize(c) for k,c in groups.items()} for p,groups in results.items()}
    with (HERE/"deletion-effects.csv").open("w",encoding="utf8",newline="") as fp:
        w = csv.writer(fp,lineterminator="\n")
        w.writerow(["phase","family","n",*ARMS,"S-P","Sminus-Pminus","other-Sminus"])
        for (p,f),c in sorted(rows.items()):
            w.writerow([p,f,c["n"],*(c[k] for k in ARMS),
                        c["S"]-c["P"],c["Sminus"]-c["Pminus"],c["other"]-c["Sminus"]])
    for phase in out:
        directions = Counter()
        for (p,f),c in rows.items():
            if phase==p and any(k[0]==f and k[-1] for k in CARDS):
                d = c["other"]-c["Sminus"]
                directions["win" if d>0 else "loss" if d<0 else "tie"] += 1
        assert sum(directions.values())==28
        out[phase]["matchedDirections"] = dict(directions)
    source = json.loads((HERE/"summary.json").read_bytes())
    out["accuracySigns"] = {k:exact(r["primary"]["wins"],r["primary"]["losses"])
                            for k,r in source.items()}
    assert out["repeat"]["overall"]["contrasts"]["all"]["V"]==source["repeat"]["pairs"]["S8-P8"]["V"]
    return out


CARDS = json.loads((HERE/"messages.json").read_bytes())["cards"]


if __name__=="__main__":
    result = measure()
    write_json("removals",result)
    for p in ("repeat","natural"):
        print(p,result[p]["overall"],result[p]["matchedDirections"])
    print(result["accuracySigns"])
