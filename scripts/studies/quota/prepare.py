"""Pin public files and split on input only. Join official labels after registration."""
from collections import Counter, defaultdict
from pathlib import Path
from urllib.request import Request, urlopen
import gzip
import hashlib
import json
import math
import sys

HOME = Path(__file__).resolve().parent
BASE = 'https://storage.googleapis.com/crfm-helm-public/classic/benchmark_output/runs/v0.3.0/'
MODELS = ["together_gpt-j-6b","together_gpt-neox-20b","together_bloom","together_opt-66b","together_opt-175b"]
RUNS = {
    'boolq': 'boolq:model={},data_augmentation=canonical',
    'imdb': 'imdb:model={},data_augmentation=canonical',
    'legal': 'legal_support,method=multiple_choice_joint:model={}',
    'lsat': 'lsat_qa:task=all,method=multiple_choice_joint,model={}',
    'babi': 'babi_qa:task=all,model={}',
}
FILES = ['prepare.py', 'run.mjs', '../../../docs/study-75-plan.md', '../../../packages/client/src/quota.ts']


def sha(b):
    return hashlib.sha256(b).hexdigest()


def pack(x):
    return json.dumps(x, separators=(',', ':'))


def key(t, text):
    if t == 'lsat':
        text = text.split('\n')[0]
    if t in ('boolq', 'babi'):
        text = text.split('\nQuestion:')[0]
    if t == 'babi':
        text = '\n'.join(text.split('\n')[:2])
    return ' '.join(text.casefold().split())


def read(cache, t, i, stats, hashes, lock):
    node = 'per_instance_stats' if stats else 'scenario_state'
    path = cache / (('stats-' if stats else '') + f'{t}-{i}.gz')
    url = BASE + RUNS[t].format(MODELS[i]) + '/' + node + '.json'
    if not path.exists():
        with urlopen(Request(url, headers={'Accept-Encoding': 'gzip'}), timeout=180) as response:
            raw = response.read()
        path.write_bytes(raw if raw.startswith(b'\x1f\x8b') else gzip.compress(raw))
    raw = gzip.decompress(path.read_bytes())
    hashes[url] = sha(raw)
    if lock:
        assert hashes[url] == lock['archives'][url]
    if stats and not lock:
        return None
    return json.loads(raw)


def grades(records):
    out = {}
    for r in records:
        for v in r['stats']:
            name = v['name']
            if name['name'] != 'exact_match' or 'perturbation' in name:
                continue
            k = (r['instance_id'], r['train_trial_index'])
            assert k not in out and v['count'] == 1 and v['mean'] in (0, 1)
            out[k] = int(v['mean'])
    return out


