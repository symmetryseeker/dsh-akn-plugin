"""Reproduce the HELM Lite LegalBench split. No case text or outputs are redistributed."""
import hashlib
import json
from pathlib import Path
import re
import string
import sys
import urllib.request

HERE=Path(__file__).resolve().parent
BASE='https://storage.googleapis.com/crfm-helm-public/lite/benchmark_output/'
INDEX='releases/v1.9.0/runs_to_run_suites.json'
TASKS=['abercrombie','corporate_lobbying','function_of_decision_section',
       'international_citizenship_questions','proa']
MODELS=json.loads((HERE.parent/'admission'/'inputs.json').read_text())['models']


def check(condition):
    if not condition:
        raise ValueError('Unexpected archive, split or grade')


def sha(buf):
    return hashlib.sha256(buf).hexdigest()


def norm(s):
    lower=s.lower().translate(str.maketrans('','',string.punctuation))
    return ' '.join(re.sub(r'\b(a|an|the)\b',' ',lower).split())


def cluster(task,docs):
    parent=list(range(len(docs)))
    seen={}
    def rep(i):
        while i!=parent[i]:
            i=parent[i]
        return i
    for i,d in enumerate(docs):
        x=d['input']['text']
        if task=='corporate_lobbying':
            keys=[x.partition('Company name:')[0].strip()]
        elif task=='international_citizenship_questions':
            keys=[re.match(r'Question: Consider the country of (.+?)\. ',x)[1]]
        elif task=='abercrombie':
            m=re.search('“(.+?)”',x)
            keys=[m[1].lower() if m else x]
        else:
            words=re.findall(r'[a-z0-9]+',x.lower())
            keys=[tuple(words[:12])]+[tuple(words[j:j+18]) for j in range(len(words)-17)]
        for key in keys:
            parent[rep(i)]=rep(seen.setdefault(key,i))
    grouped={}
    for i in range(len(docs)):
        grouped.setdefault(rep(i),[]).append(i)
    def order(ids):
        return hashlib.sha256(('aen69/'+task+'/'+','.join(docs[i]['id'] for i in ids)).encode()).hexdigest()
    groups=sorted(grouped.values(),key=order)
    n=len(groups)
    return {'fit':groups[:n//5],'gate':groups[n//5:7*n//20],'stream':groups[7*n//20:]}


def prepare(folder,lock):
    hashes={}
    def read(rel,name):
        path=folder/name
        url=BASE+rel
        if not path.exists():
            check(lock and url in lock['archives'])
            folder.mkdir(parents=True,exist_ok=True)
            with urllib.request.urlopen(url,timeout=120) as f:
                payload=f.read(18_000_000)
            check(sha(payload)==lock['archives'][url])
            with path.open('xb') as out:
                out.write(payload)
        payload=path.read_bytes()
        hashes[url]=sha(payload)
        check(not lock or hashes[url]==lock['archives'][url])
        return json.loads(payload)

    runs=read(INDEX,'runs_to_run_suites.json')
    tasks={}
    ledger={}
    for task in TASKS:
        docs=None
        columns=[]
        invalid=[]
        shots=set()
        for i,name in enumerate(MODELS):
            key='legalbench:subset='+task+',model='+name+(',stop=none' if i==1 else '')
            prefix='runs/'+runs[key]+'/'+key+'/'
            examples=read(prefix+'instances.json',f'{task}-{i}-instances.json')
            rows=read(prefix+'display_predictions.json',f'{task}-{i}-display_predictions.json')
            if docs is None:
                docs=examples
                options=sorted({norm(x['references'][0]['output']['text']) for x in docs})
                check('' not in options and len(set(x['id'] for x in docs))==len(docs))
            check(docs==examples and len(rows)==len(docs))
            votes=[]
            for doc,row in zip(docs,rows):
                check(row['instance_id']==doc['id'] and row['train_trial_index']==0)
                check(len(doc['references'])==1)
                code=norm(row['predicted_text'])
                target=norm(doc['references'][0]['output']['text'])
                check(int(code==target)==row['stats']['quasi_exact_match'])
                votes.append(options.index(code) if code in options else -1)
                shots.add(int(row['stats']['num_train_instances']))
            invalid.append(votes.count(-1))
            columns.append(votes)
        groups=cluster(task,docs)
        tasks[task]=dict(options=len(options),invalid=invalid,shots=sorted(shots),
            order=sha(json.dumps(groups).encode()),
            sizes={k:list(map(len,blocks)) for k,blocks in groups.items()})
        if lock is not None:
            def encode(i):
                votes=[col[i] for col in columns]
                proposals=list(dict.fromkeys(v for v in votes if v>=0))
                correct=options.index(norm(docs[i]['references'][0]['output']['text']))
                return [[proposals.index(v) if v>=0 else -1 for v in votes],
                        proposals.index(correct) if correct in proposals else -2]
            ledger[task]={k:[[encode(i) for i in group] for group in groups[k]] for k in groups}
    paths=['prepare.py','run.mjs','../admission/inputs.json','../../../docs/study-69-plan.md',
           '../../../packages/client/src/weighted-review.ts','../../../packages/client/src/delayed-admission.ts']
    return dict(models=MODELS,archives=hashes,tasks=tasks,files={
        p:sha((HERE/p).read_text(encoding='utf8').encode()) for p in paths}),ledger


def main(folder,mode):
    manifest=HERE/'inputs.json'
    lock=None if mode=='--freeze' else json.loads(manifest.read_text())
    meta,ledger=prepare(folder,lock)
    check([v['options'] for v in meta['tasks'].values()]==[5,2,7,2,2])
    if not lock:
        with manifest.open('x',encoding='ascii') as f:
            f.write(json.dumps(meta,indent=2)+'\n')
    else:
        check(meta==lock)
        path=HERE/'panels.json'
        if mode=='--write':
            with path.open('x',encoding='ascii') as f:
                f.write(json.dumps(ledger,separators=(',',':'))+'\n')
        else:
            check(mode=='--check' and json.loads(path.read_text())==ledger)
    print('Verified five tasks, five models, identical instance files and archived quasi-exact grades.')


if __name__=='__main__':
    main(Path(sys.argv[1]),sys.argv[2] if len(sys.argv)>2 else '--check')
