"""Independent classifier implementation. No test labels required."""
import gzip
from hashlib import sha256
import json
from pathlib import Path
import os
for name in ("OPENBLAS_NUM_THREADS","OMP_NUM_THREADS","MKL_NUM_THREADS"):
    os.environ[name] = "3"

import numpy as np
import scipy.sparse as sp

HERE = Path(__file__).resolve().parent
CACHE = HERE.parents[2]/".work/study43"


def direct(X,examples,n):
    classes = np.array(sorted(set(v for _,v in examples)))
    cols = [[j for j,label in examples if label==c] for c in classes]
    if sp.issparse(X):
        # Sparse class means, then apply a centering matrix in class coordinates.
        M = sp.vstack([sp.csr_matrix(X[js].mean(axis=0)) for js in cols])
        Z = np.eye(len(classes))-np.ones((len(classes),len(classes)))/len(classes)
        cross = (X[n:]@M.T).toarray()
        raw = (M@M.T).toarray()
        scores = (cross-raw.mean(axis=0))@Z
        norm = np.sqrt(np.clip(np.diag(Z@raw@Z),0,None))
    else:
        M = np.stack([X[js].mean(axis=0) for js in cols])
        center = M.mean(axis=0)
        scores = (X[n:]-center)@(M-center).T
        norm = np.linalg.norm(M-center,axis=1)
    scores = np.divide(scores,norm,out=np.zeros_like(scores),where=norm>1e-12)
    return classes[scores.argmax(axis=1)]


def verify():
    lock = json.loads((HERE/"lock.json").read_bytes())
    packed = gzip.decompress((HERE/"predictions.bin.gz").read_bytes())
    assert sha256(packed).hexdigest()==lock["sha256"]
    receipts = (CACHE/"readback.json").read_bytes()
    assert sha256(receipts).hexdigest()==lock["exchange"]
    reviewed = json.loads(receipts)
    pos = 0
    for code,(m,r,a,n) in lock["shape"].items():
        root = CACHE/code
        data = json.loads((root/"visible.json").read_bytes())
        feedback = json.loads((root/"feedback.json").read_bytes())
        local = {v:j for j,v in enumerate(data["ids"])}
        c = data["nClasses"]
        assert len(data["tests"])==n
        for i,name in enumerate(lock["models"]):
            X = sp.load_npz(root/(name+".npz")) if i==3 else np.load(root/(name+".npy"),allow_pickle=False)
            X = X.astype(np.float64)
            for t in range(r):
                keys = reviewed[code][t]
                order = lambda j:sha256(f"aen43/{code}/{t}/{j}".encode()).digest()
                assert [row[0] for row in keys]==sorted({row[0] for row in keys},key=order)
                assert all(feedback[local[j]]==y for j,_,_,y in keys)
                grouped = [[k for k,owner,g,label in keys if label==v] for v in range(c)]
                assert all(len(group)%4==0 for group in grouped)
                small = {k for group in grouped for k in group[:len(group)//4]}
                for h in lock["arms"]:
                    ex = []
                    for k,node,g,y in keys:
                        if (h=="P" and node!=i) or (h=="M" and k not in small):
                            continue
                        label = feedback[local[k]] if h=="C" else y
                        if node!=i and h=="G":
                            label = g
                        if node!=i and h=="R":
                            label = (y+1)%c
                        ex.append((local[k],label))
                    ystar = direct(X,ex,len(local))
                    expected = np.frombuffer(packed[pos:pos+n],dtype=np.uint8)
                    assert np.array_equal(ystar,expected),(code,name,t,h,int(np.count_nonzero(ystar!=expected)))
                    pos+=n
        print(code,pos,flush=True)
    assert pos==len(packed)


if __name__=="__main__":
    verify()
