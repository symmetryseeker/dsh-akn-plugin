"""Independently reconstruct the SQL work and audit the registered timing blocks."""
import csv
import hashlib
import json
from pathlib import Path
from statistics import median
import sys

BASE = Path(__file__).resolve().parent
WAVES = BASE.parent / 'waves'


def read(path):
    return json.loads(path.read_text(encoding='utf8'))


def sha(value):
    return hashlib.sha256(value.encode('utf8')).hexdigest()


def reconstruct(full, shared):
    weights = read(WAVES / 'summary.json')['weights']
    paths = []
    calls = requested = misses = batches = 0
    with (WAVES / 'traces.csv').open(encoding='utf8', newline='') as stream:
        for n, row in enumerate(csv.DictReader(stream)):
            task, local = divmod(n, 5)
            assert (int(row['index']), int(row['receiver'])) == (task, local)
            if not shared or local == 0:
                seen = set()
            ordered = sorted((i for i in range(5) if i != local),
                             key=lambda i: (-max(weights[i]), i))
            order = ''.join(map(str, ordered))
            steps = order if full else row['waves']
            assert order.startswith(steps.replace('|', ''))
            if task % 4 == 0:
                assert steps == order
            for group in steps.split('|') if steps else []:
                assert len(set(group)) == len(group)
                batches += 1
                requested += len(group)
                unseen = set(group) - seen
                misses += len(unseen)
                calls += bool(unseen)
                seen.update(group)
            paths.append(steps + ':' + row['decision'])
    assert len(paths) == 4375
    return dict(trace=sha('\n'.join(paths)), calls=calls, requested=requested,
                waves=batches, misses=misses)


def spread(xs):
    return [round(value, 6) for value in (min(xs), median(xs), max(xs))]


def audit():
    for name, expected in read(BASE / 'inputs.json')['files'].items():
        assert sha((BASE / name).read_text(encoding='utf8')) == expected
    data = read(BASE / 'timings.json')
    blocks = data['blocks']
    modes = ('isolated', 'shared')
    names = [a+'_'+m for m in modes for a in 'BCUPF']
    assert len(blocks) == 10
    ordered = [[row['cell'] for row in block] for block in blocks]
    assert all(len(block) == 10 and set(block) == set(names) for block in ordered)
    assert all(len(set(column)) == 10 for column in zip(*ordered))
    assert len({pair for block in ordered for pair in zip(block, block[1:])}) == 90
    for i, order in enumerate(ordered):
        assert order == [names[(i+k) % 10] for k in [0,1,9,2,8,3,7,4,6,5]]
    by_block = [{row['cell']: row for row in block} for block in blocks]
    cells, contrasts, elapsed = {}, {}, {}
    for name in names:
        arm, mode = name.split('_')
        counts = reconstruct(arm in 'PF', mode == 'shared')
        rows = [block[name] for block in by_block]
        for row in rows:
            assert all(row[key] == value for key, value in counts.items())
            assert type(row['wall_ns']) is int and row['wall_ns'] > 0
            assert set(row['cpu_us']) == {'user', 'system'}
            assert all(type(t) is int and t >= 0 for t in row['cpu_us'].values())
        times = elapsed[name] = [row['wall_ns']/1000 for row in rows]
        cpu = [sum(row['cpu_us'].values())/1000 for row in rows]
        cells[name] = dict(**counts, hits=counts['requested']-counts['misses'],
                           elapsed_ms=spread([x/1000 for x in times]),
                           per_position_us=round(median(times)/4375, 6), cpu_ms=spread(cpu))
    for mode in modes:
        c = 'C_' + mode
        for arm in 'BUPF':
            x = arm + '_' + mode
            pairs = list(zip(elapsed[c], elapsed[x]))
            gain = [(1-u/v)*100 for u, v in pairs]
            outcome = contrasts[x] = dict(saved_pct=spread(gain), wins=sum(g>0 for g in gain))
            if x == 'B_shared':
                leave = [median(gain[:i]+gain[i+1:]) for i in range(10)]
                primary = dict(**outcome, min_leave_one_out_pct=round(min(leave), 6),
                               met=median(gain) >= 25 and outcome['wins'] >= 9 and min(leave) > 0)
            if arm in 'PF':
                fewer = cells[x]['misses']-cells[c]['misses']
                extra = cells[c]['calls']-cells[x]['calls']
                assert fewer > 0 and extra > 0
                thresholds = [(u-v)/fewer for u, v in pairs]
                outcome.update(rows_saved=fewer, extra_queries=extra,
                               per_row_us_at_zero_query_cost=spread(thresholds),
                               slope=round(extra/fewer, 6),
                               by_process_us=[round(v, 6) for v in thresholds])
    return dict(primary=primary, cells=cells, candidate_vs=contrasts,
                timing_sha256=sha((BASE / 'timings.json').read_text(encoding='utf8')))


if __name__ == '__main__':
    summary = audit()
    dest = BASE / 'summary.json'
    if sys.argv[1:] == ['--write']:
        with dest.open('x', encoding='utf8', newline='\n') as out:
            json.dump(summary, out, indent=2, sort_keys=True)
            out.write('\n')
    else:
        assert len(sys.argv) == 1
        assert read(dest) == summary
    print('Validated all 100 measured sweeps against the archived trace.', summary['primary'])
