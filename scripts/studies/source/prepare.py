"""Rebuild the public WikiFact comparison, keeping raw content outside Git."""
import gzip
import hashlib
import json
import math
import re
import string
import sys
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
BASE = 'https://storage.googleapis.com/crfm-helm-public/classic/benchmark_output/'
INDEX = BASE + 'releases/v0.4.0/runs_to_run_suites.json'
MODELS = ["together_gpt-j-6b","together_gpt-neox-20b","together_bloom","together_opt-66b","together_opt-175b"]
TOPICS = ['author', 'currency', 'discoverer_or_inventor', 'instance_of',
          'medical_condition_treated', 'part_of', 'place_of_birth', 'plaintiff',
          'position_held', 'symptoms_and_signs']
AFFIX = [["The author of "," is"],["The currency of "," is"],[""," was discovered by"],[""," is an instance of"],[""," has effects on diseases such as"],[""," is part of"],[""," was born in"],["The plaintiff in "," is"],["The position held by "," is"],[""," has symptoms such as"]]
FILES = ['prepare.py', 'run.mjs', '../../../docs/study-74-plan.md',
         '../../../packages/client/src/source-review.ts']


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def compact(data):
    return json.dumps(data, separators=(',', ':'))


def entity(text, start, end):
    assert text.startswith(start)
    name = ''.join(re.findall(r'\w+', text[len(start):text.rindex(end)].casefold()))
    assert name
    return name


def norm(s):
    s = s.lower().translate(str.maketrans('', '', string.punctuation))
    return ' '.join(re.sub(r'\b(a|an|the)\b', ' ', s).split())


def matrix(rows, topic, task):
    refs = {norm(r['output']['text']) for r in rows[0]['instance']['references']
            if 'correct' in r['tags']}
    assert refs
    vocab, out = {}, []
    for i, r in enumerate(rows):
        draws = r['result']['completions']
        order = sorted(range(5), key=lambda j: sha(f'aen74/{topic}/{task}/{i}/{j}'.encode()))
        best = max(range(5), key=lambda j: draws[j]['logprob'])
        row = []
        for j in order:
            c = draws[j]
            pred = c['text'].strip()
            label = norm(pred) if pred else None
            row.append([vocab.setdefault(label, len(vocab)), math.floor(-c['logprob'] * 1e6 + .5),
                        int(label in refs), j, int(j == best), len(c['tokens'])])
        out.append(row)
    return out


def collect(cache, frozen):
    archives = {}

    def get(url, file):
        path = cache / file
        zipped = file.endswith('.gz')
        if path.exists():
            raw = gzip.decompress(path.read_bytes()) if zipped else path.read_bytes()
        else:
            with urllib.request.urlopen(url, timeout=180) as response:
                raw = response.read()
            if frozen:
                assert sha(raw) == frozen['archives'][url], url
            path.write_bytes(gzip.compress(raw) if zipped else raw)
        archives[url] = sha(raw)
        if frozen:
            assert archives[url] == frozen['archives'][url], url
        return json.loads(raw)

    index = get(INDEX, 'runs_to_run_suites.json')
    fit, test, demos = [], [], set()
    for t, topic in enumerate(TOPICS):
        items = []
        for i, model in enumerate(MODELS):
            key = f'wikifact:k=5,subject={topic},model={model}'
            assert index[key] == 'v0.3.0'
            raw = get(BASE + f'runs/{index[key]}/{key}/scenario_state.json', f'{topic}-{model}.json.gz')
            rows = [r for r in raw['request_states'] if r['train_trial_index'] == 0]
            assert len({r['instance']['id'] for r in rows}) == len(rows)
            examples = rows[0]['request']['prompt'].split('\n\n')[:-1]
            assert len(examples) == 5
            demos.update(entity(s, *AFFIX[t]) for s in examples)
            for r in rows:
                req = r['request']
                assert req['model'].replace('/', '_') == model
                assert req['prompt'].split('\n\n')[:-1] == examples
                assert r['num_train_instances'] == 5 and not r['prompt_truncated']
                assert req['num_completions'] == 5 and req['max_tokens'] == 8
                assert req['temperature'] == req['top_p'] == 1 and req['stop_sequences'] == ['\n']
                assert r['result']['success'] and len(r['result']['completions']) == 5
                assert all(-10000 < c['logprob'] <= 0 for c in r['result']['completions'])
            if i:
                assert len(rows) == len(items[0])
                assert all(r['instance'] == a['instance'] and r['request']['prompt'] == a['request']['prompt']
                           for r, a in zip(rows, items[0]))
            items.append(rows)
        for rows in zip(*items):
            v = rows[0]['instance']
            assert v['split'] in ('valid', 'test')
            key = entity(v['input']['text'], *AFFIX[t])
            values = matrix(rows, topic, v['id']) if frozen else None
            target = fit if v['split'] == 'valid' else test
            target.append((t, v['id'], key, values))
        del raw, items, rows
    seen = {r[2] for r in fit}
    assert len(seen) == len(fit) == 465 and not seen & demos
    assert len(test) == 7462
    test = [r for r in test if r[2] not in seen | demos]
    groups = {}
    layout = [[t, groups.setdefault(k, len(groups))] for t, _, k, _ in test]
    assert len(groups) == 7449 and len(test) == 7459
    lock = dict(models=MODELS, topics=TOPICS, archives=archives,
                files={p: sha((HERE / p).read_text(encoding='utf8').encode()) for p in FILES},
                split=sha(compact([r[:3] for r in fit + test]).encode()),
                layout=sha(compact(layout).encode()),
                fitTopics=[t for t, _, _, _ in fit])
    if frozen:
        assert lock == frozen
    return lock, dict(fit=[[t, v] for t, _, _, v in fit],
                      test=[[*a, r[3]] for a, r in zip(layout, test)])


if __name__ == '__main__':
    cache = Path(sys.argv[1])
    cache.mkdir(exist_ok=True, parents=True)
    method = sys.argv[2]
    assert method in ('--freeze', '--write', '--check') and __debug__
    manifest = HERE / 'inputs.json'
    panels = HERE / 'panels.json'
    if method == '--freeze':
        assert not manifest.exists() and not panels.exists()
        lock, _ = collect(cache, None)
        with manifest.open('x', encoding='utf8', newline='\n') as f:
            f.write(json.dumps(lock, indent=2) + '\n')
    else:
        _, data = collect(cache, json.loads(manifest.read_bytes()))
        s = compact(data) + '\n'
        if method == '--check':
            assert panels.read_text(encoding='utf8') == s
        else:
            with panels.open('x', encoding='utf8', newline='\n') as f:
                f.write(s)
    print('Verified 50 archives, 465 calibration rows, 7459 test rows in 7449 groups')
