"""CPU feature-space decision rules, with leave-one-out predictions for the sending nodes."""
import os
for var in ("OMP_NUM_THREADS","OPENBLAS_NUM_THREADS","MKL_NUM_THREADS"):
    os.environ[var]="1"

import numpy as np
import json
from fetch import ROOT,NAMES
from prepare import save

MODELS=["center","1nn","5nn","ridge"]


def load(name):
    data=json.loads((ROOT/(name+".visible")).read_bytes())
    X=np.asarray(data["X"],dtype=np.float64)
    X-=X.mean(axis=1,keepdims=True)
    norm=np.linalg.norm(X,axis=1,keepdims=True)
    X=np.divide(X,norm,out=np.zeros_like(X),where=norm>1e-12)
    assert np.all(np.isfinite(X))
    index={j:t for t,j in enumerate(data["ids"])}
    return data,index,X


def decide(i,H,L,Q):
    assert len(H)==len(L)>0
    classes=np.unique(L)
    if len(classes)==1:
        return np.full(len(Q),classes[0])
    hot=np.equal.outer(L,classes).astype("float64")
    if i==0:
        means=(hot/hot.sum(0)).T@H
        center=means.mean(0)
        Z=means-center
        n=np.linalg.norm(Z,axis=1)
        Z=np.divide(Z,n[:,None],out=np.zeros_like(Z),where=n[:,None]>1e-12)
        score=(Q-center)@Z.T
    elif i==3:
        weights=np.linalg.solve(H@H.T+np.eye(len(H)),hot)
        score=Q@(H.T@weights)
    else:
        order=np.argsort(-(Q@H.T),axis=1,kind="stable")[:,:(1 if i==1 else 5)]
        score=hot[order].sum(1)
    assert np.all(np.isfinite(score))
    return classes[score.argmax(1)]


def main():
    book={}
    for name in NAMES:
        data,idx,X=load(name)
        labels=np.asarray(json.loads((ROOT/(name+".training")).read_bytes()),dtype=int)
        assert len(idx)==len(labels)
        senders=[[] for _ in MODELS]
        for r,pool in enumerate(data["pools"]):
            for i,records in enumerate(senders):
                ids=[k for k,owner in pool if owner==i]
                ix=[idx[j] for j in ids]
                H,L=X[ix],labels[ix]
                for j,id_ in enumerate(ids):
                    keep=np.arange(len(ix))!=j
                    g=decide(i,H[keep],L[keep],H[j:j+1])[0]
                    records.append([r,id_,int(g),int(L[j])])
        book[name]=senders
    save(ROOT/"senders.json",book)
    print(sum(len(rows) for sets in book.values() for rows in sets),"messages in",len(book)*4,"streams")


if __name__=="__main__":
    main()
