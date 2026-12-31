"""Post-score accounting of the fixed decisions. No alternative policy is fitted."""
from collections import Counter
import csv
from itertools import permutations
import json
from pathlib import Path
import sys

here = Path(__file__).resolve().parent
test = json.loads((here/'panels.json').read_bytes())['test']
s = json.loads((here/'summary.json').read_bytes())
models = list(s['agents'])
categories = ['shared_only', 'private_only', 'both', 'neither', 'correct_start']


def new_ledger():
    return {name: Counter(n=0, private=0, shared=0) for name in categories}


account = {key: new_ledger() for key in ['all', *models[5:]]}
routes = [[Counter(selected=0, fix=0) for _ in range(5)] for _ in range(5)]
with (here/'choices.csv').open() as f:
    for row, (mode, group, _, gold, cells) in zip(csv.DictReader(f), test, strict=True):
        assert int(row['group']) == group and int(row['mode']) == mode
        correct = [int(x[1] == gold) for x in cells]
        paired = iter(row['mixed'])
        for i in range(5):
            keep = correct[5+i]
            own = [correct[5+i], correct[10+i], correct[15+i]]
            private = own[int(row['private'][i])]
            for x, y in permutations([z for z in range(5) if z != i], 2):
                alt = [keep, correct[10+x], correct[15+y]]
                pick = int(next(paired))
                shared = alt[pick]
                assert min(private, shared) >= keep
                routes[i][[i, x, y][pick]].update(selected=1, fix=shared-keep)
                if keep:
                    tag = 'correct_start'
                elif any(alt):
                    tag = 'both' if any(own) else 'shared_only'
                else:
                    tag = 'private_only' if any(own) else 'neither'
                for key in ['all', models[i+5]]:
                    account[key][tag].update(n=1, private=private, shared=shared)
        assert next(paired, None) is None

for name, cells in account.items():
    expected = s['arms'] if name == 'all' else s['agents'][name]
    n = sum(c['n'] for c in cells.values())
    assert n == expected['mixed']['n'] == 12*expected['private']['n']
    diff = sum(c['shared']-c['private'] for c in cells.values())*1000/n
    assert abs(diff-expected['mixed']['utility']+expected['private']['utility']) < 1e-6
    for cell in cells.values():
        cell['contribution'] = round((cell['shared']-cell['private'])*1000/n, 7)
assert sum(c['fix'] for receiver in routes for c in receiver) == s['arms']['mixed']['gain']
out = dict(paired=account, routes=routes)
assert __debug__ and sys.argv[1:] in ([], ['--write'])
if sys.argv[1:]:
    with (here/'flow.json').open('x', encoding='utf8', newline='\n') as f:
        f.write(json.dumps(out, indent=2)+'\n')
else:
    assert out == json.loads((here/'flow.json').read_bytes())
print('All matched mixed-minus-private differences reconciled')