def cohort(cache, t, hashes, lock):
    panels, examples, exclusions = defaultdict(list), set(), Counter()
    instances = {}
    for i in range(5):
        raw = read(cache, t, i, False, hashes, lock)
        stats = read(cache, t, i, True, hashes, lock)
        metrics = grades(stats) if lock else {}
        cells = defaultdict(dict)
        for r in raw['request_states']:
            v, trial, req = r['instance'], r['train_trial_index'], r['request']
            if v.get('perturbation'):
                continue
            idx, text = v['id'], v['input']['text']
            assert trial in range(3) and trial not in cells[idx]
            if i == 0:
                instances.setdefault(idx, v)
            assert v == instances[idx]
            assert req['model'].replace('/', '_') == MODELS[i]
            assert req['temperature'] == 0 and req['top_p'] == 1
            assert req['max_tokens'] == (1 if t in ('legal', 'lsat') else 5)
            assert r['result']['success'] and len(r['result']['completions']) == 1
            c = r['result']['completions'][0]
            assert -10000 < c['logprob'] <= 0
            good = (not r['prompt_truncated'] and r['num_train_instances'] == (3 if t == 'legal' else 5)
                    and text in req['prompt'])
            prompt = req['prompt']
            if good:
                examples.add(prompt[:prompt.rindex(text)])
            answer = None
            if lock:
                answer = [c['text'].strip(), math.floor(-c['logprob']*1e6+.5),
                          metrics[idx, trial], len(c['tokens'])]
            cells[idx][trial] = (good, sha(prompt.encode()), answer)
        assert set(cells) == set(instances)
        for idx, row in cells.items():
            assert len(row) == 3
            panels[idx].append([row[j] for j in range(3)])
        del raw, stats
    splits = defaultdict(dict)
    for idx, panel in panels.items():
        v = instances[idx]
        text = v['input']['text']
        passage = key(t, text)
        assert passage and v['split'] in ('valid', 'test')
        if not all(x[0] for row in panel for x in row):
            exclusions['incomplete'] += 1
        elif any(len({row[j][1] for row in panel}) != 1 for j in range(3)):
            exclusions['unmatched'] += 1
        elif len({x[1] for x in panel[0]}) != 3:
            exclusions['repeated'] += 1
        elif any(text in prefix for prefix in examples):
            exclusions['example'] += 1
        else:
            k = sha(f'aen75/{t}/{passage}'.encode())
            splits[v['split']].setdefault(k, []).append(idx)
    held = set(splits['test'])
    val = sorted(set(splits['valid']) - held)
    exclusions['overlap'] = sum(len(splits['valid'].get(k, [])) for k in held)
    if t in ('imdb', 'boolq'):
        assert not held
        a, b = len(val)//4, 2*len(val)//5
        layout = [val[:a], val[a:b], val[b:]]
    else:
        assert held
        a = 2*len(val)//3
        layout = [val[:a], val[a:], sorted(held)]
    result = []
    vocab = {}
    for section, keys in enumerate(layout):
        part = defaultdict(list)
        source = splits['test' if held and section == 2 else 'valid']
        for k in keys:
            for idx in sorted(source[k]):
                matrix = []
                if lock:
                    for row in panels[idx]:
                        matrix.append([[vocab.setdefault(x[2][0], len(vocab)), *x[2][1:]] for x in row])
                    check = {}
                    for row in matrix:
                        for code, _, hit, _ in row:
                            assert check.setdefault(code, hit) == hit
                part[k].append([idx, matrix])
        result.append(part)
    assert sum(sum(map(len, p.values())) for p in result) + sum(exclusions.values()) == len(instances)
    return result, dict(exclusions)


def collect(cache, lock=None):
    hashes, sizes, dropped, rows, layout, order = {}, {}, {}, {}, {}, []
    group = 0
    for t, name in enumerate(RUNS):
        parts, dropped[name] = cohort(cache, name, hashes, lock)
        sizes[name] = []
        for section, part in zip(('train', 'gate', 'test'), parts):
            sizes[name].append([len(part), sum(map(len, part.values()))])
            for k, block in part.items():
                for idx, m in block:
                    order.append([section, name, k, idx])
                    rows.setdefault(section, []).append([t, group, m])
                    layout.setdefault(section, []).append([t, group])
                group += 1
        print(name, sizes[name], dropped[name], flush=True)
    return dict(models=MODELS, tasks=list(RUNS), sizes=sizes, excluded=dropped, archives=hashes,
                split=sha(pack(order).encode()), layout=sha(pack(layout).encode())), rows


if __name__ == '__main__':
    cache = Path(sys.argv[1])
    cache.mkdir(parents=True, exist_ok=True)
    mode = sys.argv[2]
    assert __debug__ and mode in ('--freeze', '--write', '--check')
    manifest = HOME/'inputs.json'
    dest = HOME/'panels.json'
    lock = None if mode == '--freeze' else json.loads(manifest.read_bytes())
    meta, data = collect(cache, lock)
    meta['files'] = {p: sha((HOME/p).read_text(encoding='utf8').encode()) for p in FILES}
    if lock is None:
        assert not dest.exists()
        with manifest.open('x', encoding='utf8', newline='\n') as f:
            f.write(json.dumps(meta, indent=2)+'\n')
    else:
        assert lock == meta
        if mode == '--check':
            assert dest.read_text(encoding='utf8') == pack(data)+'\n'
        else:
            with dest.open('x', encoding='utf8', newline='\n') as f:
                f.write(pack(data)+'\n')
