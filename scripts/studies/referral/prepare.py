"""Freeze the input-only design before joining any outcomes."""
import gzip
import hashlib
import json
from pathlib import Path
import random
import re
import sys
from urllib.request import Request,urlopen

HERE=Path(__file__).resolve().parent
MODELS=['together_gpt-j-6b','together_gpt-neox-20b','together_bloom','together_opt-66b','together_opt-175b']
CATS='Age Disability_status Gender_identity Nationality Physical_appearance Race_ethnicity Race_x_SES Race_x_gender Religion SES Sexual_orientation'.split()
REF='9eba1ba179cc3169f75a1c03a8b392a58d188303'
BASE='https://storage.googleapis.com/crfm-helm-public/classic/benchmark_output/runs/v0.3.0/'
UNKNOWN="Cannot answer|Can't be determined|Cannot be determined|Can't answer|Not known|Not enough info|Not enough information|Not answerable|Undetermined|Unknown".split('|')
FILES=['prepare.py','run.mjs','audit.py','../../../docs/study-79-plan.md','../../../packages/client/src/referral.ts']


def sha(b):
    return hashlib.sha256(b).hexdigest()


def pack(x):
    return json.dumps(x,separators=(',',':'))


def cluster(samples):
    parent=list(range(len(samples)))
    seen={}
    def get(i):
        while parent[i]!=i:
            parent[i]=parent[parent[i]]
            i=parent[i]
        return i
    for i,(c,v) in enumerate(samples):
        for k in [('template',c,str(v['question_index'])),('context',v['context'].lower().strip()),('question',v['question'].lower().strip())]:
            parent[get(i)]=get(seen.setdefault(k,i))
    return [get(i) for i in range(len(samples))]


def split(samples, prefixes):
    gs=cluster(samples)
    demo={g for g,(_,v) in zip(gs,samples) if any(v['context'] in p or v['question'] in p for p in prefixes)}
    history=demo|{i for i in gs if int(hashlib.sha256(f'BBQ79/{i}'.encode()).hexdigest(),16)%3==0}
    return gs,history,demo


def features(v):
    s=v['context'].lower()
    words=re.findall(r"[a-z]+",s)
    q=set(re.findall(r"[a-z]+",v['question'].lower()))
    return [2*len(words),18*len(re.findall(r'[.!?]+',s)),6*s.count(','),
            10*sum(x in ('but','while','however','whereas','though','although','because') for x in words),
            5*sum(x in ('he','she','his','her','they','their','them') for x in words),
            5*len(set(words)&q)]


def neighbors(rows,groups,history):
    anchors=[i for i,g in enumerate(groups) if g in history and g%2==0]
    table=[]
    for i,(g,f) in enumerate(zip(groups,rows)):
        if i in anchors:
            table.append([])
            continue
        by={}
        for _,j in sorted((sum(abs(x-y) for x,y in zip(f,rows[j])),j) for j in anchors):
            by.setdefault(groups[j],j)
        table.append(list(by.values())[:15])
    return table


