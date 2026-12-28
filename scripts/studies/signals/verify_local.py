"""Optional blind audit using Gram matrices, separate from feature-space prediction."""
import os
for var in ("OMP_NUM_THREADS","OPENBLAS_NUM_THREADS","MKL_NUM_THREADS"):
    os.environ[var]="1"

import gzip
from hashlib import sha256
import json
import numpy as np
from fetch import HERE,ROOT,NAMES


def predict(receiver,K,Q,labels):
    classes=np.unique(labels)
    if receiver==0:
        w=(labels[:,None]==classes)
        w=w/w.sum(0)
        w-=w.mean(axis=1,keepdims=True)
        n=np.sqrt(np.maximum(0,(w*(K@w)).sum(0)))
        center=np.stack([K[labels==v].mean(0) for v in classes]).mean(0)
        vals=(Q-center)@w
        scores=np.divide(vals,n,where=n>1e-12,out=np.zeros_like(vals))
    elif receiver==3:
        z=np.linalg.solve(K+np.identity(len(labels)),(labels[:,None]==classes).astype(float))
        scores=Q@z
    elif receiver==1:
        return labels[Q.argmax(axis=1)]
    else:
        top=labels[np.argsort(-Q,kind="stable")[:,:5]]
        scores=np.stack([(top==v).sum(1) for v in classes],axis=1)
    return classes[scores.argmax(1)]


def main():
    audit=json.loads((HERE/"reviews.json").read_bytes())
    raw=gzip.decompress((HERE/"predict.gz").read_bytes())
    assert sha256(raw).hexdigest()==json.loads((HERE/"lock.json").read_bytes())["sha256"]
    pos=0
    for name in NAMES:
        data=json.loads((ROOT/(name+".visible")).read_bytes())
        x=np.asarray(data["X"])
        x-=x.mean(1)[:,None]
        d=np.linalg.norm(x,axis=1,keepdims=True)
        x=np.divide(x,d,where=d>1e-12,out=np.zeros_like(x))
        ix={j:i for i,j in enumerate(data["ids"])}
        truth=json.loads((ROOT/(name+".training")).read_bytes())
        c=data["classes"]
        test=x[len(ix):]
        n=len(test)
        starts=pos
        for r,rows in enumerate(data["pools"]):
            order=lambda k:sha256(f"aen45/{name}/{r}/{k}".encode()).digest()
            assert [j for j,_ in rows]==sorted({j for j,_ in rows},key=order)
            train=x[[ix[j] for j,_ in rows]]
            K=train@train.T
            Q=test@train.T
            own=np.array([i for _,i in rows])
            y=np.array([truth[ix[j]] for j,_ in rows])
            for v in range(c):
                assert list(own[y==v])==list(range(4))*int(sum(y==v)//4)
            guesses=np.empty_like(y)
            for t,(_,i) in enumerate(rows):
                keep=np.flatnonzero((own==i)&(np.arange(len(y))!=t))
                guesses[t]=predict(i,K[np.ix_(keep,keep)],K[t:t+1,keep],y[keep])[0]
            for i in range(4):
                item=audit[name][4*i+r]
                start=starts+(4*i+r)*56*n
                base=np.flatnonzero(own==i)
                assert np.bincount(y[base]).tolist()==item["count"]
                peers=[j for j in range(4) if j!=i]
                for j,peer in enumerate(peers):
                    js=np.flatnonzero(own==peer)
                    assert int(sum(y[js]!=guesses[js]))==item["errors"][j]
                    for k,L in enumerate((y,(y+1)%c,guesses)):
                        p=predict(i,K[np.ix_(js,js)],K[np.ix_(base,js)],L[js])
                        assert np.bincount(y[base][p==y[base]],minlength=c).tolist()==item["reviews"][j][k]
                for env in range(7):
                    modified=y.copy()
                    if env:
                        j=peers[(env-1)%3]
                        modified[own==j]=((y[own==j]+1)%c if env<=3 else guesses[own==j])
                    for m in range(8):
                        left=start+(env*8+m)*n
                        if env and not (m>>((env-1)%3)&1):
                            assert raw[left:left+n]==raw[start+m*n:start+(m+1)*n]
                            continue
                        idx=np.flatnonzero(np.isin(own,[i]+[j for b,j in enumerate(peers) if m&(1<<b)]))
                        pred=predict(i,K[np.ix_(idx,idx)],Q[:,idx],modified[idx])
                        target=np.frombuffer(raw[left:left+n],dtype=np.uint8)
                        assert np.array_equal(pred,target),(name,i,r,env,m,int(sum(pred!=target)))
        pos+=16*56*n
        print(name,pos,flush=True)
    assert pos==len(raw)


if __name__=="__main__":
    main()
