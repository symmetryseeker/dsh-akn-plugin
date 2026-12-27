"""Run the preregistered fixed-panel calculations with Python standard libraries."""
from collections import Counter, defaultdict
from functools import cache
from hashlib import sha256
from math import sqrt
from pathlib import Path
import csv
import json

from route import K, S, IDS, PAIRS, MODES, pay, differences, routes

HERE = Path(__file__).resolve().parent
CHECKS = ("meanTail", "stagger", "recommend")


def load():
    rows = defaultdict(list)
    with (HERE/"panel.csv").open(encoding="utf-8", newline="") as fp:
        header, *panel = csv.reader(fp)
    for split, task, *scores in panel:
        r = tuple(map(int, scores))
        assert len(r) == K and min(r) >= 0 and max(r) <= S
        rows[split].append(r)
        if split != "train":
            rows[split+"/"+task].append(r)
    flow = json.loads((HERE/"flow.json").read_text())
    assert all(len(rows[key]) == item["counts"]["kept"] for key, item in flow.items())
    return header[2:], rows


@cache
def cycle(action):
    for start in IDS:
        j = start
        for _ in IDS:
            j = action[j]
        if action[j] != j:
            return True
    return False


def estimator(rows):
    d = differences(rows)
    n = len(rows)
    @cache
    def measure(action):
        g = sum(d[i,j][0] for i,j in enumerate(action))
        losses = tuple(d[i,j][1] for i,j in enumerate(action))
        calls = sum(i != j for i,j in enumerate(action))
        return pay(g, sum(losses), n*calls), g, losses, calls

    def stats(actions):
        b = len(actions)
        values, gains, losses, calls = zip(*(measure(a) for a in actions))
        columns = list(zip(*losses))
        totals = [sum(col) for col in columns]
        var = [b*sum(x*x for x in col)-v*v for col,v in zip(columns,totals)]
        covariance, corr = [], []
        for i,j in PAIRS:
            num = b*sum(x*y for x,y in zip(columns[i],columns[j]))-totals[i]*totals[j]
            covariance.append(num)
            if var[i] and var[j]:
                corr.append(num/sqrt(var[i]*var[j]))
        return dict(total=sum(values), bottom=sum(sorted(values)[:b//20]),
                    gain=sum(gains), loss=sum(totals), calls=sum(calls),
                    negative=sum(v < 0 for v in values), cycle=sum(map(cycle,actions)),
                    covariance=sum(covariance), corrSum=sum(corr), valid=len(corr))
    return stats


def display(records, n):
    b = len(records)*500
    total = Counter()
    for r in records:
        total.update(r)
    f = 1000/(b*n*K*S)
    result = dict(mean=total["total"]*f/2, tail=total["bottom"]*f*10,
                  gain=total["gain"]*f, loss=total["loss"]*f,
                  switchRate=total["calls"]/(b*K), negativeRate=total["negative"]/b,
                  cycleRate=total["cycle"]/b,
                  covariance=total["covariance"]/(len(records)*len(PAIRS)*(500*n*S)**2),
                  validPairs=total["valid"],
                  correlation=total["corrSum"]/total["valid"] if total["valid"] else None)
    return {k:round(x,12) if isinstance(x,float) else x for k,x in result.items()}


def checks(metrics):
    a, c, d = [metrics[m] for m in "ACD"]
    for key in ("total", "gain", "loss", "calls"):
        assert c[key] == d[key]
    return (c["total"] > a["total"] and c["bottom"] < a["bottom"],
            d["bottom"] > c["bottom"] and d["covariance"] < c["covariance"],
            all(d[k] > metrics[m][k] for k in ("total","bottom")
                for m in ("local", "strong", "rates", "lower")))


def evaluate(rows, runs):
    stats = estimator(rows)
    raw = [{m:stats(block[m]) for m in MODES} for block in runs]
    records = {m:[x[m] for x in raw] for m in MODES}
    totals = {m:{k:sum(r[k] for r in group) for k in group[0]} for m,group in records.items()}
    counts = list(map(sum, zip(*(checks(block) for block in raw))))
    decisions = {name:dict(blocks=count, pooled=ok, passed=ok and count>=9)
                 for name,count,ok in zip(CHECKS,counts,checks(totals))}
    return dict(n=len(rows), results={m:display(group,len(rows)) for m,group in records.items()},
                decisions=decisions,
                # Compact exact integers used by the independent verifier.
                blocks={m:[[x["total"],x["bottom"],str(x["covariance"])] for x in rows_m]
                        for m,rows_m in records.items()})


def main():
    names, panel = load()
    train = panel.pop("train")
    runs = list(routes(train))
    digest = {m:sha256(bytes(j for block in runs for row in block[m] for j in row)).hexdigest()
              for m in MODES}
    out = dict(names=names, history=len(train), actions=digest,
               scores={name:evaluate(rows,runs) for name,rows in panel.items()})
    (HERE/"summary.json").write_text(json.dumps(out,indent=2)+"\n",encoding="utf-8",newline="\n")
    for key in ("ood_test", "id_test"):
        print(key,out["scores"][key]["decisions"])


if __name__ == "__main__":
    main()
