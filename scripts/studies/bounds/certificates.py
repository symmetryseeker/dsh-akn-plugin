"""Post-plan tests of per-receiver certificate complexity. No scoring labels used."""
from collections import Counter
from itertools import combinations, product
from pathlib import Path
import json

from route import certify, interval, winner
from replay import read

HERE = Path(__file__).resolve().parent


def minimum(lo, hi, exact, i, exhaustive):
    # A set certifies w iff w wins even with the least favourable values
    # still possible on all unresolved edges incident to i.
    w = winner(exact, i)

    def proves(known):
        worst = [exact[j] if j in known else lo[j] if j == w else hi[j]
                 for j in range(len(hi))]
        return winner(worst, i) == w

    def key(x, j):
        return x, j == i, -j

    forced = {j for j in range(len(hi)) if j != w and key(hi[j], j) > key(exact[w], w)}
    size = len(forced) + int(not proves(forced))
    if exhaustive:
        edges = [j for j in range(len(hi)) if j != i]
        brute = next(m for m in range(len(edges)+1) if any(proves(s) for s in combinations(edges, m)))
        assert brute == size
    return size


def check(cols, n, i, penalty, fee, exhaustive=False):
    counts = [x.bit_count() for x in cols]
    own = cols[i]

    def loss(j):
        return (own & ~cols[j]).bit_count()

    best, queries = certify(counts, n, i, penalty, fee, loss)
    exact = [(peer & ~own).bit_count()*100 - penalty*loss(j) - (fee*n if i != j else 0)
             for j, peer in enumerate(cols)]
    bounds = [interval(n, counts[i], b, penalty, fee) if i != j else (0, 0)
              for j, b in enumerate(counts)]
    lo, hi = zip(*bounds)
    assert all(l <= x <= h for l, x, h in zip(lo, exact, hi))
    assert winner(exact, i) == best
    opt = minimum(lo, hi, exact, i, exhaustive)
    assert opt <= len(queries) <= opt+1
    return opt, len(queries)


def main():
    # All binary matrices with 3 rows and 4 models, including tied and constant columns.
    toy = Counter()
    for cols in product(range(8), repeat=4):
        for i in range(4):
            opt, actual = check(cols, 3, i, 150, 1, True)
            toy[str(actual-opt)] += 1
    _, train, _, _ = read()
    cols = [sum(v << t for t, v in enumerate(col)) for col in zip(*train)]
    main_panel = [check(cols, len(train), i, 150, 1, True) for i in range(len(cols))]
    subsets = Counter()
    for k in range(2, len(cols)+1):
        for group in combinations(cols, k):
            for i in range(k):
                opt, actual = check(group, len(train), i, 150, 1)
                subsets["directions"] += 1
                subsets["exhaustiveQueries"] += k-1
                subsets["minimum"] += opt
                subsets["actual"] += actual
                subsets["gapOne"] += actual-opt
    audit = dict(toyGap=dict(sorted(toy.items())), panel=main_panel, subsets=dict(subsets))
    (HERE/"certificates.json").write_text(json.dumps(audit, indent=2)+"\n", encoding="utf-8", newline="\n")
    print(audit)


if __name__ == "__main__":
    main()
