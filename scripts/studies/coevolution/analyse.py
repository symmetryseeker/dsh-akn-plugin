"""Paired analysis. No requests, no model credentials, no third-party dependencies."""
import csv
import hashlib
import json
import random
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

ARMS = 'SQC'
CHECKPOINTS = ['F'] + [a + g for a in ARMS for g in ['1', '2', '3', 'raw']]


def paired(a, b):
    if set(a) != set(b) or not a:
        raise ValueError('Missing pair')
    groups = defaultdict(Counter)
    wins = losses = 0
    for k in a:
        d = int(a[k]['ok'] == 'true') - int(b[k]['ok'] == 'true')
        groups[k[0]][k[1]] += d
        wins += d > 0
        losses += d < 0
    # All six observations for a task travel together, including shared controls.
    rng = random.Random(4104)
    strata = [[v[k] for k in sorted(v)] for _, v in sorted(groups.items())]
    draws = sorted(sum(sum(rng.choices(v, k=len(v))) for v in strata) for _ in range(10000))
    def quantile(p):
        x = p * (len(draws) - 1)
        i = int(x)
        return round(100 * (draws[i] + (x-i) * (draws[i+1]-draws[i])) / len(a), 2)
    return dict(wins=wins, losses=losses, pp=round(100*(wins-losses)/len(a), 2),
                low=quantile(.025), high=quantile(.975))


def count(xs):
    rows = list(xs)
    return dict(n=len(rows), correct=sum(x['ok'] == 'true' for x in rows),
                valid=sum(x['valid'] == 'true' for x in rows),
                exact=sum(x['faithful'] == 'true' for x in rows),
                followed_exact=sum(x['faithful'] == x['match'] == 'true' for x in rows),
                unique=len({x['id'] for x in rows}))


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def ledger(path):
    return [json.loads(x) for x in path.read_text(encoding='utf-8').splitlines()]


def diagnostics(table, states, config):
    # Post hoc only. Exclude the whole paired training trajectory, never a single bad outcome.
    literal = re.compile(
        r'\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|'
        r'thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\s+steps?\b', re.I)
    flagged, selected, omit = [], [], set()
    for s in states:
        for h in s['history']:
            if h['eligible'] and literal.search(h['candidate']):
                flagged.append(h['proposal'])
                if h['accept']:
                    selected.append(h['proposal'])
                    omit.add((str(s['i']), s['model'], str(s['r'])))

    def compare(predicate):
        def subset(label):
            return {k: x for k, x in table[label].items() if predicate(k)}
        return {arm+'3-S3': paired(subset(arm+'3'), subset('S3')) for arm in 'QC'}
    return dict(without_receiver={m: compare(lambda k: k[2] != m) for m in config['models']},
                flagged=flagged, selected=selected, excluded_cells=sorted(omit),
                without_literal=compare(lambda k: (k[0], k[2], k[3]) not in omit))


