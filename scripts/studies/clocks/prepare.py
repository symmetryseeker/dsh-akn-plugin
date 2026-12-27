"""Reconstruct study 33 from the published LiveBench judgment archive."""
from collections import Counter, defaultdict
from decimal import Decimal, ROUND_HALF_UP
from hashlib import sha256
from itertools import combinations
from pathlib import Path
from urllib.request import urlopen
import csv
import json

import pyarrow.parquet as pq

HERE = Path(__file__).resolve().parent
ARCHIVE = HERE.parents[2] / ".work" / "study33" / "oct.parquet"
REV = "5896e3b11081702c7f93f4733605fa4f5a072a11"
URL = f"https://huggingface.co/datasets/livebench/model_judgment/resolve/{REV}/data/leaderboard-00000-of-00001.parquet"
SHA = "8f490d557d86b5dab0da9db1169142f69ebe69907fbaba361b4f00e4fe4f171d"


def fetch():
    if ARCHIVE.exists():
        data = ARCHIVE.read_bytes()
    else:
        with urlopen(URL, timeout=60) as response:
            data = response.read()
    if sha256(data).hexdigest() != SHA:
        raise ValueError("Unexpected LiveBench archive")
    if not ARCHIVE.exists():
        ARCHIVE.parent.mkdir(parents=True, exist_ok=True)
        ARCHIVE.write_bytes(data)
    return pq.read_table(ARCHIVE, columns=["category", "model", "question_id", "score", "turn"]).to_pylist()


def main():
    archive = fetch()
    usable = [r for r in archive if r["category"] != "coding"]
    pool = defaultdict(set)
    by_model = defaultdict(list)
    for r in usable:
        assert r["turn"] == 1
        pool[r["category"]].add(r["question_id"])
        by_model[r["model"]].append(r["question_id"])
    ids = set.union(*pool.values())
    assert len(ids) == sum(map(len, pool.values())) == 1008
    models = sorted(m for m, q in by_model.items() if len(q) == len(ids) and set(q) == ids)
    assert len(models) == 41
    scores = defaultdict(dict)
    for r in usable:
        m = r["model"]
        if m in models:
            s = Decimal(str(r["score"]))
            assert 0 <= s <= 1
            scores[r["question_id"]][m] = int((s*1000000).to_integral_value(rounding=ROUND_HALF_UP))
    audit = dict(source=URL, sha256=SHA, raw=len(archive), noncoding=len(usable),
                 considered=len(by_model), selected=len(models), tasks=len(ids), models=models,
                 categories=dict(sorted(Counter(c for c, qs in pool.items() for _ in qs).items())))
    pairs = list(combinations(range(len(models)), 2))
    with (HERE/"panel.csv").open("w", newline="", encoding="utf-8") as fp:
        writer = csv.writer(fp, lineterminator="\n")
        writer.writerow(["category", "batch", "count", *models, *(f"d{i}_{j}" for i, j in pairs)])
        for category, group in sorted(pool.items()):
            keys = sorted(group, key=lambda q: (sha256(("aen33/"+q).encode()).digest(), q))
            other = keys[40:]
            batches = [keys[:40]] + [other[k*len(other)//10:(k+1)*len(other)//10] for k in range(10)]
            for idx, batch in enumerate(batches, -1):
                rows = [[scores[q][m] for m in models] for q in batch]
                totals = list(map(sum, zip(*rows)))
                gaps = []
                for i, j in pairs:
                    gap = sum(abs(x[j]-x[i]) for x in rows)
                    gaps.append(gap)
                    # Verify that the compact representation recovers the directed row-wise sums.
                    g = sum(max(x[j]-x[i], 0) for x in rows)
                    loss = sum(max(x[i]-x[j], 0) for x in rows)
                    assert gap == g+loss and totals[j]-totals[i] == g-loss
                writer.writerow([category, idx, len(rows), *totals, *gaps])
    (HERE/"source.json").write_text(json.dumps(audit, indent=2)+"\n", encoding="utf-8", newline="\n")
    print(audit["categories"], audit["considered"], "eligible model names before completeness filtering")


if __name__ == "__main__":
    main()
