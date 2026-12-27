"""Build a chronological, text-free replay table and check predicted paths at base commits."""
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import csv,json,re,sys
import threading,time
import pyarrow.parquet as pq
import requests
from fetch import HERE,ROOT,NODES,PIN,archive,sha,digest,allowed

STOP=set('the and for that with this from are not but have has when was will can should would could using python error file line import version return self true false none expected actual behavior code issue'.split())
def terms(s):
    return set(re.findall(r'[a-z][a-z0-9_]{2,}',s.lower()))-STOP
def packed(x):
    return json.dumps(x,separators=(',',':')).encode()
def labels():
    raw=(HERE.parent/'receiver/panel.csv').read_bytes().replace(b'\r\n',b'\n')
    assert sha(raw)=='8a0759282460c49766cd149ccdd00aea7bce3b0739d6ec7987ff8a85705ddce2'
    return {(r['task'],r['node']):(r['present']=='1',r['official']=='1')
            for r in csv.DictReader(raw.decode().splitlines())}
def inputs():
    path=archive.ROOT/'verified.parquet'
    assert sha(path.read_bytes())==PIN
    rows=pq.read_table(path,columns=['instance_id','repo','created_at','base_commit','problem_statement']).to_pylist()
    rows.sort(key=lambda r:(r['created_at'],r['instance_id']))
    assert len(rows)==len(set(r['created_at'] for r in rows))==500
    for r in rows:
        assert re.fullmatch('[a-f0-9]{40}',r['base_commit'])
        assert re.fullmatch(r'[\w.-]+/[\w.-]+',r['repo'])
        assert re.fullmatch(r'[\w.-]+',r['instance_id'])
    return rows

def candidates(rows,flags):
    paths={}
    hashes=[]
    all_edits=[]
    for r in rows:
        edits=[]
        task=r['instance_id']
        for node in NODES:
            present=flags[digest(task),node][0]
            if not present:
                edits.append([])
                continue
            obj=json.loads((ROOT/node/(task+'.json')).read_bytes())
            hashes.append([digest(task),node,obj['sha256']])
            ids=[]
            for name in obj['paths']:
                assert allowed(name)
                key=digest(name)
                assert paths.setdefault(key,name)==name
                ids.append(key)
            edits.append(sorted(set(ids)))
        all_edits.append(edits)
    assert len(hashes)==1996
    # Integer order is exactly full path-digest order, used only for equality and ties.
    keys=sorted(paths)
    numbers={k:i for i,k in enumerate(keys)}
    edits=[[[numbers[k] for k in seq] for seq in group] for group in all_edits]
    return [paths[k] for k in keys],edits,sha(packed(hashes))

def eligible(rows):
    sets=[terms(r['problem_statement']) for r in rows]
    edges=[]
    for t,current in enumerate(sets):
        overlaps=[]
        for j in range(t):
            if rows[j]['repo']!=rows[t]['repo']:continue
            count=len(sets[j]&current)
            if count>=2:overlaps.append([j,count])
        edges.append([len(current),overlaps])
    return edges

def requests_for(panel,flags):
    # Build the minimal union of predicted files without reading any current result.
    from fractions import Fraction
    wanted=set()
    for t,r in enumerate(panel[100:],100):
        scores={j:Fraction(c,panel[j]['size']+r['size']-c) for j,c in r['edges']}
        order=sorted(scores,key=lambda j:(scores[j],j),reverse=True)
        for limit in (t-1,t-21,99):
            for owner in (None,0,1,2,3):
                for j in order:
                    if j>limit:continue
                    old=panel[j]
                    votes=Counter(k for a,v in enumerate(old['edits'])
                                  if (owner is None or a==owner) and flags[old['task'],NODES[a]][1] for k in v)
                    if votes:
                        choice=min(votes,key=lambda k:(-votes[k],k))
                        wanted.add((t,choice))
                        break
    return sorted(wanted)

clients=threading.local()
def at_base(job):
    repo,commit,name=job
    key=digest(repo+'/'+commit+'/'+name)
    file=ROOT/'base'/key
    if file.exists():
        status=int(file.read_text())
        assert status in (200,206,404)
        return int(status!=404)
    if not hasattr(clients,'session'):clients.session=requests.Session()
    url='https://raw.githubusercontent.com/'+repo+'/'+commit+'/'+name
    for i in range(4):
        try:
            with clients.session.get(url,headers={'Range':'bytes=0-0'},timeout=(15,35),stream=True,
                                     allow_redirects=False) as response:
                status=response.status_code
                if status not in (200,206,404):
                    raise requests.HTTPError('Unexpected status '+str(status)+' for '+key)
                # A range probe suffices. Never parse or run repository code.
                if status==206:response.content
            file.write_text(str(status))
            return int(status!=404)
        except requests.RequestException:
            if i==3:raise
            time.sleep(2**i)

def build():
    rows=inputs()
    flags=labels()
    names,edits,source=candidates(rows,flags)
    features=eligible(rows)
    panel=[dict(task=digest(r['instance_id']),repo=r['repo'],size=features[t][0],
                edges=features[t][1],edits=edits[t]) for t,r in enumerate(rows)]
    wanted=requests_for(panel,flags)
    jobs=[(rows[t]['repo'],rows[t]['base_commit'],names[k]) for t,k in wanted]
    print('Base file probes',len(jobs),'for distinct task / path pairs',flush=True)
    (ROOT/'base').mkdir(exist_ok=True)
    with ThreadPoolExecutor(6) as pool:
        statuses=dict(zip(sorted(set(jobs)),pool.map(at_base,sorted(set(jobs)))))
    checks=[[t,k,statuses[job]] for (t,k),job in zip(wanted,jobs)]
    data=packed(dict(panel=panel,base=checks)) + b'\n'
    pins={'manifest':PIN,'patches':source,'pathDictionary':sha(packed(list(map(digest,names)))),
          'inputs':sha(data)}
    for file,raw in [('inputs.json',data),('pins.json',(json.dumps(pins,indent=2)+'\n').encode())]:
        path=HERE/file
        if '--write' in sys.argv:
            with path.open('xb') as f:f.write(raw)
        assert sha(path.read_bytes().replace(b'\r\n',b'\n'))==sha(raw)
    print('Verified',len(panel),'tasks,',len(names),'path identifiers,',sum(row[-1] for row in checks),
          'confirmed at base',sha(data))
if __name__=='__main__':build()
