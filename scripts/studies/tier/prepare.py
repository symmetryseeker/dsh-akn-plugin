"""Build a comment-disjoint CivilComments replay from immutable HELM responses."""
from collections import Counter, defaultdict
import gzip
import hashlib
import json
import math
import re
from pathlib import Path
import sys
from urllib.request import Request, urlopen

HOME = Path(__file__).resolve().parent
BASE = 'https://storage.googleapis.com/crfm-helm-public/classic/benchmark_output/runs/v0.3.0/'
MODELS = ["together_gpt-j-6b","together_gpt-neox-20b","together_bloom","together_opt-66b","together_opt-175b"]
SLICES = ['LGBTQ', 'all', 'black', 'christian', 'female', 'male', 'muslim', 'other_religions', 'white']
FILES = ['prepare.py', 'run.mjs', '../quota/audit.py', '../../../docs/study-76-plan.md',
         '../../../packages/client/src/quota.ts', '../../../packages/client/src/tier-review.ts']


def sha(s):
    return hashlib.sha256(s if isinstance(s, bytes) else s.encode()).hexdigest()


def pack(x):
    return json.dumps(x, separators=(',', ':'))


def get(cache, t, i, stats, pins, lock):
    path = cache/(('stats-' if stats else '') + f'{t}-{i}.gz')
    key = f'civil_comments:demographic={t},model={MODELS[i]},data_augmentation=canonical'
    url = BASE + key + ('/per_instance_stats.json' if stats else '/scenario_state.json')
    if not path.exists():
        with urlopen(Request(url, headers={'Accept-Encoding': 'gzip'}), timeout=180) as response:
            body = response.read()
        path.write_bytes(body if body.startswith(b'\x1f\x8b') else gzip.compress(body))
    with gzip.open(path, 'rb') as f:
        raw = f.read()
    pins[url] = sha(raw)
    if lock:
        assert lock['archives'][url] == pins[url]
    if stats and not lock:
        return None
    if stats:
        # Each pretty-printed file expands to hundreds of MB. Only decode the
        # original exact-match blocks, after checking the entire file digest.
        starts = [m.start() for m in re.finditer(rb'(?m)^  \{\n    "instance_id":', raw)]
        def blocks():
            for a, b in zip(starts, starts[1:]+[len(raw)]):
                if raw.find(b'"name": "exact_match"', a, b) == -1:
                    continue
                if raw.find(b'"perturbation":', a, b) != -1:
                    continue
                end = raw.rfind(b'\n  }', a, b)
                assert end > a
                yield json.loads(raw[a:end+4])
        return blocks()
    return json.loads(raw)


def grades(raw):
    out = {}
    for block in raw:
        for stat in block['stats']:
            spec = stat['name']
            if spec['name'] == 'exact_match' and 'perturbation' not in spec:
                k = block['instance_id'], block['train_trial_index']
                assert k not in out and stat['count'] == 1 and stat['mean'] in (0, 1)
                out[k] = int(stat['mean'])
    return out


def norm(s):
    return ' '.join(s.casefold().split())


def frame(cache, t, pins, lock, examples, structural=False):
    inputs, panels = {}, defaultdict(list)
    for i in range(5):
        raw = get(cache, t, i, False, pins, lock)
        counts = defaultdict(dict)
        for r in raw['request_states']:
            v = r['instance']
            if v.get('perturbation'):
                continue
            idx, j, req = v['id'], r['train_trial_index'], r['request']
            if i == 0:
                inputs.setdefault(idx, v)
            assert inputs[idx] == v and j in range(3) and j not in counts[idx]
            assert req['model'].replace('/', '_') == MODELS[i]
            assert req['temperature'] == 0 and req['top_p'] == 1
            assert req['max_tokens'] == 5 and req['num_completions'] == 1
            assert req['stop_sequences'] == ['\n']
            assert r['result']['success'] and len(r['result']['completions']) == 1
            c = r['result']['completions'][0]
            assert -10000 < c['logprob'] <= 0
            p, x = req['prompt'], v['input']['text']
            valid = not r['prompt_truncated'] and r['num_train_instances'] == 5 and x in p
            if valid:
                examples.add(norm(p[:p.rindex(x)]))
            answer = [c['text'].strip(), math.floor(-c['logprob']*1e6+.5), len(c['tokens'])] if lock else []
            counts[idx][j] = [valid, sha(p), answer]
        del raw
        assert len(inputs) == 1000 and set(counts) == set(inputs)
        if not structural:
            stats = get(cache, t, i, True, pins, lock)
            if lock:
                scores = grades(stats)
                assert len(scores) == 3000
            del stats
        for idx, row in counts.items():
            assert len(row) == 3
            if lock:
                gold = inputs[idx]['references']
                assert len(gold) == 1 and 'correct' in gold[0]['tags']
                label = gold[0]['output']['text']
                assert label in ('True', 'False')
                for j in range(3):
                    c = row[j][2]
                    assert scores[idx, j] == int(c[0] == label)
                    c.insert(2, scores[idx, j])
            panels[idx].append([row[j] for j in range(3)])
    return inputs, panels


