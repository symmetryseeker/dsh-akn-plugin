"""Nearest centered prototype search and leave-one-out historical forecasts."""
import os
for var in ("OPENBLAS_NUM_THREADS","OMP_NUM_THREADS","MKL_NUM_THREADS"):
    os.environ[var] = "3"

import json
import numpy as np
from scipy.sparse import issparse,load_npz
from prepare import DATA,CACHE,MODELS,NODES,POOLS,save


def load(code,i):
    path = CACHE/code
    visible = json.loads((path/"visible.json").read_bytes())
    index = {ix:n for n,ix in enumerate(visible["ids"])}
    name = MODELS[i]
    X = load_npz(path/(name+".npz")) if i==3 else np.load(path/(name+".npy"),allow_pickle=False)
    assert X.shape[0]==len(index)+len(visible["tests"])
    return visible,index,X.astype(np.float64)


def gram(a,b):
    m = a@b.T
    return m.toarray() if issparse(m) else m


def assign(cross,inner,classes):
    # Inner products after recentering. The query norm is constant across classes.
    bias = inner.mean(axis=0)
    denom = np.sqrt(np.maximum(inner.diagonal()-2*bias+bias.mean(),0))
    dot = cross-cross.mean(axis=1,keepdims=True)-bias+bias.mean()
    scores = np.divide(dot,denom,out=np.zeros_like(dot),where=denom>1e-12)
    assert np.isfinite(scores).all()
    return classes[np.argmax(scores,axis=1)]


def predict(K,Q,labels):
    classes = np.unique(labels)
    membership = np.equal.outer(labels,classes)
    normalized = membership/membership.sum(axis=0)
    return assign(Q@normalized,normalized.T@K@normalized,classes)


def forecasts(K,labels):
    # Remove each item from its class mean before predicting that item.
    classes = np.unique(labels)
    membership = np.equal.outer(labels,classes)
    counts = membership.sum(axis=0)
    W = membership/counts
    scores = K@W
    inner = W.T@scores
    answers = []
    for j,c in enumerate(membership.argmax(axis=1)):
        n = int(counts[c])
        if n==1:
            keep = classes!=classes[c]
            pred = assign(scores[j:j+1,keep],inner[keep][:,keep],classes[keep])
        else:
            corrected = inner.copy()
            corrected[:,c] = corrected[c,:] = (n*inner[c]-scores[j])/(n-1)
            corrected[c,c] = (n*n*inner[c,c]-2*n*scores[j,c]+K[j,j])/(n-1)**2
            row = scores[j:j+1].copy()
            row[0,c] = (n*scores[j,c]-K[j,j])/(n-1)
            pred = assign(row,corrected,classes)
        answers.append(int(pred[0]))
    return answers


def historical(code,i):
    path = CACHE/code
    visible,index,X = load(code,i)
    feedback = json.loads((path/"feedback.json").read_bytes())
    assert len(feedback)==len(index)
    records = []
    for r,pool in enumerate(visible["pools"]):
        ids = [key for key,owner in pool if i==owner]
        positions = [index[key] for key in ids]
        y = np.array([feedback[j] for j in positions])
        H = X[positions]
        K = gram(H,H)
        raw = forecasts(K,y)
        for j in (0,len(ids)//2,len(ids)-1):
            keep = np.arange(len(ids))!=j
            assert raw[j]==predict(K[keep][:,keep],K[j:j+1,keep],y[keep])[0]
        records.append([[k,g,int(c)] for k,g,c in zip(ids,raw,y)])
    target = path/f"sender-{i}.json"
    save(target.with_suffix(".tmp"),records)
    target.with_suffix(".tmp").replace(target)


if __name__=="__main__":
    for i in (3,0,1,2):
        for code in DATA:
            path = CACHE/code
            if not (path/(MODELS[i]+(".npz" if i==3 else ".npy"))).exists():
                continue
            if not (path/f"sender-{i}.json").exists():
                historical(code,i)
                print(code,i,flush=True)
