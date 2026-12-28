"""Revisit the 85 historical opportunities separately, without testing a policy on this subset."""
from concurrent.futures import ThreadPoolExecutor
import csv,sys,json
from prepare import ORIG,OUT,OLD,S3,HERE,VER,sha,digest,cache,dataset,write,build
from evidence import edits
sys.path.append(str(HERE.parent/'receiver'))
from fetch import SOURCES

def read_header(args):
    task,n=args
    meta=ORIG.parent/'study27'/n/(task+'.json')
    raw=cache(OUT/'verified'/n/(task+'.diff'),S3+SOURCES[n]+'/logs/'+task+'/patch.diff')
    if meta.exists():assert sha(raw)==json.loads(meta.read_bytes())['sha256']
    return sha(raw),edits(raw.decode('utf8',errors='replace'))

def main():
    rows=dataset('Verified',VER,ORIG/'verified.parquet','030cfd7f2a704c4c0226e7f104c725a3b41230b1d3517f9c915ad7ea5be3fa25')
    indexed={digest(x['instance_id']):x for x in rows}
    earlier=json.loads((HERE.parent/'witness/inputs.json').read_bytes())['panel']
    with (HERE.parent/'receiver/panel.csv').open(encoding='utf8') as f:
        solved={(r['task'],r['node']):r['official']=='1' for r in csv.DictReader(f)}
    subset=[]
    for x in earlier[100:]:
        for i,n in enumerate(OLD):
            if solved[x['task'],n] or not solved[x['task'],OLD[i^1]]:continue
            if x['edits'][i] and x['edits'][i]==x['edits'][i^1]:
                subset.append((indexed[x['task']],i))
    assert len(subset)==85
    jobs=[(r['instance_id'],OLD[j]) for r,i in subset for j in (i,i^1)]
    print('Fetching',len(jobs),'old patches for a separate resolution check',flush=True)
    with ThreadPoolExecutor(7) as pool:records=list(pool.map(read_header,jobs))
    cases=[(r,[records[2*k][1],records[2*k+1][1]],i) for k,(r,i) in enumerate(subset)]
    data,pins=build(cases)
    write('diagnostic.json',dict(patches=digest(''.join(r[0] for r in records)),base=pins,rows=data))

if __name__=='__main__':main()
