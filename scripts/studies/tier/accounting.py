"""Descriptive accounting only. Outcomes here must never select an allocation."""
from collections import Counter
from pathlib import Path
import csv
import json
import sys

HERE = Path(__file__).resolve().parent
test = json.loads((HERE/'panels.json').read_bytes())['test']
summary = json.loads((HERE/'summary.json').read_bytes())
arms = 'VBAN'
fields = ['new_fix', 'missed_fix', 'saved_correct', 'lost_correct']
ledger = {arm: [[Counter(dict.fromkeys(fields, 0)) for _ in range(2)] for _ in range(3)] for arm in arms}


def change(cell):
    return 1000*(cell['new_fix']-cell['missed_fix']) + 1500*(cell['saved_correct']-cell['lost_correct'])


with (HERE/'decisions.csv').open() as f:
    for (_, g, gold, m), row in zip(test, csv.DictReader(f), strict=True):
        assert g == int(row['group'])
        for pos, code in enumerate(row['caps']):
            i, j = divmod(pos, 3)
            first = m[i][j][0]

            def correct(arm):
                x, y = divmod(ord(row[arm][pos])-65, 5)
                b, c = m[x][(j+1) % 3][0], m[y][(j+2) % 3][0]
                return (b if b == c else first) == gold

            final = correct('T')
            for arm in arms:
                before = correct(arm)
                cell = ledger[arm][int(code)][gold]
                cell['starts'] += 1
                cell['reassigned'] += int(row[arm][pos] != row['T'][pos])
                if final != before:
                    cell[fields[2*int(first == gold)+int(before)]] += 1
                if arm == 'B' and code != '1':
                    assert row[arm][pos] == row['T'][pos]
for arm, matrix in ledger.items():
    total = sum(change(c) for level in matrix for c in level)
    assert abs(total/(15*len(test))-summary['comparisons'][arm]['delta']) < 1e-6
    for cap, level in enumerate(matrix):
        assert sum(c['starts'] for c in level) == summary['caps'][cap]['n']
        for cell in level:
            cell['contribution'] = round(change(cell)/(15*len(test)), 7)
assert __debug__ and sys.argv[1:] in ([], ['--write'])
if sys.argv[1:]:
    with (HERE/'accounting.json').open('x', encoding='utf8', newline='\n') as f:
        f.write(json.dumps(ledger, indent=2)+'\n')
else:
    assert json.loads((HERE/'accounting.json').read_bytes()) == ledger
print('Reconciled all cap and reference-class contributions against four controls')
