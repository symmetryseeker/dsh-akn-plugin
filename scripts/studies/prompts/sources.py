"""Post-hoc matched-source counterfactual and a fixed, heterogeneous three-peer graph."""
from collections import Counter
import csv
from hashlib import sha256
import json
from math import fsum, sqrt

from panel import HERE, DEV, TEST, META, MODELS, NAMES, REPEATS, read, masks, local_stats, digest as hash_key
from replay import inference, average, effect


ACTIONS = ("local", "cold", "same", "sameEqual", "near", "cycle")
PAIRS = ((2, 0), (2, 1), (4, 0), (4, 1), (4, 5))
LABELS = ("same_local", "same_cold", "near_local", "near_cold", "near_cycle")


def ranks(values):
    # Twice the centered midrank, including ties.
    offset, lookup = -len(values), {}
    for x, count in sorted(Counter(values).items()):
        lookup[x] = offset + count
        offset += 2*count
    row = [lookup[x] for x in values]
    norm2 = sum(x*x for x in row)
    return row, norm2


def corr(a, b):
    x, u = a
    y, v = b
    if not u*v:
        return None
    return sum(i*j for i, j in zip(x, y))/sqrt(u*v)


def neighbors(development):
    assert set(development) == set(DEV)
    profiles = [[ranks([x.bit_count() for x in row]) for row in matrix]
                for matrix in development.values()]
    def key(i, j):
        return -fsum(corr(profile[i], profile[j]) or 0. for profile in profiles), j
    return [sorted((j for j in MODELS if i != j), key=lambda j:key(i, j))[:3] for i in MODELS]


def choices(matrix, pilots, graph):
    counts = local_stats(matrix, pilots)
    total = list(map(sum, zip(*counts)))
    history = sum(pilots)
    actions = []
    def best(scores):
        return scores.index(max(scores))
    for i, row in enumerate(matrix):
        own = counts[i]
        # Pool the same 60 positions, first centrally, then as 15 packets.
        same = [(x & history).bit_count() for x in row]
        packets = [sum((x & p).bit_count() for p in pilots) for x in row]
        assert packets == same
        def weighted(pool):
            return best([14*x + 3*(y-x) for x, y in zip(own, pool)])
        def three(peers):
            assert len(set(peers)) == 3 and i not in peers
            return best(list(map(sum, zip(own, *(counts[j] for j in peers)))))
        actions.append([best(own), weighted(total), weighted(same), best(packets),
                        three(graph[i]), three([(i+j)%15 for j in (1,2,3)])])
    return actions


def pilot_halves(s, r):
    order = sorted(range(META["subjects"][s]), key=lambda j:hash_key(f"aen35/{s}/{r}/{j}"))
    return [sum(1<<x for x in order[start:start+30]) for start in (0,30)]


def similarity(matrix, halves):
    a, b = [[ranks([(x & mask).bit_count() for x in row]) for row in matrix] for mask in halves]
    groups = [[], []]
    for i in MODELS:
        for j in MODELS:
            value = corr(a[i], b[j])
            if value is not None:
                groups[int(i != j)].append(value)
    return [fsum(group)/len(group) for group in groups], [15-len(groups[0]), 210-len(groups[1])]


def run():
    matrices = read()
    graph = neighbors({s:matrices[s] for s in DEV})
    with (HERE/"paired.csv").open(encoding="utf8") as f:
        old = {(r["subject"], int(r["model"])):r for r in csv.DictReader(f)}
    ledger, scores, skipped = [], {}, [0, 0]
    digest = sha256()
    for s in TEST:
        matrix = matrices[s]
        n = (META["subjects"][s]-60)*len(REPEATS)
        hits = [[0]*len(ACTIONS) for _ in MODELS]
        changes = [[[0, 0] for _ in PAIRS] for _ in MODELS]
        correlations = []
        for r in REPEATS:
            pilots, held = masks(s, r)
            halves = pilot_halves(s, r)
            assert sum(pilots) == sum(halves) and all(m.bit_count()==30 for m in halves)
            means, missing = similarity(matrix, halves)
            correlations.append(dict(zip(("withinRho", "betweenRho"), means)))
            skipped = [x+y for x, y in zip(skipped, missing)]
            for i, action in enumerate(choices(matrix, pilots, graph)):
                digest.update(bytes(action))
                selected = [matrix[i][t] & held for t in action]
                for k, bits in enumerate(selected):
                    hits[i][k] += bits.bit_count()
                for k, (a, b) in enumerate(PAIRS):
                    changes[i][k][0] += (selected[a] & ~selected[b]).bit_count()
                    changes[i][k][1] += (selected[b] & ~selected[a]).bit_count()
        scores[s] = []
        for i in MODELS:
            assert hits[i][:2] == [int(old[s, i][k]) for k in ACTIONS[:2]]
            vals = {k:100*x/n for k, x in zip(ACTIONS, hits[i])}
            for label, (a, b), (g, l) in zip(LABELS, PAIRS, changes[i]):
                assert hits[i][a]-hits[i][b] == g-l
                vals.update({label+"_"+k:x for k, x in effect(g, l, n).items()})
            scores[s].append(vals)
            ledger.append([s, i, n, *hits[i], *(x for pair in changes[i] for x in pair)])
        scores[s, "rho"] = average(correlations)
    with (HERE/"sources.csv").open("w", encoding="utf8", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["subject","model","denominator", *ACTIONS,
                    *(key+"_"+suffix for key in LABELS for suffix in ("gain", "loss"))])
        w.writerows(ledger)
    subjects = [{**average(scores[s]), **scores[s,"rho"]} for s in TEST]
    by_model = [average([scores[s][i] for s in TEST]) for i in MODELS]
    diffs = [[x[label+"_delta_pp"] for x in subjects] for label in LABELS[:2]]
    tests = inference(diffs)
    for label, test in zip(LABELS, tests):
        values = [row[label+"_delta_pp"] for row in by_model]
        test["modelDeltas_pp"] = dict(zip(NAMES, values))
        test["positiveModels"] = sum(x > 0 for x in values)
        test["negativeModels"] = sum(x < 0 for x in values)
    return dict(exploratory=True, fingerprint=digest.hexdigest(), graph=dict(zip(NAMES, graph)),
                skipped=skipped, overall=average(subjects), **dict(zip(LABELS, tests)))


if __name__ == "__main__":
    report = run()
    (HERE/"sources.json").write_text(json.dumps(report, indent=2)+"\n", encoding="utf8", newline="\n")
    print(report["overall"])
    for label in LABELS[:2]:
        print(label, {k:v for k,v in report[label].items() if k!="modelDeltas_pp"})
