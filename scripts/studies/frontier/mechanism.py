"""Explain the registered primary result by exact cancellation on common actions."""
import csv
import json
import math
from pathlib import Path
from statistics import mean

HERE = Path(__file__).resolve().parent
report = json.loads((HERE / 'summary.json').read_text())
with (HERE / 'groups.csv').open(newline='') as f:
    ledger = {(r['band'], int(r['tick']), int(r['receiver']), r['arm']): r for r in csv.DictReader(f)}
with (HERE / 'choices.csv').open(newline='') as f:
    decisions = {(r['band'], int(r['tick']), int(r['receiver'])): r for r in csv.DictReader(f)}
assert len(decisions) == 519 * 5 and len(ledger) == len(decisions) * 9


def explain(left, right):
    # Verify that redistributing equal charges within a band contributes zero
    # after averaging all five receivers, even in multiple-question clusters.
    changed = []
    for (band, tick, i), choices in decisions.items():
        a, b = (ledger[band, tick, i, arm] for arm in (left, right))
        if i == 0:
            def fee(arm):
                return sum(float(ledger[band, tick, j, arm]['fee']) for j in range(5))
            assert math.isclose(fee(left), fee(right), abs_tol=1e-8)
        if choices[left] == choices[right]:
            assert a['gross'] == b['gross']
            continue
        assert (band, i) == ('direct', 4)
        assert (choices[left], choices[right]) == ('3', '4')
        assert b['gross'] == '0.0'
        changed.append(a)
    clusters = len(changed)
    questions = sum(int(r['n']) for r in changed)
    weight = clusters / (2 * 345 * 5)
    gain = mean(float(r['gross']) / int(r['n']) for r in changed)
    delta = gain * weight
    sign = 1 if left == 'A' else -1
    test = report['tests'][right if left == 'A' else left]
    assert abs(delta - sign * test['delta']) < 1e-6
    counts = {k: sum(int(r[k]) for r in changed) for k in ['improved', 'worse']}
    print(f'{left} - {right}   Phi direct   {clusters} clusters, {questions} questions, '
          f'{counts["improved"]} better, {counts["worse"]} worse, '
          f'{questions-sum(counts.values())} tied')
    print(f'  {weight:.8f} x {gain:.6f} = {delta:.6f}')
    if right == 'U':
        print(f'  Mean needed on the observed support to reach +10 before uncertainty: {10/weight:.6f}')


if __name__ == '__main__':
    explain('A', 'U')
    explain('D', 'A')
