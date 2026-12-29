"""Shared paths and deterministic study-58 commitments."""
import gzip
import hashlib
import json
from pathlib import Path
import sys

HERE=Path(__file__).resolve().parent
WORK=HERE.parents[2]/'.work'/'study58'
N,Q,K=30,62,31
A=4
UNIT=2*A*2*Q
METHODS=['24-L2','24-L1','12-L2','12-L1']


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def compact(x):
    return json.dumps(x,separators=(',',':')).encode()


def read(k):
    b=(HERE/k).read_bytes()
    return json.loads(gzip.decompress(b) if k.endswith('.gz') else b)


def check(k,x,flag):
    if flag in sys.argv:
        with (HERE/k).open('xb') as f:
            if k.endswith('.gz'):
                f.write(gzip.compress(compact(x),mtime=0))
            else:
                f.write((json.dumps(x,indent=2)+'\n').encode())
    assert read(k)==x


def prepared(k):
    b=(WORK/k).read_bytes()
    assert sha(b)==read('inputs.json')['hashes'][k]
    return b
