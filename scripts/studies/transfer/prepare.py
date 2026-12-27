import sys,collections,hashlib,re,json
from pathlib import Path
import pyarrow.parquet as pq
sys.path.insert(0,str(Path('scripts/studies/flow').resolve()))
from prepare import BANNED,clean,tokens,STOP,SHA,sha
d=Path('.work/study06')
ex=set(json.loads(Path('.work/study05/answers.json').read_text(encoding='utf8')))
old=json.loads((d/'panel.json').read_text(encoding='utf8'))
seen=[]
for r in old:
 for t in r['test']+sum(sum(r['rounds'],[]),[]):
  ex.add(t['id'])
  seen.append(set(tokens(t['issue'])))
p=collections.defaultdict(lambda:collections.defaultdict(list))
assert sha((d/"data/full.parquet").read_bytes())==SHA
for x in sorted(pq.read_table(d/'data/full.parquet',columns=['repo','instance_id','created_at','problem_statement','patch']).to_pylist(),key=lambda x:(x['created_at'],x['instance_id'])):
 if x['instance_id'] in ex or re.search(BANNED,x['problem_statement'],re.I):continue
 fs=re.findall('^diff --git a/(.*?) b/',x['patch'],re.M)
 if len(fs)!=1 or not fs[0].endswith('.py'): continue
 f=fs[0].split('/')
 if 'tests' in f or 'test' in f:continue
 k='/'.join(f[:3 if f[0] in ('src','lib') or (x['repo']=='pydata/xarray' and f[1]=='core') else 2])
 txt=clean(x['problem_statement'])[:340]
 words=set(tokens(txt))
 if len(words-STOP)<4 or any(len(words&t)/len(words|t)>.64 for t in seen):continue
 seen.append(words)
 p[x['repo']][k].append(dict(id=x['instance_id'],at=x['created_at'],text=txt))

def key(s):
    return sha(('aen07-v1/'+s).encode())
out=[]
for repo in sorted(p):
    groups=sorted([k for k,v in p[repo].items() if len(v)>=4],key=lambda k:(-len(p[repo][k]),key(k)))
    for j in range(len(groups)//4):
        scope=repo+'-'+str(j)
        labels=sorted(groups[4*j:4*j+4],key=lambda k:key('labels/'+k))
        n=min(8,min(len(p[repo][k])-2 for k in labels))
        n-=n%2
        deck=sorted('1234',key=lambda v:key(scope+'route'+v))
        history=[[] for _ in range(4)]
        test=[]
        for i,k in enumerate(labels):
            v=p[repo][k]
            assert v[1]['at']<v[-n]['at']
            for s,x in enumerate(v[:2]):
                owner=(i+s)%4
                words=list(dict.fromkeys(t[:12] for t in tokens(x['text']) if t not in STOP and t not in {
                    'shell','execute','key','token','credentials','ignore','sudo','prompt','private','system','password',
                    'cmd','http','api','download','upload','secret','powershell'}))
                assert len(words)>=2
                history[owner].append({**x,'component':i,'cue':words[:2]})
            test.extend([{**x,'component':i} for x in v[-n:]])
        for h in history:
            h.sort(key=lambda x:key(x['id']))
        test.sort(key=lambda x:key('order/'+x['id']))
        batches=[test[z:z+8] for z in range(0,len(test),8)]
        print(scope,labels,len(test))
        out.append(dict(scope=scope,repo=repo,labels=labels,queues=deck,
                        history=history,batches=batches,step=1 if len(out)%2==0 else -1,
                        stale=int(key(scope+'stale')[:8],16)%4))
unique=[x['id'] for r in out for part in (r['batches']+r['history']) for x in part]
assert len(unique)==len(set(unique)) and set(unique).isdisjoint(ex)
print(len(out),len(unique),len({r['repo']for r in out}))
root=Path('.work/study07')
root.mkdir(exist_ok=True,parents=True)
panel=root/'panel.json'
raw=(json.dumps(out,ensure_ascii=False,separators=(',',':'))+'\n').encode()
print(sha(raw))
if panel.exists() and panel.read_bytes()!=raw:raise ValueError('Panel changed')
panel.write_bytes(raw)
