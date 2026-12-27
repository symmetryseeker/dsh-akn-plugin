"""Temporal component-routing panel derived from public, non-Lite issues. No code execution."""
from pathlib import Path
import hashlib
import json
import re
import collections
import argparse
import urllib.request

REV='c6fe717fd7a4c3ac1daa4055a4fd082c6a1d28a2'
SHA='d4f5a245c75319fa8240c540674958c4d491e82edf274b144d43836bdcbc4567'
LITE='c862f040cc9077c70e3694b8995a9647d2d646f16c4f8440ca7710a5e78a65ff'
REPOS=['django/django','sympy/sympy','scikit-learn/scikit-learn','sphinx-doc/sphinx',
       'matplotlib/matplotlib','pytest-dev/pytest']
def sha(b):
    return hashlib.sha256(b).hexdigest()
def key(s):
    return sha(('aen06-public-v1/'+s).encode())
def clean(text):
    text=re.sub(r'<!--.*?-->',' ',text,flags=re.S)
    text=re.sub(r'https?://[^\s]+',' ',text)
    text=re.sub(r'[\w.+-]+@[\w.-]+\.\w+',' ',text)
    return re.sub(r'\s+',' ',text).strip()[:540]
def tokens(text):
    return re.findall(r'[a-z]{3,18}',text.lower())
STOP=set('the when was are this and that return not out issue what expected with example should would have how why but into has you test use for each there from code here error traceback python result actual behavior fails current file django matplotlib sympy sphinx pytest sklearn scikit learn import using version bug following function which where instead foo def class does object after before while cannot can all line some then now see only get none true false one case type new two problems problem value need values data name their try print'.split())
BANNED=r'cryptogr|encrypt|decrypt|key exchange|bug bounty|CVE-|vulnerab|injection|remote code execution|hash collision|handshake|SSRF|XSS|malware|exploit|auth bypass|[ps]assword|secret key|path traversal|denial of service|unsafe deserial|CSRF|permission bypass|private key|sqlmap|security flaw|bypass authentication|denial-of-service|privilege escalation'
def prepare(root,lite,fetch):
    import pyarrow.parquet as pq
    p=root/'data/full.parquet'
    if not p.exists() and fetch:
        url=f'https://huggingface.co/datasets/SWE-bench/SWE-bench/resolve/{REV}/data/test-00000-of-00001.parquet'
        with urllib.request.urlopen(url,timeout=180) as res:
            b=res.read()
        if sha(b)!=SHA:raise ValueError('Full dataset changed')
        p.parent.mkdir(parents=True,exist_ok=True)
        p.write_bytes(b)
    assert sha(p.read_bytes())==SHA and sha(lite.read_bytes())==LITE
    excluded=set(json.loads(lite.read_text(encoding='utf8')))
    data=pq.read_table(p,columns=['repo','instance_id','created_at','problem_statement','patch']).to_pylist()
    assert len(data)==2294 and len(excluded & {x['instance_id'] for x in data})==300
    output=[]
    for j,repo in enumerate(REPOS):
        pool=[]
        for x in data:
            if x['instance_id'] in excluded or x['repo']!=repo or re.search(BANNED,x['problem_statement'],re.I):continue
            paths=re.findall(r'^diff --git a/(.*?) b/',x['patch'],re.M)
            if len(paths)!=1 or not paths[0].endswith('.py'):continue
            parts=paths[0].split('/')
            if 'test' in parts[1:] or 'tests' in parts[1:]:continue
            module='/'.join(parts[:3 if parts[0] in ('src','lib') else 2])
            title=clean(x['problem_statement'])
            ts=list(dict.fromkeys(t for t in tokens(title) if t not in STOP))
            if len(ts)<4:continue
            pool.append(dict(id=x['instance_id'],time=x['created_at'],issue=title,cues=ts[:6],module=module))
        pool.sort(key=lambda x:(x['time'],x['id']))
        keep=[]
        for t in pool:
            words=set(tokens(t['issue']))
            if any(len(words&prior)/len(words|prior)>.72 for prior,_ in keep):continue
            keep.append((words,t))
        pool=[t for _,t in keep]
        print(repo,len(pool))
        assert len(pool)>=68
        early=pool[:32]
        # Earliest 16 in round 0, next 16 in round 1. The Qwen-only vocabulary never uses Sol cases.
        groups=[]
        for epoch in range(2):
            group=sorted(early[16*epoch:16*(epoch+1)],key=lambda x:key(x['id']))
            groups.append([group[n*4:n*4+4] for n in range(4)])
        counts=collections.Counter(t['module'] for g in groups for node in g[:3] for t in node)
        choices=sorted(sorted(counts,key=lambda x:(-counts[x],key(x)))[:8],key=lambda x:key(repo+x))
        test=pool[-36:]
        assert max(x['time'] for x in early)<min(x['time'] for x in test)
        for t in early+test:
            k=t.pop('module')
            t['target']=chr(65+choices.index(k)) if k in choices else 'Z'
        output.append(dict(repo=repo,choices=choices,rounds=groups,test=test,step=1 if j%2==0 else -1))
    raw=(json.dumps(output,ensure_ascii=False,separators=(',',':'))+'\n').encode()
    dst=root/'panel.json'
    if dst.exists() and dst.read_bytes()!=raw:raise ValueError('Panel changed')
    dst.write_bytes(raw)
    print('panel',sha(raw))

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('--root',type=Path,default=Path('.work/study06'))
    ap.add_argument('--lite',type=Path,default=Path('.work/study05/answers.json'))
    ap.add_argument('--fetch',action='store_true')
    args=ap.parse_args()
    prepare(args.root,args.lite,args.fetch)
