"""Descriptive accounting for the pre-specified adoption identity."""
from collections import defaultdict
import csv
import json
from pathlib import Path
from statistics import mean

HERE = Path(__file__).resolve().parent


def decompose(view,ledger,stats):
    groups = defaultdict(list)
    for record in ledger:
        if record['view'] != view:
            continue
        d = int(record['proposal_minus_anchor'])
        assert int(record['C'])-int(record['S']) == d
        key = record['event']
        assert record['A'] == (record['C'] if key=='accept' else record['S'])
        groups[record['group']].append((key,d))
    assert len(groups) == 397 and sum(map(len,groups.values())) == 552
    result = {}
    for key in ['accept','veto','same']:
        def weighted(f):
            return mean(mean(f(d) if e==key else 0 for e,d in g) for g in groups.values())
        mass = weighted(lambda _:1)
        positive = weighted(lambda d:max(d,0)/1000)
        negative = weighted(lambda d:1.5*max(-d,0)/1000)
        assert abs(positive-negative-stats['events'][key]['contribution'])<1e-6
        result[key] = [mass,positive,negative]
        print(view,key,'weight, positive, penalty',*(round(v,6) for v in result[key]))
    _,benefit,harm = result['accept']
    assert abs(benefit-harm-4.5-stats['tests']['S']['delta'])<1e-6
    _,missed,avoided = result['veto']
    assert abs(avoided-missed-stats['tests']['C']['delta'])<1e-6


if __name__=='__main__':
    summary = json.loads((HERE/'summary.json').read_text())
    panels = json.loads((HERE/'panels.json').read_text())
    with (HERE/'grades.csv').open(newline='') as f:
        rows = list(csv.DictReader(f))
    for phase in ('rank','raw','dialect'):
        grades = [row if phase=='rank' else row[1] for group in panels[phase] for row in group]
        print(phase,'F1',*[round(mean(v)/10000,4) for v in zip(*grades)])
        if phase!='rank':
            decompose(phase,rows,summary[phase])
