"""Align public HELM Lite NQ views and split by question or supplied context."""
import hashlib
import json
import math
from pathlib import Path
import re
import sys
import urllib.request

HERE=Path(__file__).resolve().parent
BASE='https://storage.googleapis.com/crfm-helm-public/lite/benchmark_output/'
INDEX='releases/v1.9.0/runs_to_run_suites.json'
MODELS=json.loads((HERE.parent/'admission'/'inputs.json').read_text())['models']
VIEWS=('closedbook','openbook_longans')


def check(ok):
    if not ok:
        raise ValueError('NQ panel or split mismatch')


def sha(b):
    return hashlib.sha256(b).hexdigest()


def split(closed,opened):
    seen={}
    parent=list(range(len(closed)))
    def rep(i):
        while parent[i]!=i:
            i=parent[i]
        return i
    for i,(a,b) in enumerate(zip(closed,opened)):
        question=a['input']['text']
        full=b['input']['text']
        check(question and full.endswith(question))
        doc=full[:-len(question)]
        def normalize(s):
            return ' '.join(re.findall(r'\w+',s.lower()))
        for key in [('q',normalize(question)),('p',normalize(doc))]:
            parent[rep(i)]=rep(seen.setdefault(key,i))
    groups={}
    for i in range(len(closed)):
        groups.setdefault(rep(i),[]).append(i)
    order=lambda g:hashlib.sha256(('aen70/'+','.join(closed[i]['id'] for i in g)).encode()).hexdigest()
    result={'direct':{},'other':{}}
    for key,blocks in result.items():
        def band(g):
            q=closed[g[0]]['input']['text'].lower()
            return 'direct' if re.match(r'^(who|when|where|how many|how much)\b',q) else 'other'
        current=sorted([g for g in groups.values() if band(g)==key],key=order)
        n=len(current)
        blocks.update(fit=current[:n//5],gate=current[n//5:3*n//10],stream=current[3*n//10:])
    return result


def prepare(folder,lock):
    hashes={}
    def read(rel,name):
        url=BASE+rel
        path=folder/name
        if not path.exists():
            check(lock and url in lock['archives'])
            folder.mkdir(parents=True,exist_ok=True)
            with urllib.request.urlopen(url,timeout=120) as f:
                buf=f.read(22_000_000)
            check(sha(buf)==lock['archives'][url])
            with path.open('xb') as out:
                out.write(buf)
        buf=path.read_bytes()
        hashes[url]=sha(buf)
        check(not lock or hashes[url]==lock['archives'][url])
        return json.loads(buf)

    suites=read(INDEX,'runs_to_run_suites.json')
    docs,columns,empty={},{},{}
    for mode in VIEWS:
        columns[mode]=[]
        empty[mode]=[]
        for i,model in enumerate(MODELS):
            key=f'natural_qa:mode={mode},model={model}'
            prefix=f'runs/{suites[key]}/{key}/'
            examples=read(prefix+'instances.json',f'{mode}-{i}-instances.json')
            rows=read(prefix+'display_predictions.json',f'{mode}-{i}-display_predictions.json')
            check(len(examples)==len(rows)==1000 and examples==docs.setdefault(mode,examples))
            for question,answer in zip(examples,rows):
                check(question['id']==answer['instance_id'] and answer['train_trial_index']==0)
                score=answer['stats']['f1_score']
                check(math.isfinite(score) and 0<=score<=1)
                check(answer['predicted_text'].strip() or score==0)
            empty[mode].append(sum(not r['predicted_text'].strip() for r in rows))
            columns[mode].append(rows)
    closed,opened=[docs[k] for k in VIEWS]
    check(len({x['id'] for x in closed})==1000)
    for a,b in zip(closed,opened):
        check(a['id']==b['id'] and a['references']==b['references'])
    groups=split(closed,opened)
    files=['prepare.py','run.mjs','../admission/inputs.json','../../../docs/study-70-plan.md',
           '../../../packages/client/src/probe-frontier.ts']
    meta=dict(models=MODELS,archives=hashes,empty=empty,
        files={p:sha((HERE/p).read_text(encoding='utf8').encode()) for p in files},bands={
            band:dict(order=sha(json.dumps(sets).encode()),sizes={
                name:list(map(len,blocks)) for name,blocks in sets.items()})
            for band,sets in groups.items()})
    if not lock:
        return meta,None
    check(lock==meta)

    def encode(i):
        # One millionth of archived F1, plus a separate empty-string mask.
        out=[]
        for view in VIEWS:
            rows=[col[i] for col in columns[view]]
            scores=[math.floor(r['stats']['f1_score']*1_000_000+0.5) for r in rows]
            mask=sum((1<<j) for j,r in enumerate(rows) if not r['predicted_text'].strip())
            out.append([scores,mask])
        return out
    return meta,{b:{k:[[encode(i) for i in g] for g in blocks] for k,blocks in s.items()}
                 for b,s in groups.items()}


if __name__=='__main__':
    mode=sys.argv[2] if len(sys.argv)>2 else '--check'
    path=HERE/'inputs.json'
    frozen=None if mode=='--freeze' else json.loads(path.read_text())
    meta,ledger=prepare(Path(sys.argv[1]),frozen)
    if not frozen:
        with path.open('x',encoding='ascii') as f:
            f.write(json.dumps(meta,indent=2)+'\n')
    else:
        out=HERE/'panels.json'
        if mode=='--write':
            with out.open('x',encoding='ascii') as f:
                f.write(json.dumps(ledger,separators=(',',':'))+'\n')
        else:
            check(mode=='--check' and json.loads(out.read_text())==ledger)
    print('Aligned 1,000 questions and references for both views of all five models.')
