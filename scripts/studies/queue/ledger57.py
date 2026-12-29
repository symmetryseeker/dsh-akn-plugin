"""Shared read-only file layout for the queued-batch study."""
from pathlib import Path
import gzip
import hashlib
import json
import sys

HERE=Path(__file__).resolve().parent
WORK=HERE.parents[2]/'.work'/'study57'
N,Q=48,64
WIDTH,UNIT=18,4*3*Q
COL={'P':0,'T':1,'F':2,'K':3,'D':6,'B':9,'V':12,'I':15}
COMPARE='BVDKT'
sys.path.insert(0,str(HERE.parent/'impact'))


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def read(name):
    raw=(HERE/name).read_bytes()
    return gzip.decompress(raw) if name.endswith('.gz') else json.loads(raw)


def check(name,data,flag):
    path=HERE/name
    if flag in sys.argv:
        with path.open('xb') as f:
            if name.endswith('.gz'):
                f.write(gzip.compress(data,mtime=0))
            else:
                f.write((json.dumps(data,indent=2)+'\n').encode())
    assert read(name)==data


def blocks():
    b=read('pred.gz')
    assert len(b)==2*N*4*Q*WIDTH
    w=4*Q*WIDTH
    for d,(name,spec) in enumerate(read('inputs.json')['meta'].items()):
        for i in range(N):
            start=d*N+i
            block=b[w*start:w*(start+1)]
            assert max(block)<len(spec['vocabulary'])
            yield name,i,block,len(spec['vocabulary'])
