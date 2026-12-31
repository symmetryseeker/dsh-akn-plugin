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
TASKS = {
    'abt': 'entity_matching:dataset=Abt_Buy',
    'beer': 'entity_matching:dataset=Beer',
    'itunes': 'entity_matching:dataset=Dirty_iTunes_Amazon',
    'buy': 'entity_data_imputation:dataset=Buy',
    'rest': 'entity_data_imputation:dataset=Restaurant',
}
FILES = ['prepare.py', 'run.mjs', 'audit.py', '../../../docs/study-78-plan.md',
         '../../../packages/client/src/dissent.ts', '../../../packages/client/src/neighbor.ts']
import re

def words(s):
    return re.findall(r'[a-z0-9]+',s.lower())

def sides(t,s):
    if t in ('buy','rest'):
        return [s]
    a,b = s.removeprefix('Product A is ').removesuffix('. Are A and B the same?').split('. Product B is ')
    return [a,b]

def group(rows):
    parent, keys = list(range(len(rows))), {}
    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    for i,(t,idx,split,s) in enumerate(rows):
        for side in sides(t,s):
            if t in ('abt','buy'):
                key = 'product',tuple(words(side.split('. description:')[0]))
            elif t=='rest':
                key = t,tuple(words(side.split('. addr:')[0]))
            else:
                key = t,tuple(words(side))
            j=keys.setdefault(key,i)
            parent[find(i)]=find(j)
    return [find(i) for i in range(len(rows))]


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def pack(x):
    return json.dumps(x, separators=(',', ':'))


def get(cache, mode, i, stats, pins, lock):
    name = f'{TASKS[mode]},model={MODELS[i]}'
    url = BASE+name+('/per_instance_stats.json' if stats else '/scenario_state.json')
    file = cache/(('stats-' if stats else '') + mode + f'-{MODELS[i]}.gz')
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



def overlap(x, y):
    return 1000*len(x & y)//max(1,len(x | y))


def features(t, s):
    if t=='buy':
        title=words(s.split('. description:')[0])[1:]
        return title[:1], set(title), set(words(s))
    if t=='rest':
        phone=s.split('. phone: ')[1].split('. type:')[0]
        area=''.join(re.findall(r'[0-9]',phone))[:3]
        return area, set(words(s.split('. addr: ')[1].split('. phone:')[0]))
    a,b=[words(side) for side in sides(t,s)]
    sep={'abt':'. description:', 'beer':'. Brew_Factory_Name:', 'itunes':'. Artist_Name:'}[t]
    x,y=[set(words(side.split(sep)[0])[1:]) for side in sides(t,s)]
    def tri(tokens):
        line=' '.join(tokens)
        return {line[i:i+3] for i in range(len(line)-2)}
    def codes(tokens):
        return {w for w in tokens if any(c.isdigit() for c in w)}
    return (overlap(x,y), overlap(set(a),set(b)), overlap(tri(a),tri(b)),
            overlap(codes(a),codes(b)), 1000*len(x & y)//max(1,min(len(x),len(y))))


def distance(t, a, b):
    if t=='buy':
        return 4000-2000*int(a[0]==b[0])-overlap(a[1],b[1])-overlap(a[2],b[2])
    if t=='rest':
        return 3000-2000*int(bool(a[0]) and a[0]==b[0])-overlap(a[1],b[1])
    return sum(abs(x-y) for x,y in zip(a,b))


def collect(cache, lock):
    pins, allrows, cells, refs = {}, [], [], []
    for t in TASKS:
        inputs, prompts, slots, demos = {}, {}, {}, set()
        for i in range(10):
            rows = get(cache,t,i,False,pins,lock)['request_states']
            scores = grades(get(cache,t,i,True,pins,lock))
            if lock:
                assert len(scores)==len(rows)
            for r in rows:
                v, j, q = r['instance'], r['train_trial_index'], r['request']
                idx, text = v['id'], v['input']['text']
                assert j in range(1 if i<5 else 3)
                assert q['model'].replace('/', '_')==MODELS[i]
                assert q['temperature']==0 and q['top_p']==1 and q['stop_sequences']==['\n']
                assert q['num_completions']==1 and q['max_tokens']==5
                assert r['num_train_instances']==5 and not r['prompt_truncated']
                assert r['result']['success'] and len(r['result']['completions'])==1
                assert inputs.setdefault(idx,v)==v and prompts.setdefault((idx,j),q['prompt'])==q['prompt']
                demos.add(q['prompt'][:q['prompt'].rindex(text)])
                panel=slots.setdefault(idx,{})
                k=i+5*j
                assert k not in panel
                if lock:
                    assert len(v['references'])==1
                    gold=v['references'][0]['output']['text'].strip()
                    c=r['result']['completions'][0]
                    pred=c['text'].strip()
                    assert scores[idx,j]==int(bool(pred) and pred==gold), (t,i,idx,j)
                    panel[k]=(pred,scores[idx,j],len(c['tokens']))
                else:
                    panel[k]=None
        assert len(demos)==3
        for idx,v in sorted(inputs.items()):
            text=v['input']['text']
            assert not any(text in p for p in demos)
            assert set(slots[idx])==set(range(20))
            assert v['split'] in ('valid','test')
            allrows.append((t,idx,v['split'],text))
            cells.append([slots[idx][k] for k in range(20)])
            if lock:
                gold=v['references'][0]['output']['text'].strip()
                assert gold and (t in ('buy','rest') or gold in ('Yes','No'))
                refs.append(gold)
    groups=group(allrows)
    tests=[i for i,r in enumerate(allrows) if r[2]=='test']
    testgroups={groups[i] for i in tests}
    valid=[i for i,g in enumerate(groups) if g not in testgroups]
    assert (len(allrows),len(tests),len(testgroups),len(valid))==(1824,844,405,450)
    feats=[features(t,s) for t,_,_,s in allrows]
    data={'valid':[],'test':[]}
    if lock:
        for i in valid:
            data['valid'].append([allrows[i][0],groups[i],[c[1] for c in cells[i][:10]]])
    layout=[]
    for i in tests:
        t=allrows[i][0]
        ranked=sorted((distance(t,feats[i],feats[j]),k) for k,j in enumerate(valid) if allrows[j][0]==t)
        distinct={}
        for _,k in ranked:
            distinct.setdefault(groups[valid[k]],k)
        ids=list(distinct.values())[:7]
        assert len(ids)==7
        layout.append([t,groups[i],ids])
        if lock:
            # Row-local codes preserve equality without exposing any field values.
            names={'':0,'Yes':1,'No':2}
            def code(value):
                return names.setdefault(value,len(names))
            choices=[[code(x),h,n] for x,h,n in cells[i]]
            neighbors=[[k,code(refs[valid[k]])] for k in ids]
            data['test'].append([t,groups[i],neighbors,choices,code(refs[i])])
    meta=dict(models=MODELS,tasks=TASKS,archives=pins,
              layout=sha(pack(layout).encode()), files={
                  p:sha((HERE/p).read_text(encoding='utf8').encode()) for p in FILES})
    return meta,data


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
        print('Verified 25880 retained grades and the original excluded grades against public HELM per-instance statistics')
