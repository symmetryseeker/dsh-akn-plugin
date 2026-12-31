"""Descriptive, outcome-conditioned accounting for fixed decisions only."""
from collections import Counter
import csv
from fractions import Fraction
import json
from pathlib import Path
import sys

here = Path(__file__).resolve().parent
summary = json.loads((here/'summary.json').read_bytes())
names = list(summary['receivers'])
rows = json.loads((here/'panels.json').read_bytes())['test']
size = Counter(g for _, g, _ in rows)
scale = max(size.values()) * 2
assert all(scale % s == 0 for s in size.values())
categories = ('only_shared', 'only_private', 'both', 'neither', 'initial_hit')


def ledger():
    return {k: Counter(n=0, shared=0, private=0, units=0) for k in categories}


table = {name: ledger() for name in ['all']+names}
with (here/'choices.csv').open() as f:
    for (t, g, m), record in zip(rows, csv.DictReader(f), strict=True):
        assert [t, g] == [int(record['topic']), int(record['group'])]
        hits = [c[2] for row in m for c in row]
        for k, (a, p) in enumerate(zip(record['A'], record['P'], strict=True)):
            i, j = divmod(k, 5)
            shared, private = hits[ord(a)-65], hits[ord(p)-65]
            if hits[k]:
                tag = 'initial_hit'
            elif any(hits[j::5]):
                tag = 'both' if any(hits[i*5:i*5+5]) else 'only_shared'
            else:
                tag = 'only_private' if any(hits[i*5:i*5+5]) else 'neither'
            factor = 1500 if hits[k] else 1000
            for name in ['all', names[i]]:
                table[name][tag].update(n=1, shared=shared, private=private,
                                        units=(shared-private)*factor*(scale//size[g]))

for name, bucket in table.items():
    denominator = (25 if name == 'all' else 5)*len(size)*scale
    total = sum(x['units'] for x in bucket.values())
    expected = summary['contrasts']['P'] if name == 'all' else summary['receivers'][name]
    assert round(total/denominator, 6) == expected['delta']
    for x in bucket.values():
        x['contribution'] = round(float(Fraction(x.pop('units'), denominator)), 6)
all_rows = table['all']
for field, arm in [('shared', 'A'), ('private', 'P')]:
    assert sum(x[field] for x in all_rows.values()) == summary['arms'][arm]['correct']
    assert all_rows['initial_hit']['n'] - all_rows['initial_hit'][field] == summary['arms'][arm]['harm']
    assert all_rows['neither'][field] == 0
target = here/'accounting.json'
assert __debug__ and sys.argv[1:] in ([], ['--write'])
if sys.argv[1:]:
    with target.open('x', encoding='utf8', newline='\n') as f:
        f.write(json.dumps(table, indent=2) + '\n')
else:
    assert table == json.loads(target.read_bytes())
print('Reconciled A minus P across five disjoint starting conditions and all receivers')
