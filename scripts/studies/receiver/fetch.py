"""Fetch only the public task index and recorded test reports, never code or trajectories."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import hashlib,json,re,threading,time
import xml.etree.ElementTree as ET
import requests

ROOT=Path(__file__).resolve().parents[3]/'.work/study25'
S3='https://swe-bench-submissions.s3.us-east-1.amazonaws.com/'
REVISION='78f471bf655a3137b2e8a75af1501690ec009ec3'
EXPERIMENTS='40f164d5b8f1d249bf95a6df8b74b577fd8e519d'
SOURCES={
    'MQ':'bash-only/20250802_mini-v1.0.0_qwen3-coder-480b-a35b-instruct',
    'OQ':'verified/20250805-openhands-Qwen3-Coder-480B-A35B-Instruct',
    'MC':'bash-only/20250726_mini-v1.0.0_claude-sonnet-4-20250514',
    'OC':'verified/20250524_openhands_claude_4_sonnet'}
def sha(b):
    return hashlib.sha256(b).hexdigest()
clients=threading.local()
def get(url,**args):
    if not hasattr(clients,'session'):
        clients.session=requests.Session()
    for i in range(4):
        try:
            response=clients.session.get(url,timeout=(20,45),**args)
            response.raise_for_status()
            return response.content
        except requests.RequestException:
            if i==3:raise
            time.sleep(2**i)

def index(name):
    prefix=SOURCES[name]+'/logs/'
    dest=ROOT/(name+'.json')
    if dest.exists():return json.loads(dest.read_bytes())
    params={'list-type':2,'prefix':prefix}
    keys={}
    while True:
        root=ET.fromstring(get(S3,params=params))
        for item in root.findall('{*}Contents'):
            key=item.findtext('{*}Key')
            if not key.endswith('/report.json'):continue
            task=key[len(prefix):].split('/')[0]
            assert key==prefix+task+'/report.json' and re.fullmatch(r'[\w.\-]+',task)
            keys[task]=item.findtext('{*}ETag').strip('"')
        token=root.findtext('{*}NextContinuationToken')
        if not token:break
        params['continuation-token']=token
    assert 0<len(keys)<=500,(name,len(keys))
    dest.write_bytes(json.dumps(keys,sort_keys=True).encode())
    return keys

def report(job):
    name,task,etag=job
    file=ROOT/name/(task+'.json')
    if file.exists():raw=file.read_bytes()
    else:raw=get(S3+SOURCES[name]+'/logs/'+task+'/report.json')
    assert list(json.loads(raw))==[task]
    if re.fullmatch('[0-9a-f]{32}',etag):
        assert hashlib.md5(raw,usedforsecurity=False).hexdigest()==etag
    if not file.exists():file.write_bytes(raw)

def dataset():
    dest=ROOT/'verified.parquet'
    if not dest.exists():
        raw=get('https://huggingface.co/datasets/SWE-bench/SWE-bench_Verified/resolve/'+REVISION+
                '/data/test-00000-of-00001.parquet')
        assert raw[:4]==raw[-4:]==b'PAR1'
        dest.write_bytes(raw)
    print('manifest',sha(dest.read_bytes()),flush=True)
    for name,archive in SOURCES.items():
        path=ROOT/(name+'.public.json')
        if path.exists():continue
        slug=archive.split('/')[1].replace('20250805-openhands','20250805_openhands')
        filename='per_instance_details.json' if name.startswith('M') else 'results/results.json'
        public=get('https://raw.githubusercontent.com/SWE-bench/experiments/'+EXPERIMENTS+
                   '/evaluation/verified/'+slug+'/'+filename)
        assert isinstance(json.loads(public),dict)
        path.write_bytes(public)

def fetch():
    ROOT.mkdir(exist_ok=True,parents=True)
    with ThreadPoolExecutor(10) as pool:
        meta=pool.submit(dataset)
        indices=dict(zip(SOURCES,pool.map(index,SOURCES)))
        jobs=[]
        for name,items in indices.items():
            (ROOT/name).mkdir(exist_ok=True)
            print(name,'available',len(items),flush=True)
            jobs.extend((name,task,etag) for task,etag in sorted(items.items()))
        for i,_ in enumerate(pool.map(report,jobs),1):
            if i%250==0:print('Fetched',i,flush=True)
        meta.result()
    print('Complete',len(jobs),flush=True)
if __name__=='__main__':fetch()
