"""Replay FETCH against an alternate public BM25 budget. Measures coverage only."""
from pathlib import Path
import argparse
import hashlib
import json
import re
import urllib.request
from analyse import table,read

REV='8d4bee9605fd8d72f14373a7f64d070c92f575c8'
DIGEST='6089b58194f0298428bee5d2e707f47c6a4865ecc42cae557d5ea20e5c6d8cde'

def build(root,fetch):
    import pyarrow.parquet as pq
    from prepare import get, SOURCES, files
    original=get(root,SOURCES[0],'test',False)
    data=root/'data/SWE-bench_Lite_bm25_13K-test.parquet'
    if fetch and not data.exists():
        url=f'https://huggingface.co/datasets/princeton-nlp/SWE-bench_Lite_bm25_13K/resolve/{REV}/data/test-00000-of-00001.parquet'
        with urllib.request.urlopen(url,timeout=120) as response:
            raw=response.read()
        if hashlib.sha256(raw).hexdigest()!=DIGEST:
            raise ValueError('Unexpected download')
        data.write_bytes(raw)
    assert hashlib.sha256(data.read_bytes()).hexdigest()==DIGEST
    delta={}
    for x in pq.read_table(data).to_pylist():
        k=x['instance_id']
        assert k not in delta and x['base_commit']==original[k]['base_commit']
        assert files(x)==files(original[k])
        paths=re.findall(r'^\[start of (.*)\]$',x['text'],re.M)
        delta[k]={'paths':paths,'reference':files(original[k])[0]}
    assert len(delta)==300
    return delta

def run(root,regen,fetch):
    cache=root/'alternative.json'
    if regen or not cache.exists():
        new=build(root,fetch)
        if cache.exists() and read(cache)!=new:
            raise ValueError('Retrieval snapshot changed')
        cache.write_text(json.dumps(new,sort_keys=True,indent=2)+'\n',encoding='utf-8',newline='\n')
    snapshot=read(cache)
    tasks={x['id']:x for x in read(root/'questions.json')}
    assert set(snapshot)==set(read(root/'splits.json')['test'])
    answers=read(root/'answers.json')
    more,found=set(),set()
    for k,x in snapshot.items():
        paths=tasks[k]['paths']
        assert (answers[k]=='Z')==(x['reference'] not in paths)
        extra=set(x['paths'])-set(paths)
        if extra:more.add(k)
        if x['reference'] in extra:found.add(k)
    report={'added_paths':len(more),'new_targets':len(found),'conditions':{}}
    for folder,arms in [(root,['baseline','gpt-6.2-sol']),(root/'review',['plain','guided','confirmed'])]:
        scores=table(folder)
        for arm in arms:
            rows=list(scores[arm].values())
            requests=[x for x in rows if x['abstain']]
            useful=[x for x in requests if x['task'] in found]
            targets=[x for x in requests if not x['available']]
            report['conditions'][arm]=dict(requests=len(requests),correct_requests=len(targets),
                new_paths=sum(x['task'] in more for x in requests),target_returned=len(useful),
                distinct_recovered=len({x['task'] for x in useful}),
                original_hits=sum(x['ok'] and x['available'] for x in rows))
    (root/'retrieval.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf-8',newline='\n')
    print(report)

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('--root',type=Path,default=Path('.work/study05'))
    ap.add_argument('--regenerate',action='store_true')
    ap.add_argument('--fetch',action='store_true')
    args=ap.parse_args()
    run(args.root,args.regenerate,args.fetch)
