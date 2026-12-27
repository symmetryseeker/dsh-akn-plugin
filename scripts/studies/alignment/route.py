"""Routes use only historical scores. Integer units keep fee and risk comparisons exact."""
from itertools import permutations, combinations
from draws import blocks

K = 5
S = 1_000_000
FEE = S//100
IDS = tuple(range(K))
EDGES = list(permutations(IDS, 2))
PAIRS = list(combinations(IDS, 2))
MODES = ("A", "B", "C", "D", "rates", "lower", "strong", "full", "local")


def pay(g, loss, switches):
    # Twice the utility in millionths.
    return 2*g - 3*loss - 2*FEE*switches


def differences(rows):
    return {(i, j): (sum(max(r[j]-r[i], 0) for r in rows),
                     sum(max(r[i]-r[j], 0) for r in rows))
            for i in IDS for j in IDS}


def decide(values):
    return tuple(max(IDS, key=lambda j: (values[i, j], i == j, -j)) for i in IDS)


def one_batch(rows):
    n = len(rows)
    totals = list(map(sum, zip(*rows)))
    paired, rates, lower = {}, {}, {}
    for (i, j), (g, loss) in differences(rows).items():
        paired[i, j] = pay(g, loss, n*(i != j))
        rates[i, j] = 2*(totals[j]-totals[i]-n*FEE*(i != j))
        lower[i, j] = rates[i, j] - (min(totals[i], n*S-totals[j]) if i != j else 0)
    return paired, decide(rates), decide(lower)


def routes(train):
    totals = list(map(sum, zip(*train)))
    best = totals.index(max(totals))
    full = decide(one_batch(train)[0])
    for samples in blocks(len(train)):
        choices = {m: [] for m in MODES}
        tables = [one_batch([train[t] for t in sample]) for sample in samples]
        n = len(tables)
        for t, (common, rates, lower) in enumerate(tables):
            for mode, pairs in (("A", EDGES), ("B", PAIRS)):
                scores = {(i, i): 0 for i in IDS}
                for offset, (i,j) in enumerate(pairs):
                    paired = tables[(t+offset) % n][0]
                    scores[i,j] = paired[i,j]
                    if mode == "B":
                        scores[j,i] = paired[j,i]
                selected = decide(scores)
                if mode == "B":
                    assert not any(selected[i] == j and selected[j] == i for i,j in PAIRS)
                choices[mode].append(selected)
            sync = decide(common)
            assert all(sync[j] == j for j in sync)
            for mode, action in (("C", sync), ("rates", rates), ("lower", lower),
                                 ("strong", (best,)*K), ("full", full), ("local", IDS)):
                choices[mode].append(action)
        choices["D"] = [tuple(choices["C"][(t+i) % n][i] for i in IDS) for t in range(n)]
        for i in IDS:
            assert sorted(a[i] for a in choices["C"]) == sorted(a[i] for a in choices["D"])
        yield choices
