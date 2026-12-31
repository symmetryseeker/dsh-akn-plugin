"""Extract anonymous option identities from Stanford HELM Lite without redistributing questions."""
import hashlib
import json
import re
import sys
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
BASE = 'https://storage.googleapis.com/crfm-helm-public/lite/benchmark_output/'
INDEX = 'releases/v1.9.0/runs_to_run_suites.json'
MODELS = ["meta_llama-3.1-8b-instruct-turbo","qwen_qwen2.5-7b-instruct-turbo","mistralai_mistral-7b-instruct-v0.3","google_gemma-2-9b-it","microsoft_phi-3-small-8k-instruct"]


def check(condition):
    if not condition:
        raise ValueError('HELM registration mismatch')


def sha(b):
    return hashlib.sha256(b).hexdigest()


def clusters(items):
    parent = list(range(len(items)))

    def rep(i):
        while i != parent[i]:
            i = parent[i]
        return i

    seen = {}
    for i,r in enumerate(items):
        words = re.findall(r'[a-z0-9]+',r['input']['text'].lower())
        spans = [('prefix',tuple(words[:12]))]
        spans.extend(('phrase',tuple(words[j:j+18])) for j in range(len(words)-17))
        for span in spans:
            other = rep(seen.setdefault(span,i))
            parent[rep(i)] = other
    grouped = {}
    for i in range(len(items)):
        grouped.setdefault(rep(i),[]).append(i)
    splits = {'fit':[], 'gate':[], 'test':[]}
    for ids in grouped.values():
        h = sha(('aen68:'+','.join(items[i]['id'] for i in ids)).encode())
        part = int(h,16)%5
        splits[['fit','gate','test','test','test'][part]].append(ids)
    return splits


def align(folder, lock):
    hashes = {}

    def read(rel,cache):
        url = BASE+rel
        path = folder/cache
        if not path.exists():
            check(lock and url in lock['archives'])
            folder.mkdir(parents=True,exist_ok=True)
            with urllib.request.urlopen(url,timeout=90) as f:
                buf = f.read(3_000_000)
            check(sha(buf)==lock['archives'][url])
            with path.open('xb') as out:
                out.write(buf)
        data = path.read_bytes()
        hashes[url] = sha(data)
        check(not lock or lock['archives'][url]==hashes[url])
        return json.loads(data)

    index = read(INDEX,'lite_benchmark_output_releases_v1.9.0_runs_to_run_suites.json')
    records, invalid, deviations = [], [], []
    items = None
    for m,model in enumerate(MODELS):
        key = 'med_qa:model='+model
        prefix = f'runs/{index[key]}/{key}/'
        examples = read(prefix+'instances.json',f'{m}-instances.json')
        rows = read(prefix+'display_predictions.json',f'{m}-display_predictions.json')
        if items is None:
            items = examples
        check(items==examples and len(rows)==len(items)==1000)
        for doc,r in zip(items,rows):
            refs = doc['references']
            check(len(refs)==4 and sum('correct' in ref['tags'] for ref in refs)==1)
            check(doc['id']==r['instance_id'] and r['train_trial_index']==0)
            check(r['stats']['num_train_instances']==5)
            grade = r['stats']['quasi_exact_match']
            check(grade in (0,1))
            code = r['predicted_text'].strip()
            if code not in list('ABCD'):
                check(not r.get('mapped_output') and grade==0)
                invalid.append((m,doc['id']))
                continue
            ref = refs[ord(code)-65]
            check(r['mapped_output']==ref['output']['text'])
            if int('correct' in ref['tags'])!=grade:
                deviations.append((m,doc['id']))
        records.append(rows)
    check(len(invalid)==3 and deviations==[(4,'id10954')])
    check(len(set(r['id'] for r in items))==1000)
    groups = clusters(items)
    files = ['prepare.py','run.mjs','../../../docs/study-68-plan.md',
             '../../../packages/client/src/receiver-admission.ts','../../../packages/client/src/weighted-review.ts']
    manifest = dict(models=MODELS, archives=hashes, invalid=len(invalid), mismatches=len(deviations),
                    splits={key:dict(order=sha(json.dumps(v).encode()),sizes=list(map(len,v)))
                            for key,v in groups.items()},
                    files={name:sha((HERE/name).read_text(encoding='utf8').encode()) for name in files})
    return manifest,items,records,groups


def encode(doc,rows):
    mapping,grades = {},{}
    answers = []
    for row in rows:
        code = row['predicted_text'].strip()
        if code in list('ABCD'):
            value = mapping.setdefault(code,len(mapping))
            grade = int(row['stats']['quasi_exact_match'])
            check(grades.setdefault(value,grade)==grade)
            answers.append(value)
        else:
            answers.append(-1)
    check(sum(grades.values())<=1)
    key = next('ABCD'[j] for j,x in enumerate(doc['references']) if 'correct' in x['tags'])
    return [answers, mapping.get(key,-2), next((v for v,g in grades.items() if g),-2)]


def main(folder, mode):
    path = HERE/'inputs.json'
    lock = None if mode=='--freeze' else json.loads(path.read_text())
    meta,items,records,groups = align(folder,lock)
    print('Partition clusters and items',[(k,len(v),sum(map(len,v))) for k,v in groups.items()])
    if lock is None:
        with path.open('x',encoding='ascii') as f:
            f.write(json.dumps(meta,indent=2)+'\n')
        return
    check(lock==meta)
    rows = [encode(doc,panel) for doc,panel in zip(items,zip(*records))]
    data = {s:[[rows[i] for i in cluster] for cluster in blocks] for s,blocks in groups.items()}
    ledger = HERE/'panels.json'
    if mode=='--write':
        with ledger.open('x',encoding='ascii') as f:
            f.write(json.dumps(data,separators=(',',':'))+'\n')
    else:
        check(mode=='--check' and json.loads(ledger.read_text())==data)


if __name__=='__main__':
    main(Path(sys.argv[1]),sys.argv[2] if len(sys.argv)>2 else '--check')