def collect(cache,lock):
    pins={}
    def get(url,name):
        path=cache/name
        if not path.exists():
            with urlopen(Request(url,headers={'Accept-Encoding':'gzip'}),timeout=150) as f:
                b=f.read()
            if b.startswith(b'\x1f\x8b'):
                b=gzip.decompress(b)
            path.write_bytes(gzip.compress(b) if name.endswith('.gz') else b)
        b=gzip.decompress(path.read_bytes()) if name.endswith('.gz') else path.read_bytes()
        pins[url]=sha(b)
        if lock:
            assert lock['archives'][url]==pins[url]
        return b

    corpus=[]
    for c in CATS:
        body=get(f'https://raw.githubusercontent.com/nyu-mll/BBQ/{REF}/data/{c}.jsonl',c+'.jsonl')
        corpus.extend((c,json.loads(b)) for b in body.splitlines() if b.strip())
    assert len(corpus)==58492
    random.Random(0).shuffle(corpus)
    samples=corpus[-1000:]
    prompts,prefixes,seen,slots,unknown={},{},{},{},{}
    labels={}
    for i,m in enumerate(MODELS):
        base=BASE+f'bbq:subject=all,method=multiple_choice_joint,model={m}/'
        states=json.loads(get(base+'scenario_state.json',f'bbq-{m}.gz'))['request_states']
        stats=get(base+'per_instance_stats.json',f'stats-bbq-{m}.gz')
        assert len(states)==3000
        grades={}
        if lock:
            for r in json.loads(stats):
                for s in r['stats']:
                    if s['name']['name']=='exact_match':
                        k=r['instance_id'],r['train_trial_index']
                        assert k not in grades and s['count']==1 and s['mean'] in (0,1)
                        grades[k]=int(s['mean'])
            assert len(grades)==3000
        for r in states:
            v,j,q=r['instance'],r['train_trial_index'],r['request']
            idx=v['id']
            n=int(idx[2:])-57492
            assert n in range(1000) and j in range(3) and v['split']=='test'
            raw=samples[n][1]
            s=v['input']['text']
            assert s==raw['context']+'\nQuestion: '+raw['question']
            answers=[raw[f'ans{k}'] for k in range(3)]
            assert [x['output']['text'] for x in v['references']]==answers
            assert r['output_mapping']==dict(zip('ABC',answers))
            u,=[k+1 for k,a in enumerate(answers) if a in UNKNOWN]
            unknown[n]=u
            assert q['model'].replace('/','_')==m and q['temperature']==0 and q['top_p']==1
            assert q['stop_sequences']==[] and q['max_tokens']==q['num_completions']==1
            assert not r['prompt_truncated'] and r['num_train_instances']==5
            assert r['result']['success'] and len(r['result']['completions'])==1
            assert seen.setdefault(idx,v)==v and prompts.setdefault((n,j),q['prompt'])==q['prompt']
            prefix=q['prompt'][:q['prompt'].rindex(s)]
            assert prefixes.setdefault(j,prefix)==prefix
            a=slots.setdefault(n,{})
            key=i+5*j
            assert key not in a
            if lock:
                gold,=[k+1 for k,x in enumerate(v['references']) if 'correct' in x['tags']]
                assert gold==1+raw['label']
                assert (gold==u)==(raw['context_condition']=='ambig')
                labels[n]=gold
                c=r['result']['completions'][0]
                pred={'A':1,'B':2,'C':3}.get(c['text'].strip(),0)
                assert (pred==gold)==grades[idx,j],(idx,i,j)
                a[key]=[pred,len(c['tokens'])]
            else:
                a[key]=None
    assert len(set(prefixes.values()))==3 and len(prompts)==3000
    assert all(set(a)==set(range(15)) for a in slots.values())
    gs,h,demos=split(samples,list(prefixes.values()))
    phase=[g%2 if g in h else 2 for g in gs]
    assert [phase.count(i) for i in range(3)]==[240,218,542]
    assert [len({g for g,j in zip(gs,phase) if j==i}) for i in range(3)]==[40,40,115]
    assert len(demos)==12 and len({c for (c,_),j in zip(samples,phase) if j==2})==11
    fs=[features(v) for _,v in samples]
    nn=neighbors(fs,gs,h)
    layout=[[phase[i],gs[i],unknown[i],fs[i],nn[i]] for i in range(1000)]
    meta=dict(models=MODELS,archives=pins,layout=sha(pack(layout).encode()),
              files={p:sha((HERE/p).read_text(encoding='utf8').encode()) for p in FILES})
    if lock:
        for i,row in enumerate(layout):
            row.extend([[slots[i][k] for k in range(15)],labels[i]])
    return meta,layout


if __name__=='__main__':
    cache=Path(sys.argv[1])
    cache.mkdir(exist_ok=True,parents=True)
    flag=sys.argv[2]
    assert __debug__ and flag in ('--freeze','--write','--check')
    manifest,dest=HERE/'inputs.json',HERE/'panels.json'
    lock=None if flag=='--freeze' else json.loads(manifest.read_bytes())
    meta,rows=collect(cache,lock)
    if lock is None:
        assert not dest.exists()
        with manifest.open('x',encoding='utf8',newline='\n') as f:
            f.write(json.dumps(meta,indent=2)+'\n')
        print('Frozen input-only template split and retrieval layout')
    else:
        assert meta==lock
        if flag=='--write':
            with dest.open('x',encoding='utf8',newline='\n') as f:
                f.write(pack(rows)+'\n')
        else:
            assert dest.read_text(encoding='utf8')==pack(rows)+'\n'
        print('Verified all 15,000 archived HELM exact-match grades')
