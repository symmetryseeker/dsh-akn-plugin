"""Integer scoring and causal routing for a fixed set of public provider columns."""
import csv
from dataclasses import dataclass
from itertools import combinations
from pathlib import Path

K = 41
IDS = tuple(range(K))
CATEGORIES = ("data_analysis", "instruction_following", "language", "math", "reasoning")
UNIT = 1_000_000


@dataclass(frozen=True)
class Batch:
    category: str
    index: int
    n: int
    totals: tuple
    gap: tuple

    def utility4(self, i, j):
        if i == j:
            return 0
        return 5*(self.totals[j]-self.totals[i]) - self.gap[i][j] - 40000*self.n


def read():
    with Path(__file__).with_name("panel.csv").open(encoding="utf-8", newline="") as fp:
        header, *rows = csv.reader(fp)
    names = header[3:3+K]
    assert names == sorted(set(names))
    data = {}
    for cat, idx, n, *values in rows:
        idx, n = int(idx), int(n)
        scores = tuple(map(int, values[:K]))
        assert all(0 <= u <= n*UNIT for u in scores)
        gaps = [[0]*K for _ in IDS]
        for (i,j), x in zip(combinations(IDS,2), values[K:], strict=True):
            d = int(x)
            assert abs(scores[i]-scores[j]) <= d <= n*UNIT
            assert (d+scores[i]-scores[j]) % 2 == 0
            gaps[i][j] = gaps[j][i] = d
        assert (cat,idx) not in data
        data[cat,idx] = Batch(cat,idx,n,scores,tuple(map(tuple,gaps)))
    assert set(data) == {(c,i) for c in CATEGORIES for i in range(-1,10)}
    assert sum(b.n for b in data.values()) == 1008
    assert all(data[c,-1].n == 40 for c in CATEGORIES)
    return names, data


def strongest(batches):
    return max(IDS, key=lambda i: sum(b.totals[i] for b in batches))


def one_step(action):
    return all(action[j] == j for j in action)


def preferred(available):
    # Start with local zero. Strict improvement preserves local and then index priority.
    choice = []
    for i in IDS:
        high, best = 0, i
        for j in IDS:
            if i == j:
                continue
            v = sum(batch.utility4(i,j) for batch in available)
            if v > high:
                high, best = v, j
        choice.append(best)
    assert one_step(choice)
    return tuple(choice)


def route_at(seed, stream, t, delay, horizon):
    assert delay >= 1 and 0 <= t < len(stream)
    cutoff = max(0, t+1-delay)  # exclusive
    if horizon == "long":
        visible = seed + stream[:cutoff]
    else:
        assert horizon == "recent"
        visible = stream[max(0,cutoff-2):cutoff] if cutoff else seed
    return preferred(visible)


def repair(action, anchor):
    roots = {i for i in IDS if action[i] == i} | {anchor}
    result = tuple(i if i in roots else j if j in roots else anchor for i,j in enumerate(action))
    assert one_step(result)
    return result


def schedule(seed, stream):
    anchor = strongest(seed)
    fixed = {b.category: strongest([b]) for b in seed}
    maps = {}
    for t, current in enumerate(stream):
        result = {"local": [IDS], "global": [(anchor,)*K],
                  "category": [(fixed[current.category],)*K]}
        for horizon in ("recent", "long"):
            def delayed(d):
                key = (horizon, max(0,t+1-d))
                if key not in maps:
                    maps[key] = route_at(seed, stream, t, d, horizon)
                return maps[key]
            for start in (1,4):
                name = f"{horizon}{start}"
                sync = [delayed(start+r) for r in range(5)]
                stagger = [tuple(sync[(r+i)%5][i] for i in IDS) for r in range(5)]
                for i in IDS:
                    assert sorted(x[i] for x in sync) == sorted(x[i] for x in stagger)
                result[name] = [sync[0]]
                result[name+"_sync"] = sync
                result[name+"_stagger"] = stagger
                result[name+"_repair"] = [repair(x,anchor) for x in stagger]
        yield result
