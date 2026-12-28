"""Prepare anonymous, task-local agreements from public archives. Only the published
resolved flags are used for grading. Gold patches and test lists are never read."""
import csv,hashlib,json,sys,threading,time
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import requests
import pyarrow.parquet as pq
from evidence import edits,signatures,anonymize
HERE=Path(__file__).resolve().parent
WORK=HERE.parents[2]/'.work'
OUT=WORK/'study28'
ORIG=WORK/'study25'
NODES=['OH','AC','AG','SG']
OLD=['MQ','OQ','MC','OC']
SUBMISSIONS=["20241025_OpenHands-CodeAct-2.1-sonnet-20241022","20241202_agentless-1.5_claude-3.5-sonnet-20241022","20241028_agentless-1.5_gpt4o","20240728_sweagent_gpt4o"]
PINS=['fe3816c0f6ed8446f9f030403664e0637538a0d3852acbee99c65bc84f870118',
      'c2bf0805d3c2f4df1430844b18100fc6e489677dc865a0b70e981031e2903e09',
      '7e367a266165865b20b6557a01438de0872a97a7361a605541f85811980a4a0d',
      '5051525b59bcd6dfe74e13868631c047595040b72e08ad4f1e465b01816741ab']
S3='https://swe-bench-submissions.s3.us-east-1.amazonaws.com/'
GH='https://raw.githubusercontent.com/'
REV='40f164d5b8f1d249bf95a6df8b74b577fd8e519d'
LITE='b0dde1093fe417d83b7184254edf8199c1f0dff5'
VER='78f471bf655a3137b2e8a75af1501690ec009ec3'
sha=lambda b:hashlib.sha256(b).hexdigest()
digest=lambda s:sha(s.encode())
clients=threading.local()

def cache(file,url,pin=None,missing=False):
    if not file.exists():
        if not hasattr(clients,'session'):clients.session=requests.Session()
        for attempt in range(4):
            try:
                r=clients.session.get(url,timeout=(15,90))
                if missing and r.status_code==404:raw=b''
                else:
                    r.raise_for_status()
                    raw=r.content
                break
            except requests.RequestException:
                if attempt==3:raise RuntimeError('Source unavailable '+file.name) from None
                time.sleep(2**attempt)
        if pin and sha(raw)!=pin:raise ValueError('Changed input '+file.name)
        file.parent.mkdir(exist_ok=True,parents=True)
        file.write_bytes(raw)
    raw=file.read_bytes()
    if pin and sha(raw)!=pin:raise ValueError('Invalid cache '+file.name)
    return raw

def dataset(name,revision,dest,pin):
    cache(dest,f'https://huggingface.co/datasets/SWE-bench/SWE-bench_{name}/resolve/{revision}/data/test-00000-of-00001.parquet',pin)
    return pq.read_table(dest,columns=['instance_id','repo','base_commit','created_at','problem_statement']).to_pylist()

def source():
    lite=dataset('Lite',LITE,OUT/'lite.parquet','438e281d80587aa7be470896ce410557002fde02d2ceee3e099331d308f62dd3')
    verified=dataset('Verified',VER,ORIG/'verified.parquet','030cfd7f2a704c4c0226e7f104c725a3b41230b1d3517f9c915ad7ea5be3fa25')
    norm=lambda r:''.join(x for x in r['problem_statement'].lower() if x.isalnum())
    ids={v['instance_id'] for v in verified}
    texts={norm(v) for v in verified}
    holdout=sorted((r for r in lite if r['instance_id'] not in ids and norm(r) not in texts),
                   key=lambda r:(r['created_at'],r['instance_id']))
    assert len(holdout)==len(set(norm(r) for r in holdout))==207
    tasks={r['instance_id'] for r in lite}
    patches=[]
    resolved=[]
    pins={}
    for i,n in enumerate(SUBMISSIONS):
        part='lite/'+n+'/'
        raw=cache(OUT/f'L{i}.jsonl',S3+part+'all_preds.jsonl',PINS[i])
        records=[json.loads(line) for line in raw.splitlines() if line.strip()]
        lookup={x['instance_id']:edits(x['model_patch']) for x in records}
        assert len(records)==len(lookup) and set(lookup)<=tasks
        patches.append(lookup)
        summary=cache(OUT/f'L{i}.results.json',GH+f'SWE-bench/experiments/{REV}/evaluation/'+part+'results/results.json')
        pins[NODES[i]]=sha(summary)
        done=set(json.loads(summary)['resolved'])
        assert done<=tasks
        resolved.append(done)
    cases=[]
    for r in holdout:
        task=r['instance_id']
        cases.append((r,[m.get(task,[]) for m in patches],[int(task in s) for s in resolved]))
    return cases,pins,verified

def location(r,p):
    return r['repo']+'/'+r['base_commit']+'/'+p
def base_path(key):
    return OUT/'base'/digest(key)
def fetch(key):
    raw=cache(base_path(key),GH+key,missing=True)
    return [digest(key),sha(raw)]

def build(items):
    keys=sorted({location(r,p) for r,patches,_ in items for patch in patches for p,*_ in patch})
    print('Checking',len(keys),'public baseline files',flush=True)
    with ThreadPoolExecutor(7) as pool:hashes=list(pool.map(fetch,keys))
    rows=[]
    for r,patches,labels in items:
        lookup=lambda p:base_path(location(r,p))
        info=anonymize([signatures(patch,lookup) for patch in patches])
        rows.append([digest(r['instance_id']),r['repo'],info,labels])
    return rows,sha(json.dumps(hashes,separators=(',',':')).encode())

def write(name,content):
    raw=(json.dumps(content,separators=(',',':'))+'\n').encode()
    file=HERE/name
    if '--write' in sys.argv:
        with file.open('xb') as dest:dest.write(raw)
    assert sha(file.read_bytes().replace(b'\r\n',b'\n'))==sha(raw)
    print(name,sha(raw),flush=True)

def main():
    cases,pins,verified=source()
    panel,raw=build(cases)
    write('panel.json',dict(source=pins,base=raw,rows=panel))
if __name__=='__main__':main()
