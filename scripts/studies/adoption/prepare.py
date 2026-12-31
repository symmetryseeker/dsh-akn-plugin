"""Lock HELM Classic QuAC inputs and produce anonymous, article-grouped records."""
from collections import defaultdict
import hashlib
import json
import math
from pathlib import Path
import re
import sys
from urllib.request import urlopen

HERE = Path(__file__).resolve().parent
BASE = 'https://storage.googleapis.com/crfm-helm-public/classic/benchmark_output/'
INDEX = BASE+'releases/v0.4.0/runs_to_run_suites.json'
MODELS = ['meta_llama-2-7b','lmsys_vicuna-7b-v1.3','tiiuae_falcon-7b-instruct',
          'eleutherai_pythia-6.9b','together_gpt-j-6b']
UNKNOWN = {'cannotanswer','cannot answer','not enough information','do not know'}


def sha(data):
    return hashlib.sha256(data).hexdigest()


def norm(text):
    return ' '.join(re.findall(r'\w+', text.lower()))


def check(ok):
    if not ok:
        raise ValueError('Unexpected archive, view, partition, or evidence')


def view(row):
    return (row.get('perturbation') or {}).get('name','raw')


def section(row):
    passage, rest = row['input']['text'].split('Passage: ',1)[1].split('\n\nQuestion: ',1)
    previous = [norm(line[8:]) for line in rest.splitlines() if line.startswith('Answer: ')]
    return norm(passage), previous


def prepare(cache, lock):
    archives = {}
    def read(url,name):
        path = cache/name
        if not path.exists():
            check(lock and url in lock['archives'])
            cache.mkdir(parents=True,exist_ok=True)
            with urlopen(url,timeout=150) as response:
                data = response.read(25000000)
            check(sha(data)==lock['archives'][url])
            with path.open('xb') as out:
                out.write(data)
        content = path.read_bytes()
        archives[url] = sha(content)
        check(not lock or lock['archives'][url]==archives[url])
        return content

    index = json.loads(read(INDEX,'runs_to_run_suites.json'))
    predictions, shots = [], []
    digest = None
    for i,model in enumerate(MODELS):
        task = f'quac:model={model},data_augmentation=canonical'
        url = BASE+'runs/'+index[task]+'/'+task+'/'
        buf = read(url+'instances.json',f'quac{i}-instances.json')
        if digest is None:
            digest, docs = sha(buf), json.loads(buf)
        check(sha(buf)==digest)
        pred = json.loads(read(url+'display_predictions.json',f'quac{i}-display_predictions.json'))
        chosen = [r for r in pred if r['train_trial_index']==0]
        check(len(chosen)==len(docs)==4321)
        for item, response in zip(docs,chosen,strict=True):
            check(item['id']==response['instance_id'] and view(item)==view(response))
            check(item['split']=='valid' and isinstance(response['predicted_text'],str))
            check('f1_score' in response['stats'])
        shots.append(sorted({r['stats']['num_train_instances'] for r in chosen if view(r)=='raw'}))
        predictions.append(chosen)

    by_view = {k:[i for i,x in enumerate(docs) if view(x)==k] for k in ['raw','dialect']}
    raw, dialect = by_view.values()
    check(len(raw)==len(dialect)==len({docs[i]['id'] for i in raw})==1000)
    check(all(docs[i]['id']==docs[j]['id'] for i,j in zip(raw,dialect)))
    groups = defaultdict(list)
    backgrounds = {}
    for i,j in zip(raw,dialect):
        text = docs[i]['input']['text']
        title = norm(text.splitlines()[0])
        background = norm(text.split('Background: ')[1].split('\n\nSection: ')[0])
        check(backgrounds.setdefault(background,title)==title)
        check(all(section(docs[t])[0] for t in (i,j)))
        groups[title].append((i,j))
    order = sorted(groups,key=lambda s:sha(('aen73/'+s).encode()))
    blocks = [groups[t] for t in order]
    parts = dict(rank=blocks[:144],cal=blocks[144:324],test=blocks[324:])
    sizes = {k:list(map(len,g)) for k,g in parts.items()}
    check([(len(v),sum(v)) for v in sizes.values()]==[(144,192),(180,256),(397,552)])
    files = ['prepare.py','run.mjs','../../../packages/client/src/answer-adoption.ts',
             '../../../packages/client/src/token-review.ts','../../../docs/study-73-plan.md']
    manifest = dict(models=MODELS,archives=archives,shots=shots,sizes=sizes,
                    order=sha(json.dumps(parts).encode()),
                    files={name:sha((HERE/name).read_text(encoding='utf8').encode()) for name in files})
    if not lock:
        return manifest,None
    check(manifest==lock)

    def grades(t):
        results = [p[t]['stats']['f1_score'] for p in predictions]
        check(all(math.isfinite(x) and 0<=x<=1 for x in results))
        return [math.floor(x*1000000+.5) for x in results]

    def encode(t):
        passage, previous = section(docs[t])
        available = set(passage.split())
        vocab = {}
        answers, lengths = [], []
        for p in predictions:
            original = p[t]['predicted_text']
            text = norm(original)
            words = text.split()
            tokens = [vocab.setdefault(w,len(vocab)) for w in words]
            span = bool(text) and ' '+text+' ' in ' '+passage+' '
            echo = bool(text) and text in previous
            answers.append(dict(words=tokens,span=span,echo=echo,unknown=text in UNKNOWN,
                                supported=len(set(words)&available)))
            lengths.append(len(original.encode()))
        return [answers,grades(t),lengths]

    return manifest, dict(rank=[[grades(i) for i,_ in g] for g in parts['rank']],
                          cal=[[encode(i) for i,_ in g] for g in parts['cal']],
                          raw=[[encode(i) for i,_ in g] for g in parts['test']],
                          dialect=[[encode(j) for _,j in g] for g in parts['test']])


if __name__=='__main__':
    target = HERE/'inputs.json'
    mode = sys.argv[2]
    lock = None if mode=='--freeze' else json.loads(target.read_text())
    meta,data = prepare(Path(sys.argv[1]),lock)
    if lock is None:
        with target.open('x',encoding='ascii') as f:
            f.write(json.dumps(meta,indent=2)+'\n')
    elif mode=='--write':
        with (HERE/'panels.json').open('x',encoding='ascii') as f:
            f.write(json.dumps(data,separators=(',',':'))+'\n')
    else:
        check(mode=='--check' and data==json.loads((HERE/'panels.json').read_text()))
    print('Verified five archives and 721 QuAC title groups, with one paired stress view.')
