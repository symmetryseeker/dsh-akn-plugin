"""Verify public NarrativeQA alignment before computing anonymous panels."""
from collections import defaultdict
import hashlib
import json
import math
from pathlib import Path
import re
import sys
from urllib.request import urlopen

HERE = Path(__file__).resolve().parent
BASE = 'https://storage.googleapis.com/crfm-helm-public/lite/benchmark_output/'
INDEX = BASE+'releases/v1.9.0/runs_to_run_suites.json'
MODELS = json.loads((HERE.parent/'horizon/inputs.json').read_text())['models']


def sha(buf):
    return hashlib.sha256(buf).hexdigest()


def words(s):
    return re.findall(r'\w+', s.lower())


def require(value):
    if not value:
        raise ValueError('NarrativeQA archive or alignment mismatch')


def prepare(cache, lock):
    archives = {}
    def read(url, name):
        path = cache/name
        if not path.exists():
            require(lock and url in lock['archives'])
            with urlopen(url, timeout=120) as f:
                data = f.read(5_000_000)
            require(sha(data) == lock['archives'][url])
            cache.mkdir(exist_ok=True, parents=True)
            with path.open('xb') as out:
                out.write(data)
        buf = path.read_bytes()
        archives[url] = sha(buf)
        require(not lock or archives[url] == lock['archives'][url])
        return json.loads(buf)

    suite = read(INDEX, 'runs_to_run_suites.json')
    rows, models = None, []
    for i, model in enumerate(MODELS):
        task = 'narrative_qa:model='+model
        url = BASE+'runs/'+suite[task]+'/'+task+'/'
        docs, responses = [read(url+name+'.json', f'{i}-{name}.json')
                           for name in ['instances','display_predictions']]
        require(len(docs) == len(responses) == 470 and (rows is None or docs == rows))
        rows = docs
        for r, p in zip(rows, responses, strict=True):
            require(p['instance_id'] == r['id'] and p['train_trial_index'] == 0)
            require(p['stats']['num_train_instances'] == 5 and isinstance(p['predicted_text'], str))
            require(len(r['references']) == 2 and len(set(words(p['predicted_text']))) <= 4096)
        models.append(responses)
    require(len({r['id'] for r in rows}) == 470)
    summaries = set()
    phases = {'valid':defaultdict(list), 'test':defaultdict(list)}
    for i, row in enumerate(rows):
        summary, question = row['input']['text'].split('Question: ')
        summaries.add(tuple(words(summary)))
        phases[row['split']][tuple(words(question))].append(i)
    require(len(summaries) == 470 and not set(phases['valid']).intersection(phases['test']))
    groups = {part:list(v.values()) for part,v in phases.items()}
    require([(len(v),sum(map(len,v))) for v in groups.values()] == [(115,115),(354,355)])
    files = ['prepare.py','run.mjs','../horizon/inputs.json','../../../docs/study-72-plan.md',
             '../../../packages/client/src/token-review.ts']
    manifest = dict(models=MODELS, archives=archives, order=sha(json.dumps(groups).encode()),
                    sizes={p:list(map(len,v)) for p,v in groups.items()},
                    files={f:sha((HERE/f).read_text(encoding='utf8').encode()) for f in files})
    if not lock:
        return manifest, None
    require(lock == manifest)
    def panel(i):
        vocab = {}
        tokens, grades, lengths = [], [], []
        for responses in models:
            response = responses[i]
            text = response['predicted_text']
            score = response['stats']['f1_score']
            require(math.isfinite(score) and 0 <= score <= 1)
            grades.append(math.floor(score*1e6+.5))
            lengths.append(len(text.encode()))
            tokens.append(sorted({vocab.setdefault(w,len(vocab)) for w in words(text)}))
        require(len(vocab) <= 65536)
        return [tokens, grades, lengths]
    return manifest, {p:[[panel(i) for i in g] for g in v] for p,v in groups.items()}


if __name__ == '__main__':
    target = HERE/'inputs.json'
    mode = sys.argv[2]
    lock = None if mode == '--freeze' else json.loads(target.read_text())
    manifest, data = prepare(Path(sys.argv[1]), lock)
    if lock is None:
        with target.open('x', encoding='ascii') as f:
            f.write(json.dumps(manifest, indent=2)+'\n')
    elif mode == '--write':
        with (HERE/'panels.json').open('x', encoding='ascii') as f:
            f.write(json.dumps(data, separators=(',',':'))+'\n')
    else:
        require(mode == '--check' and json.loads((HERE/'panels.json').read_text()) == data)
    print('Aligned 470 unique summaries and 469 question groups across five models.')
