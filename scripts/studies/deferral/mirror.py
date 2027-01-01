"""Reconstruct the peer and private decisions using only committed headers and receipts."""
import gzip
import json
import sys
from pathlib import Path
from learn import HERE,FREQ,NAMES,load,sha256,encode,describe,locate,verify_group,fingerprint
from audit import matrices
from build import rank


def frozen(root=None):
    lock = load(HERE/'lock.json')
    assert set(lock)=={'policy.json','inputs.json','panels.json','counts.json','choices.json','plans.ndjson','bounded.ndjson'}
    def unpack(key):
        payload = gzip.decompress((HERE/(key+'.gz')).read_bytes())
        assert sha256(payload).hexdigest()==lock[key]
        return json.loads(payload)
    for key in ['inputs.json','policy.json','counts.json']:
        assert fingerprint(HERE/key)==lock[key]
    if root:
        for key in ['counts.json','panels.json','plans.ndjson','bounded.ndjson']:
            assert fingerprint(root/key)==lock[key]
    panels,choices = map(unpack,['panels.json','choices.json'])
    counts, = load(HERE/'counts.json')
    tree = load(HERE/'policy.json')['tree']
    ids = {name:[] for name in NAMES}
    assert [p[0] for p in panels]==[f for f in NAMES for _ in range(counts[f]['selected']//8)]
    for (freq,token,group),allocations in zip(panels,choices,strict=True):
        assert len(group)==8 and token==sha256(('aen105/v1/'+encode(group)).encode()).hexdigest()
        expected = verify_group(group,*FREQ[freq])
        for row,given,original,features in zip(group,allocations,expected,describe(freq,group),strict=True):
            ids[freq].append(row[0])
            leaf = locate(tree,features)
            fixed,adjusted,initial = given
            assert fixed==original
            for attr,decision in [('route',adjusted),('original',initial)]:
                route = leaf[attr]
                assert decision==[leaf['id'],route,fixed['DPHF'.index(route)]]
    for name,total in zip(NAMES,[645,756,1428]):
        c = counts[name]
        assert c['total']==total and sum(c.values())==2*total and 0<=c['remainder']<8
        keys = ids[name]
        assert len(keys)==len(set(keys))==c['selected'] and keys==sorted(keys,key=rank)
        assert all(key.startswith(name+'/T') for key in keys)
    return panels,choices


if __name__=='__main__':
    root = Path(sys.argv[1]) if len(sys.argv)>1 else None
    panels,choices = frozen(root)
    print('Reconstructed',len(panels)*48,'allocations over',len(panels),'networks')
    if root:
        print('Recomputed',sum(1 for _ in matrices(root,panels)),'complete sets of bounded alternatives')
