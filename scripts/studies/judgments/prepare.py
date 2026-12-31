"""Verify public MMLU-Pro caches. No answers or predictions are compared in the roster step."""
import hashlib
import json
import random
import re
import sys
import unicodedata
import urllib.request
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
REV = 'f418b116db00b065c2aea046518d8fcf74d39872'
REMOTE = f'https://raw.githubusercontent.com/TIGER-AI-Lab/MMLU-Pro/{REV}/eval_results'
MODELS = ['Meta-Llama-3_1-8B-Instruct', 'Qwen1.5-7B-Chat', 'Mistral-7B-Instruct-v0.2',
          'Phi-3-mini-4k-instruct', 'Yi-6b-Chat']


def check(ok, msg):
    if not ok:
        raise ValueError(msg)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def compact(x):
    return json.dumps(x, separators=(',', ':'), ensure_ascii=True, sort_keys=True)


def digest(x):
    return sha(compact(x).encode())


def dump(path, value):
    with path.open('x', encoding='ascii') as out:
        out.write(json.dumps(value, indent=2, sort_keys=True) + '\n')


def get_archive(folder, model, expected):
    path = folder / (model + '.zip')
    if not path.exists():
        check(expected, 'unregistered download')
        folder.mkdir(parents=True, exist_ok=True)
        url = f'{REMOTE}/model_outputs_{model}_5shots.zip'
        with urllib.request.urlopen(url, timeout=90) as r:
            data = r.read(8_000_000)
        check(sha(data) == expected, 'unexpected upstream bytes')
        path.write_bytes(data)
    file_hash = sha(path.read_bytes())
    check(not expected or file_hash == expected, 'archive mismatch')
    with zipfile.ZipFile(path) as z:
        files = [f for f in z.infolist() if f.filename.endswith('.json') and '__MACOSX' not in f.filename]
        check(len(files) == 1 and files[0].file_size < 100_000_000, 'unexpected zip')
        rows = json.loads(z.read(files[0]))
    lookup = {r['question_id']: r for r in rows}
    check(len(lookup) == len(rows) == 12032, 'non-unique IDs')
    return file_hash, lookup


def roster(folder, pinned):
    inputs, banks = {}, []
    for model in MODELS:
        inputs[model], table = get_archive(folder, model, pinned.get(model))
        banks.append(table)
    keys = set(banks[0])
    check(all(keys == set(m) for m in banks), 'different task IDs')
    rejects = Counter()
    groups = defaultdict(list)
    metadata = {}
    for key in sorted(keys):
        items = [m[key] for m in banks]
        r = items[0]
        if any(any(row[k] != r[k] for k in ('question', 'options', 'answer', 'answer_index', 'src', 'category'))
               for row in items[1:]):
            rejects['version'] += 1
            continue
        if r['answer'] != chr(65+r['answer_index']) or not 0 <= r['answer_index'] < len(r['options']):
            rejects['invalid_key'] += 1
            continue
        stem = ' '.join(unicodedata.normalize('NFKC', r['question']).casefold().split())
        groups[digest(stem)].append(key)
        metadata[key] = (r['src'], len(r['options']))
    train, test = [], defaultdict(list)
    for ids in groups.values():
        if len(ids) != 1:
            rejects['repeated_stem'] += len(ids)
            continue
        key = ids[0]
        src, _ = metadata[key]
        if src.startswith('ori_mmlu-'):
            train.append(key)
        else:
            check(src.split('-')[0] in ('theoremQA', 'stemez', 'scibench'), 'unexpected source')
            test[src].append(key)
    seeds = json.loads((HERE/'schedules.json').read_text())
    check(len(seeds) == len(set(seeds)) == len(test) == 35, 'source count')
    streams = {}
    for src, seed in zip(sorted(test), seeds):
        keys = sorted(test[src])
        random.Random(int(seed, 16)).shuffle(keys)
        streams[src] = keys
    counts = {src: len(ids) for src, ids in streams.items()}
    manifest = dict(revision=REV, models=MODELS, archives=inputs, train=len(train), train_order=digest(train),
                    test=sum(counts.values()), counts=counts, order=digest(streams), excluded=dict(rejects))
    return manifest, banks, train, streams


# Same three extraction levels as the upstream local evaluator. Never execute any text.
def parse(text, k, key, m):
    first = re.search(r'answer is \(?([A-J])\)?', text)
    second = None if first else re.search(r'.*[aA]nswer:\s*([A-J])', text)
    matches = [first, second]
    if not (first or second):
        matches = list(re.finditer(r'\b([A-J])\b', text))[-1:]
    valid = [x for x in matches if x]
    if valid:
        pos = ord(valid[0].group(1))-65
        if pos < k:
            return pos, int(bool(first)), False
    # Deterministic, per-model fallback from valid options. No gold or other models used.
    return int(digest(['guess62', key, m]), 16) % k, 0, True


def strip(banks, key):
    k = len(banks[0][key]['options'])
    answers = [parse(m[key]['generated_text'], k, key, i) for i, m in enumerate(banks)]
    # Encode partitions only. Neither question, ID, options nor raw answer letters are exported.
    order = list(dict.fromkeys(a[0] for a in answers))
    choices = [order.index(a[0]) for a in answers]
    strong = sum(b << i for i, (_, b, _) in enumerate(answers))
    guesses = sum(int(g) << i for i, (_, _, g) in enumerate(answers))
    gold = banks[0][key]['answer_index']
    return [k, choices, strong, guesses, order.index(gold) if gold in order else -1]


def main():
    folder = Path(sys.argv[1])
    mode = sys.argv[2] if len(sys.argv) > 2 else '--check'
    target = HERE/'inputs.json'
    lock = None if mode == '--freeze' else json.loads(target.read_text())
    meta, banks, train, test = roster(folder, {} if lock is None else lock['data']['archives'])
    if lock is None:
        files = ['prepare.py', 'schedules.json', 'run.mjs', '../../../packages/client/src/judgment-review.ts']
        hashes = {f: sha((HERE/f).read_text(encoding='utf8').encode()) for f in files}
        dump(target, dict(data=meta, files=hashes))
        print(meta['train'], meta['test'], meta['excluded'])
        return
    check(meta == lock['data'], 'changed registration')
    data = {'calibration': [strip(banks, k) for k in train],
            'heldout': {src: [strip(banks,k) for k in keys] for src,keys in test.items()}}
    body = compact(data)+'\n'
    path = HERE/'partitions.json'
    if mode == '--write':
        with path.open('x', encoding='ascii', newline='\n') as out:
            out.write(body)
    else:
        check(mode == '--check' and path.read_text() == body, 'different ledger')
    print('Partitions verified', sha(body.encode()))


if __name__ == '__main__':
    main()
