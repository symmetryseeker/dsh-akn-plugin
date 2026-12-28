"""Run five cyclic orders. The 808 targets are shared by all five orders."""
from collections import Counter, defaultdict
from functools import lru_cache
from hashlib import sha256
import json
from pathlib import Path
from policy import CATEGORIES, K, IDS, UNIT, read, schedule, strongest

HERE = Path(__file__).resolve().parent
KEYS = ("utility4", "worst4", "gain", "loss", "handoffs", "cycle", "twoStep", "graphs", "positions")


@lru_cache(maxsize=16000)
def has_cycle(action):
    for start in IDS:
        seen = set()
        i = start
        while i not in seen:
            seen.add(i)
            i = action[i]
        if action[i] != i:
            return True
    return False


def measure(batch, actions):
    v = []
    d = Counter()
    for a in actions:
        d["graphs"] += 1
        d["cycle"] += int(has_cycle(a))
        d["twoStep"] += sum(a[j] != j for j in a)
        u = 0
        for i,j in enumerate(a):
            diff = batch.totals[j]-batch.totals[i]
            d["gain"] += (batch.gap[i][j]+diff)//2
            d["loss"] += (batch.gap[i][j]-diff)//2
            d["handoffs"] += batch.n*(i != j)
            u += batch.utility4(i,j)
        v.append(u)
    d["utility4"] = sum(v)
    d["worst4"] = min(v)*len(actions)
    d["positions"] = len(actions)*K*batch.n
    assert d["utility4"] == 4*d["gain"] - 6*d["loss"] - 40000*d["handoffs"]
    return d


def display(d):
    scale = 1000/(UNIT*d["positions"])
    out = dict(V=d["utility4"]*scale/4, worst=d["worst4"]*scale/4,
               gain=d["gain"]*scale, loss=d["loss"]*scale, rate=d["handoffs"]/d["positions"],
               cycle=d["cycle"]/d["graphs"], nonterminal=d["twoStep"]/(K*d["graphs"]))
    return {k: round(v,8) for k,v in out.items()}


def compare(all_, cold):
    recent = cold["recent1"]["utility4"]-cold["recent4"]["utility4"]
    growing = cold["long1"]["utility4"]-cold["long4"]["utility4"]
    s, z, f = (all_["recent1_"+m] for m in ("sync","stagger","repair"))
    assert s["utility4"] == z["utility4"] and f["twoStep"] == 0
    above = all(f[k] > max(z[k],5*all_["global"][k]) for k in ("utility4","worst4"))
    return {"delay": recent > max(0,growing), "stagger": z["worst4"] > s["worst4"], "repair": above}


def run():
    names, data = read()
    seed = [data[c,-1] for c in CATEGORIES]
    total, cold = defaultdict(Counter), defaultdict(Counter)
    starts = {}
    for start in range(5):
        order = CATEGORIES[start:]+CATEGORIES[:start]
        stream = [data[c,k] for c in order for k in range(10)]
        assert sum(b.n for b in stream) == 808
        all_, changes = defaultdict(Counter), defaultdict(Counter)
        hashes = defaultdict(sha256)
        for t, (b, table) in enumerate(zip(stream, schedule(seed,stream),strict=True)):
            scored = {}
            for m,actions in table.items():
                hashes[m].update(bytes(j for a in actions for j in a))
                result = measure(b,actions)
                scored[m] = result
                all_[m].update(result)
                if t >= 10 and t%10 < 2:
                    changes[m].update(result)
            for m in table:
                if m.endswith("_sync"):
                    other = scored[m.replace("_sync","_stagger")]
                    for k in ("utility4","gain","loss","handoffs"):
                        assert scored[m][k] == other[k]
        for m in all_:
            total[m].update(all_[m])
            cold[m].update(changes[m])
        starts[order[0]] = dict(checks=compare(all_,changes),
                                actions={m:h.hexdigest() for m,h in hashes.items()},
                                raw={m:[[r[m][key] for key in KEYS] for r in (all_,changes)] for m in all_})
    flags = compare(total,cold)
    tests = {}
    for name,ok in flags.items():
        support = sum(x["checks"][name] for x in starts.values())
        tests[name] = dict(pooled=ok, orders=support, passed=ok and support>=4)
    return dict(models=names, globalAnchor=names[strongest(seed)],
                categoryAnchors={b.category:names[strongest([b])] for b in seed},
                tests=tests, overall={m:display(v) for m,v in total.items()},
                transition={m:display(v) for m,v in cold.items()},
                keys=KEYS, starts=starts)


if __name__ == "__main__":
    result = run()
    (HERE/"summary.json").write_text(json.dumps(result, indent=2)+"\n",encoding="utf-8",newline="\n")
    print(result["tests"])
    print("Seed controls", result["globalAnchor"],result["categoryAnchors"])
    for m,s in result["overall"].items():
        print(m,*(round(v,4) for v in s.values()),round(result["transition"][m]["V"],3))
