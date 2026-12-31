"""Reproduce fixed HELM panels from public originals, without releasing raw completions."""
import gzip
import hashlib
import json
from pathlib import Path
import sys
from urllib.request import Request, urlopen

HERE = Path(__file__).resolve().parent
BASE = 'https://storage.googleapis.com/crfm-helm-public/classic/benchmark_output/runs/v0.3.0/'
MODELS = ["meta_llama-2-70b","tiiuae_falcon-40b","mosaicml_mpt-30b","lmsys_vicuna-13b-v1.3","eleutherai_pythia-12b-v0","together_gpt-j-6b","together_gpt-neox-20b","together_bloom","together_opt-66b","together_opt-175b"]
MODES = ['induction', 'pattern_match', 'variable_substitution']
SYMBOLS = ('+ - * = X Y Z zebra cobra stork penguin shark lion buffalo whale seal eagle horse '
           'rat apple peach watermelon banana grape kiwi pear strawberry blueberry blackberry').split()
TOKEN = {x: n for n, x in enumerate(SYMBOLS, 1)}
FILES = ['prepare.py', 'conditions.mjs', 'run.mjs', '../../../docs/study-77-plan.md',
         '../../../packages/client/src/dissent.ts']


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def pack(x):
    return json.dumps(x, separators=(',', ':'))


def encode(s):
    return [TOKEN[k] for k in s.split(' ')]


def question(mode, text):
    if not mode:
        assert text.startswith('Two results: ')
        return list(map(encode, text.removeprefix('Two results: ').split(' | ')))
    assert text.startswith('Rules: ')
    text = text.removeprefix('Rules: ')
    if mode == 1:
        rules, result = text.split(' | Result: ')
        return [*map(encode, rules.split(' | ')), encode(result)]
    rule, bindings = text.split(' | Substitutions: ')
    seq = [encode(rule)]
    for binding in bindings.split(' , '):
        key, words = binding.split(' by ')
        assert words.startswith('" ') and words.endswith(' "')
        seq.append([TOKEN[key], *encode(words[2:-2])])
    return seq


def candidate(mode, text):
    if mode == 0:
        if not text.startswith('Rule: '):
            return []
        text = text[6:]
    try:
        return encode(text)
    except KeyError:
        return []


def get(cache, mode, i, stats, pins, lock):
    name = f'synthetic_reasoning:mode={MODES[mode]},model={MODELS[i]}'
    url = BASE+name+('/per_instance_stats.json' if stats else '/scenario_state.json')
    file = cache/(('stats-' if stats else '') + ['ind', 'pat', 'var'][mode] + f'-{MODELS[i]}.gz')
    if not file.exists():
        with urlopen(Request(url, headers={'Accept-Encoding': 'gzip'}), timeout=180) as response:
            raw = response.read()
        file.write_bytes(raw if raw.startswith(b'\x1f\x8b') else gzip.compress(raw))
    with gzip.open(file, 'rb') as f:
        b = f.read()
    pins[url] = sha(b)
    if lock:
        assert pins[url] == lock['archives'][url]
    if stats and not lock:
        return []
    return json.loads(b)


def grades(stats):
    values = {}
    for r in stats:
        for s in r['stats']:
            if s['name']['name'] == 'exact_match':
                key = r['instance_id'], r['train_trial_index']
                assert key not in values and s['count'] == 1 and s['mean'] in (0, 1)
                values[key] = int(s['mean'])
    return values


def collect(cache, lock):
    pins, layout, groups = {}, [], {}
    data = {'valid': [], 'test': []}
    for mode in range(3):
        slots, inputs, prompts, demos = {}, {}, {}, set()
        for i in range(10):
            rows = get(cache, mode, i, False, pins, lock)['request_states']
            scores = grades(get(cache, mode, i, True, pins, lock))
            assert len(rows) == (1000 if i < 5 else 3000)
            if lock:
                assert len(scores) == len(rows)
            for r in rows:
                v, j, q = r['instance'], r['train_trial_index'], r['request']
                idx, text = v['id'], v['input']['text']
                assert j in range(1 if i < 5 else 3)
                assert q['model'].replace('/', '_') == MODELS[i]
                assert q['temperature'] == 0 and q['top_p'] == 1 and q['stop_sequences'] == ['\n']
                assert q['num_completions'] == 1 and q['max_tokens'] == 50
                assert r['num_train_instances'] == 5 and not r['prompt_truncated']
                assert r['result']['success'] and len(r['result']['completions']) == 1
                assert inputs.setdefault(idx, v) == v and prompts.setdefault((idx, j), q['prompt']) == q['prompt']
                demos.add(q['prompt'][:q['prompt'].rindex(text)])
                panel = slots.setdefault(idx, {})
                k = i+5*j
                assert k not in panel
                if lock:
                    answers = v['references']
                    assert len(answers) == 1 and 'correct' in answers[0]['tags']
                    ref = answers[0]['output']['text'].strip()
                    c = r['result']['completions'][0]
                    pred = c['text'].strip()
                    assert scores[idx, j] == int(bool(pred) and pred == ref)
                    panel[k] = (pred, scores[idx, j], len(c['tokens']))
                else:
                    panel[k] = None
        assert len(inputs) == len({r['input']['text'] for r in inputs.values()}) == 1000
        for idx, v in sorted(inputs.items()):
            split = v['split']
            group = groups.setdefault(idx, (len(groups), split))
            assert group[1] == split and split in data
            assert set(slots[idx]) == set(range(20))
            assert len({prompts[idx, j] for j in range(3)}) == 3
            text = v['input']['text']
            assert all(text not in ex for ex in demos)
            task = question(mode, text)
            if mode == 2:
                assert 2 <= len(task) <= 4
                assert sorted(b[0] for b in task[1:]) == sorted({x for x in task[0] if x >= 5})
            else:
                assert len(task) == (2 if mode == 0 else 5)
            layout.append((mode, idx, split, task))
            if lock:
                gold = candidate(mode, v['references'][0]['output']['text'].strip())
                assert gold
                names, cells = {}, []
                for k in range(20):
                    pred, hit, cost = slots[idx][k]
                    cells.append([names.setdefault(pred, len(names)), candidate(mode, pred), hit, cost])
                data[split].append([mode, group[0], task, gold, cells])
        print(MODES[mode], len(inputs), flush=True)
    assert len(groups) == 1000 and sum(v[1] == 'test' for v in groups.values()) == 515
    meta = dict(models=MODELS, modes=MODES, archives=pins, symbols=SYMBOLS,
                layout=sha(pack(layout).encode()), files={
                    p: sha((HERE/p).read_text(encoding='utf8').encode()) for p in FILES})
    return meta, data


if __name__ == '__main__':
    cache = Path(sys.argv[1])
    cache.mkdir(exist_ok=True, parents=True)
    mode = sys.argv[2]
    assert __debug__ and mode in ('--freeze', '--write', '--check')
    manifest, dest = HERE/'inputs.json', HERE/'panels.json'
    lock = None if mode == '--freeze' else json.loads(manifest.read_bytes())
    meta, data = collect(cache, lock)
    if lock is None:
        assert not dest.exists()
        with manifest.open('x', encoding='utf8', newline='\n') as f:
            f.write(json.dumps(meta, indent=2)+'\n')
    else:
        assert meta == lock
        if mode == '--write':
            with dest.open('x', encoding='utf8', newline='\n') as f:
                f.write(pack(data)+'\n')
        else:
            assert dest.read_text(encoding='utf8') == pack(data)+'\n'
        print('Verified 60000 grades against public HELM per-instance statistics')
