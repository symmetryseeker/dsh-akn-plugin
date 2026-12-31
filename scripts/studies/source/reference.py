"""Check both original HELM metrics against official per-instance files."""
from collections import defaultdict
import gzip
import json
from pathlib import Path
import sys
from urllib.request import Request, urlopen

from prepare import HERE, TOPICS, MODELS, AFFIX, BASE, entity, sha

assert __debug__ and sys.argv[2:] in (['--write'], ['--check'])
cache = Path(sys.argv[1])
data = json.loads((HERE/'panels.json').read_bytes())
lock = json.loads((HERE/'inputs.json').read_bytes())
seen, items = set(), defaultdict(list)
for t, name in enumerate(TOPICS):
    filename = f'{name}-{MODELS[0]}.json.gz'
    raw = gzip.decompress((cache/filename).read_bytes())
    assert sha(raw) == lock['archives'][BASE + 'runs/v0.3.0/wikifact:k=5,subject=' +
                                        name + ',model=' + MODELS[0] + '/scenario_state.json']
    for r in json.loads(raw)['request_states']:
        if r['train_trial_index'] != 0:
            continue
        v = r['instance']
        k = entity(v['input']['text'], *AFFIX[t])
        if v['split'] == 'valid':
            seen.add(k)
        seen.update(entity(s, *AFFIX[t]) for s in r['request']['prompt'].split('\n\n')[:-1])
        items[t, v['split']].append((v['id'], k))

archives, count, mismatches = {}, 0, 0
for t, name in enumerate(TOPICS):
    for i, model in enumerate(MODELS):
        url = BASE + f'runs/v0.3.0/wikifact:k=5,subject={name},model={model}/per_instance_stats.json'
        file = cache/f'stats-{name}-{model}.json.gz'
        if not file.exists():
            with urlopen(Request(url, headers={'Accept-Encoding': 'gzip'}), timeout=120) as response:
                b = response.read()
            file.write_bytes(b if b.startswith(b'\x1f\x8b') else gzip.compress(b))
        raw = gzip.decompress(file.read_bytes())
        archives[url] = sha(raw)
        metrics = {}
        for record in json.loads(raw):
            if record['train_trial_index'] != 0:
                continue
            for stat in record['stats']:
                key = stat['name']['name']
                if key in ('quasi_exact_match', 'quasi_exact_match@5'):
                    ident = stat['name']['split'], record['instance_id'], key
                    assert ident not in metrics and stat['count'] == 1
                    metrics[ident] = stat['mean']
        for split, part in [('valid', 'fit'), ('test', 'test')]:
            ids = [idx for idx, k in items[t, split] if split == 'valid' or k not in seen]
            rows = [r[-1][i] for r in data[part] if r[0] == t]
            for idx, row in zip(ids, rows, strict=True):
                top = next(c[2] for c in row if c[4])
                any_hit = max(c[2] for c in row)
                mismatches += int(metrics[split, idx, 'quasi_exact_match'] != top)
                mismatches += int(metrics[split, idx, 'quasi_exact_match@5'] != any_hit)
                count += 2
print('Official comparisons', count, 'mismatches', mismatches)
assert count == 79240 and mismatches == 0
reference = dict(comparisons=count, mismatches=mismatches, archives=archives)
target = HERE/'reference.json'
if sys.argv[2] == '--write':
    with target.open('x', encoding='utf8', newline='\n') as f:
        f.write(json.dumps(reference, indent=2) + '\n')
else:
    assert json.loads(target.read_bytes()) == reference
