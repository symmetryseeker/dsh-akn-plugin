"""Freeze public SWE-bench Lite file triage inputs. No source code or test execution."""
import argparse
import hashlib
import json
import re
import urllib.request
from pathlib import Path

SOURCES = [
    ('SWE-bench_Lite','6ec7bb89b9342f664a54a6e0a6ea6501d3437cc2',
     ['8312f321838051849d2fa7c6ca071244733a3e90bb517ff6ca8186f722199b5c',
      '7a21f37b8bc179c7db5beeb14e88ac538ba283455c776e6b2535bbfb6e3551b4']),
    ('SWE-bench_Lite_bm25_27K','19519c4a85faf070faaa7055026de59c6c3454d1',
     ['fc6f29f71de65a35742ad2edacad37d0efa41bfbfe6ce71bfb558983ad738c1a',
      '127f5c3c7358f343d776a3bf7cdf948aafc0cc0c658b6d1d60e7954bd37f4383'])]
SEED = 'aen05-localization-v1'
def digest(b):
    return hashlib.sha256(b).hexdigest()

def sortkey(s):
    return digest((SEED+s).encode())

def get(root, spec, split, fetch):
    import pyarrow.parquet as pq
    name, rev, checks = spec
    dst = root / 'data' / f'{name}-{split}.parquet'
    want = checks[int(split=='test')]
    if not dst.exists() and fetch:
        url = f'https://huggingface.co/datasets/princeton-nlp/{name}/resolve/{rev}/data/{split}-00000-of-00001.parquet'
        with urllib.request.urlopen(url, timeout=120) as response:
            raw = response.read()
        if digest(raw) != want:
            raise ValueError('Unexpected dataset digest')
        dst.parent.mkdir(parents=True,exist_ok=True)
        dst.write_bytes(raw)
    if digest(dst.read_bytes()) != want:
        raise ValueError('Dataset changed')
    data = pq.read_table(dst).to_pylist()
    assert len(data) == len({x['instance_id'] for x in data})
    return {x['instance_id']:x for x in data}

def issue_text(s):
    s=re.sub(r'<!--.*?-->',' ',s,flags=re.S)
    s=re.sub(r'https?://[^\s]+','[link]',s)
    s=re.sub(r'[\w.+-]+@[\w.-]+\.\w+','[email]',s)
    s=re.sub(r'\s+',' ',s).strip()
    return s if len(s)<=1150 else s[:900]+' ... '+s[-240:]

def files(x):
    return re.findall(r'^diff --git a/(.*?) b/', x['patch'], re.M)

def prepare(root, fetch):
    questions, answers, groups, mismatch = [], {}, {}, []
    for split in ('dev','test'):
        raw, retrieved = [get(root,s,split,fetch) for s in SOURCES]
        assert set(raw)==set(retrieved) and len(raw)==(23 if split=='dev' else 300)
        groups[split]=sorted(raw,key=sortkey)
        for k in groups[split]:
            x,y=raw[k],retrieved[k]
            assert x['base_commit']==y['base_commit'] and x['repo']==y['repo']
            if x['problem_statement']!=y['problem_statement']:
                mismatch.append(k)
            candidates=re.findall(r'^\[start of (.*)\]$',y['text'],re.M)
            assert 2<=len(candidates)<=24 and len(set(candidates))==len(candidates)
            assert all(re.fullmatch(r'[A-Za-z0-9_./+-]+',p) for p in candidates)
            candidates.sort(key=lambda p:sortkey(k+'/'+p))
            questions.append(dict(id=k,repo=x['repo'],rev=x['base_commit'],
                                  issue=issue_text(x['problem_statement']),paths=candidates))
            assert len(files(x))==1 and files(x)==files(y)
            target=files(x)[0]
            answers[k]=chr(65+candidates.index(target)) if target in candidates else 'Z'
    assert mismatch==['mwaskom__seaborn-2848']
    assert len({x['id'] for x in questions})==323
    a,b=({x['repo'] for x in questions if x['id'] in groups[s]} for s in ('dev','test'))
    assert a.isdisjoint(b)
    pos,neg=([k for k in groups['dev'] if (answers[k]!='Z')==present] for present in (True,False))
    assert (len(pos),len(neg))==(9,14)
    phase=dict(practice=pos[:2]+neg[:3],select=pos[2:6]+neg[3:9],confirm=pos[6:]+neg[9:],test=groups['test'])
    phase={p:sorted(ids,key=sortkey) for p,ids in phase.items()}
    assert len(set(sum(phase.values(),[])))==sum(map(len,phase.values()))==323
    for name,content in [('questions',questions),('answers',answers),('splits',phase)]:
        path=root/(name+'.json')
        data=(json.dumps(content,ensure_ascii=False,separators=(',',':'))+'\n').encode()
        if path.exists() and path.read_bytes()!=data:
            raise ValueError('Refusing to change existing input')
        path.write_bytes(data)
        print(name, digest(data))
    print({p:[len(ids),sum(answers[k]!='Z' for k in ids)] for p,ids in phase.items()})

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('--root',type=Path,default=Path('.work/study05'))
    ap.add_argument('--fetch',action='store_true')
    args=ap.parse_args()
    prepare(args.root,args.fetch)