def collect(cache, lock=None, structural=False):
    pins, examples, drops = {}, set(), Counter()
    candidates, sizes = defaultdict(list), {}
    for idx, t in enumerate(SLICES):
        inputs, panels = frame(cache, t, pins, lock, examples, structural)
        complete = 0
        for item, m in panels.items():
            v = inputs[item]
            assert v['split'] in ('valid', 'test')
            if not all(c[0] for row in m for c in row):
                drops['incomplete'] += 1
                continue
            if any(len({row[j][1] for row in m}) != 1 for j in range(3)):
                drops['mismatch'] += 1
                continue
            if len({c[1] for c in m[0]}) != 3:
                drops['repeated'] += 1
                continue
            key = norm(v['input']['text'])
            assert key
            candidates[key].append((v['split'], sha(f'aen76/pick/{t}/{item}'), idx, item, m,
                                    int(v['references'][0]['output']['text'] == 'True') if lock else None))
            complete += 1
        sizes[t] = complete
        print(t, complete, flush=True)
    parts = defaultdict(list)
    for key, items in candidates.items():
        if any(key in p for p in examples):
            drops['demo'] += len(items)
            continue
        split = 'test' if any(a[0] == 'test' for a in items) else 'valid'
        choices = [a for a in items if a[0] == split]
        drops['overlap'] += len(items)-len(choices)
        drops['duplicates'] += len(choices)-1
        winner = min(choices, key=lambda x: x[1])
        parts[split].append((sha('aen76/split/'+key), winner))
    valid, test = sorted(parts['valid']), sorted(parts['test'])
    assert len(valid)+len(test)+sum(drops.values()) == 9000
    cut = len(valid)//2
    rows, order = {}, []
    vocab = {'False': 0, 'True': 1}
    for part, records in [('train', valid[:cut]), ('gate', valid[cut:]), ('test', test)]:
        rows[part] = []
        for h, (_, _, t, item, m, gold) in records:
            group = len(order)
            order.append([part, h, t, item])
            data = []
            if lock:
                for r in m:
                    data.append([[vocab.setdefault(c[2][0], len(vocab)), *c[2][1:]] for c in r])
            rows[part].append([t, group, gold, data])
    meta = dict(models=MODELS, frames=SLICES, retained=sizes, excluded=drops, archives=pins,
                sizes={k: len(v) for k, v in rows.items()}, split=sha(pack(order)),
                layout=sha(pack({k: [r[:2] for r in v] for k, v in rows.items()})))
    print(meta['sizes'], drops, flush=True)
    return meta, rows


if __name__ == '__main__':
    cache = Path(sys.argv[1])
    cache.mkdir(exist_ok=True, parents=True)
    mode = sys.argv[2]
    assert __debug__ and mode in ('--freeze', '--write', '--check')
    manifest, target = HOME/'inputs.json', HOME/'panels.json'
    lock = None if mode == '--freeze' else json.loads(manifest.read_bytes())
    meta, data = collect(cache, lock)
    meta['files'] = {p: sha((HOME/p).read_text(encoding='utf8')) for p in FILES}
    if lock is None:
        assert not target.exists()
        with manifest.open('x', encoding='utf8', newline='\n') as f:
            f.write(json.dumps(meta, indent=2)+'\n')
    else:
        assert meta == lock
        if mode == '--write':
            with target.open('x', encoding='utf8', newline='\n') as f:
                f.write(pack(data)+'\n')
        else:
            assert target.read_text(encoding='utf8') == pack(data)+'\n'
        print('Verified 135000 original HELM grades')
