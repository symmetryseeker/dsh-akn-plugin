"""Offline analysis of a fixed panel. Requires only Python 3.10+."""
import csv
import json
import random
from collections import Counter
from pathlib import Path

from route import select

HERE = Path(__file__).resolve().parent
CONTROLS = ("private", "rates", "local")


def read():
    with (HERE/"panel.csv").open(encoding="utf-8", newline="") as f:
        head, *rows = csv.reader(f)
    names = head[4:]
    assert len(names) == 11 and names == sorted(set(names))
    assert len(rows) == len(set(r[3] for r in rows)) == 300
    assert [r[0] for r in rows] == ["history"]*148+["test"]*152
    assert all(len(r) == len(head) and set(r[4:]) <= {"1", "0"} for r in rows)
    assert not ({r[1] for r in rows[:148]} & {r[1] for r in rows[148:]})
    bits = [tuple(map(int, r[4:])) for r in rows]
    return names, bits[:148], bits[148:], [r[1] for r in rows[148:]]


def exact(diff):
    # Convolve integer-valued signed sums, retaining the multiplicities of zeros.
    mass = Counter({0: 1})
    for d in diff:
        step = Counter()
        for s, count in mass.items():
            step[s+d] += count
            step[s-d] += count
        mass = step
    tail = sum(m for s, m in mass.items() if abs(s) >= abs(sum(diff)))
    return tail / 2**len(diff)


def compare(results, sizes):
    repos = sorted(sizes)
    assert len(repos) == 21
    rng = random.Random(3031)
    samples = [[repos[rng.randrange(21)] for _ in repos] for _ in range(10000)]
    denominators = [100*sum(sizes[r] for r in sample) for sample in samples]
    tests = {}
    for method in CONTROLS:
        diff = {r: results["full"]["byRepoCents"][r] - results[method]["byRepoCents"][r] for r in repos}
        total = sum(diff.values())
        boot = sorted(sum(diff[r] for r in sample)/d for sample, d in zip(samples, denominators))
        drop = [(total-x)/100 for x in diff.values()]
        tests[method] = dict(delta=total/100, perPosition=total/(100*sum(sizes.values())),
                             ci=[boot[249], boot[9749]], leaveOneOut=[min(drop), max(drop)],
                             p=exact(list(diff.values())))
    running = 0
    for m, count in zip(sorted(tests, key=lambda m: tests[m]["p"]), (3, 2, 1)):
        t = tests[m]
        running = min(1, max(running, t["p"]*count))
        t.update(holm=running, passed=running < .05 and t["leaveOneOut"][0] > 0)
    return tests


def score(actions, test, repos, penalty, fee):
    per_repo, per_direction = Counter(), []
    for i, j in enumerate(actions):
        g = l = 0
        for row, r in zip(test, repos):
            up, down = row[j] > row[i], row[j] < row[i]
            g += up
            l += down
            per_repo[r] += 100*up - penalty*down - fee*(i != j)
        per_direction.append([j, g, l, (100*g-penalty*l-fee*len(test)*(i != j))/100])
    gains = sum(x[1] for x in per_direction)
    losses = sum(x[2] for x in per_direction)
    queries = sum(i != j for i, j in enumerate(actions))*len(test)
    u = gains-penalty*losses/100
    return dict(gains=gains, losses=losses, calls=queries, U=u, V=sum(per_repo.values())/100,
                breakEvenFee=u/queries if queries else None, byRepoCents=dict(sorted(per_repo.items())),
                byReceiver=per_direction)


def run(history, test, repos, penalty, fee, primary):
    choices = select(history, penalty, fee)
    k = len(choices)
    assert all(c.full == c.sparse for c in choices)
    pairs = [(i, j) for i, c in enumerate(choices) for j in c.queried]
    stats = dict(penalty=penalty/100, fee=fee/100, directed=len(pairs),
                 undirected=len({tuple(sorted(x)) for x in pairs}),
                 audit=[list(c.queried) for c in choices])
    results = {}
    for method in ("local", "private", "rates", "robust", "full"):
        actions = [i if method == "local" else getattr(c, method) for i, c in enumerate(choices)]
        results[method] = score(actions, test, repos, penalty, fee)
    # Each non-local direction has k-1 alternatives. Rotate through all exactly once.
    alternatives = [score([i if c.full == i else (i+step) % k for i, c in enumerate(choices)],
                          test, repos, penalty, fee) for step in range(1, k)]
    results["random"] = {key: round(sum(s[key] for s in alternatives)/(k-1), 8)
                         for key in ("gains", "losses", "calls", "U", "V")}
    if primary:
        stats["tests"] = compare(results, {r: cnt*k for r, cnt in Counter(repos).items()})
        stats["scores"] = results
    else:
        stats["V"] = {m: row["V"] for m, row in results.items()}
        stats["actions"] = [c.full for c in choices]
    return stats


def main():
    names, history, test, repos = read()
    base = run(history, test, repos, 150, 1, True)
    grid = [run(history, test, repos, w, c, False) for w in (100, 150, 200, 300) for c in (0, 1, 5)]
    output = dict(names=names, localResolved=sum(map(sum, test)), primary=base, grid=grid)
    (HERE/"summary.json").write_text(json.dumps(output, indent=2)+"\n", encoding="utf-8", newline="\n")
    print("V", {m: v["V"] for m, v in base["scores"].items()})
    print("pairs", base["directed"], base["undirected"], "comparisons", base["tests"])


if __name__ == "__main__":
    main()