def analyse(root):
    config = read(root / 'plan.json')['config']
    states = read(root / 'frozen.json')['states']
    scores = root / 'scores.csv'
    raw = scores.read_text(encoding='utf-8')
    if hashlib.sha256(raw.encode()).hexdigest() != read(root / 'audit.json')['scores']:
        raise ValueError('Score integrity check failed')
    table = {k: {} for k in CHECKPOINTS}
    for row in csv.DictReader(raw.splitlines()):
        key = row['i'], row['item'], row['model'], row['r']
        tab = table[row['checkpoint']]
        if key in tab:
            raise ValueError('Duplicate cell')
        tab[key] = row
    expected = {(str(i), item, model, str(r)) for i, s in enumerate(config['split'])
                for item in s['test'] for model in config['models'] for r in range(config['runs'])}
    if not all(set(t) == expected for t in table.values()):
        raise ValueError('Unbalanced evaluation')
    totals = {k: count(t.values()) for k, t in table.items()}
    slices = {field: {v: {k: count(x for x in t.values() if x[field] == v)
                         for k, t in table.items()} for v in sorted({x[field] for x in table['F'].values()})}
              for field in ('r', 'i', 'model')}
    pairs = [('C3', 'S3'), ('Q3', 'S3'), ('C3', 'Q3')]
    pairs += [(a+'3', b) for a in ARMS for b in ('F', a+'raw', a+'2')]
    contrasts = {a+'-'+b: paired(table[a], table[b]) for a, b in pairs}
    changes = []
    for s in states:
        arm = s['arm']
        for h in s['history']:
            g = h['g']
            def correct(label):
                return sum(x['ok'] == 'true' for (i, _, m, r), x in table[label].items()
                           if i == str(s['i']) and r == str(s['r']) and m == s['model'])
            previous = correct(arm+str(g-1) if g > 1 else 'F')
            current = correct(arm+str(g))
            if not h['accept'] and current != previous:
                raise ValueError('Unchanged advice must reuse the response')
            changes.append(dict(run=s['r'], family=s['i'], model=s['model'], arm=arm, generation=g,
                                donor=h['donor'], eligible=h['eligible'], changed=h['candidate'] != h['prior'],
                                accepted=h['accept'], validation_delta=h['after'][0]-h['before'][0],
                                test_delta=current-previous,
                                raw_delta=correct(arm+'raw')-previous if g == 3 else None))
    with (root / 'changes.csv').open('w', encoding='utf-8', newline='') as f:
        out = csv.DictWriter(f, fieldnames=list(changes[0]))
        out.writeheader()
        out.writerows(changes)
    adoption = {}
    for arm in ARMS:
        rows = [x for x in changes if x['arm'] == arm]
        rejected = [x['raw_delta'] for x in rows if x['generation'] == 3 and x['changed'] and not x['accepted']]
        adoption[arm] = dict(eligible=sum(x['eligible'] for x in rows),
                             accepted=sum(x['accepted'] for x in rows),
                             by_generation=[sum(x['accepted'] for x in rows if x['generation'] == g) for g in (1, 2, 3)],
                             positive=sum(x['test_delta'] > 0 for x in rows),
                             negative=sum(x['test_delta'] < 0 for x in rows),
                             missed=sum(v > 0 for v in rejected), protected=sum(v < 0 for v in rejected),
                             rejected_deltas=rejected)
    calls = ledger(root / 'calls.jsonl')
    runtime = {}
    for model in config['models']+[config['native']]:
        xs = [x for x in calls if x['model'] == model]
        runtime[model] = dict(unique_calls=len(xs), attempts=sum(len(x['errors'])+1 for x in xs),
                              proposals=sum(x['kind'] == 'write' for x in xs),
                              input_tokens=sum(x['input'] for x in xs),
                              output_tokens=sum(x['output'] for x in xs),
                              tool_turns=sum(x['tools'] for x in xs))
    rev = root / 'reverse'
    rs = read(rev / 'scores.json')
    if {row['item'] for row in rs} & {k[1] for k in expected}:
        raise ValueError('Reverse audit overlapped the main panel')
    rcalls = [x for x in ledger(rev / 'events.jsonl') if 'kind' in x]
    reverse = {}
    for tip in read(rev / 'frozen.json'):
        i, a = tip['i'], tip['author']
        xs = [x for x in rs if x['i'] == i and x['author'] == a]
        assert len(xs) == 16
        reverse.setdefault(a, []).append(dict(eligible=tip.get('eligible'), total=len(xs),
                                            ok=sum(x['ok'] for x in xs), exact=sum(x['faithful'] for x in xs),
                                            valid=sum(x['valid'] for x in xs)))
    return dict(totals=totals, contrasts=contrasts, slices=slices, adoption=adoption, runtime=runtime,
                exploratory=diagnostics(table, states, config),
                reverse=reverse, reverse_calls=Counter(x['model'] for x in rcalls),
                reverse_receipts=len(ledger(rev / 'events.jsonl'))-len(rcalls))


if __name__ == '__main__':
    root = Path(sys.argv[1] if len(sys.argv)>1 else '.work/study04')
    result = analyse(root)
    (root / 'results.json').write_text(json.dumps(result, indent=2)+'\n', encoding='utf-8')
    for label in ('totals', 'contrasts', 'adoption', 'reverse', 'runtime', 'reverse_calls'):
        print(label, result[label])
