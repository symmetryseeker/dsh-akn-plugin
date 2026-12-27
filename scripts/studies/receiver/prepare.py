"""Redact code and test names. Encode only status vectors in frozen test order."""
from pathlib import Path
import json,sys
import pyarrow.parquet as pq
from fetch import ROOT,SOURCES,sha

HERE=Path(__file__).resolve().parent
PIN='030cfd7f2a704c4c0226e7f104c725a3b41230b1d3517f9c915ad7ea5be3fa25'
def fingerprint(s):
    return sha(s.encode())
def flag(value):
    return '1' if value is True else '0' if value is False else '?'

def prepare():
    path=ROOT/'verified.parquet'
    assert sha(path.read_bytes())==PIN
    kinds=['FAIL_TO_PASS','PASS_TO_PASS']
    rows=pq.read_table(path,columns=['instance_id','base_commit','repo',*kinds]).to_pylist()
    rows.sort(key=lambda r:fingerprint('aen26/support/'+r['instance_id']))
    ids=[r['instance_id'] for r in rows]
    assert len(set(ids))==len(rows)==500
    hashes={n:[] for n in SOURCES}
    avail={n:json.loads((ROOT/(n+'.json')).read_bytes()) for n in SOURCES}
    assert all(len(a)==499 and set(a)<=set(ids) for a in avail.values())
    public={}
    for n in SOURCES:
        results=json.loads((ROOT/(n+'.public.json')).read_bytes())
        public[n]=set(results['resolved']) if n.startswith('O') else {
            k for k,v in results.items() if v['resolved']}
        assert public[n]<=set(ids)
    csv=['rank,task,repo,fixes,regressions,node,present,applied,official,fix,reg,extra,conflict']
    for i,r in enumerate(rows):
        task=ids[i]
        assert r['FAIL_TO_PASS'] and not set(r[kinds[0]])&set(r[kinds[1]])
        ordered={k:sorted(r[k],key=lambda x:fingerprint(f'aen25/{task}/{k}/{x}')) for k in kinds}
        assert all(len(set(r[k]))==len(r[k]) for k in kinds)
        for n in SOURCES:
            raw=(ROOT/n/(task+'.json')).read_bytes() if task in avail[n] else None
            hashes[n].append((task,r['base_commit'],sha(raw) if raw else None))
            result=json.loads(raw)[task] if raw else {}
            assert (result.get('resolved') is True)==(task in public[n])
            states=[]
            extra=conflicts=0
            for k in kinds:
                s=result.get('tests_status',{}).get(k,{})
                good,bad=map(set,[s.get('success',[]),s.get('failure',[])])
                extra+=len((good|bad)-set(r[k]))
                conflicts+=len(good&bad)
                passed,failed=good-bad,bad-good
                states.append(''.join('+' if x in passed else '-' if x in failed else '?'
                                      for x in ordered[k]))
            fields=[i,fingerprint(task),r['repo'],*(len(r[k]) for k in kinds),n,int(raw is not None),
                    flag(result.get('patch_successfully_applied')),flag(result.get('resolved')),
                    *states,extra,conflicts]
            csv.append(','.join(map(str,fields)))
    body=('\n'.join(csv)+'\n').encode()
    pins={'manifest':PIN,'table':sha(body),'reports':{
        k:sha(json.dumps(v,separators=(',',':')).encode()) for k,v in hashes.items()}}
    for name,data in [('panel.csv',body),('pins.json',(json.dumps(pins,indent=2)+'\n').encode())]:
        dest=HERE/name
        if '--write' in sys.argv:
            with dest.open('xb') as f:f.write(data)
        assert dest.read_bytes().replace(b'\r\n',b'\n')==data
    print(len(rows),'tasks,',len(csv)-1,'node records, SHA-256',sha(body))
if __name__=='__main__':prepare()
