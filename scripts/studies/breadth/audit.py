"""Study 44. Generate three-source interventions and local audit counts, without test labels."""
import gzip
from hashlib import sha256
from itertools import product
import json
from agent import np,gram,predict,load,CACHE,NODES
from fetch import HERE


def assess(K,own_idx,local_labels,peer_idx,delivered,c):
    guesses=predict(K[np.ix_(peer_idx,peer_idx)],K[np.ix_(own_idx,peer_idx)],delivered)
    n=np.bincount(local_labels,minlength=c)
    good=np.bincount(local_labels[guesses==local_labels],minlength=c)
    assert len(n)==c and (n>0).all()
    return good.tolist(),n.tolist()


def build():
    lock=json.loads((HERE/"lock.json").read_bytes())
    tensor=gzip.decompress((HERE/"predictions.bin.gz").read_bytes())
    exchange=(CACHE/"readback.json").read_bytes()
    assert sha256(tensor).hexdigest()==lock["sha256"]
    assert sha256(exchange).hexdigest()==lock["exchange"]
    book=json.loads(exchange)
    pos=0
    out=bytearray()
    audit={}
    masks=list(product(range(3),repeat=3))
    for code,(m,r,a,n) in lock["shape"].items():
        audit[code]=[]
        for i in NODES:
            visible,idx,X=load(code,i)
            c=visible["nClasses"]
            T=X[len(idx):]
            assert T.shape[0]==n
            for t in range(r):
                rows=book[code][t]
                assert [row[:2] for row in rows]==visible["pools"][t]
                ids,owner,_,verified=np.asarray(rows,dtype=int).T
                assert len(np.unique(ids))==len(ids)
                H=X[[idx[k] for k in ids]]
                K,Q=gram(H,H),gram(T,H)
                peers=[j for j in NODES if j!=i]
                assert np.all(np.bincount(owner)==len(owner)//4)
                private=np.flatnonzero(owner==i)
                deliveries={}
                audits=[]
                for j in peers:
                    subset=np.flatnonzero(owner==j)
                    counts=[]
                    for status in [1,2]:
                        delivered=(verified[subset]+status-1)%c
                        deliveries[j,status]=(subset,delivered)
                        good,totals=assess(K,private,verified[private],subset,delivered,c)
                        counts.append(good)
                    audits.append(counts)
                audit[code].append(dict(size=totals,correct=audits))
                for mask in masks:
                    values=np.where(owner==i,verified,-1)
                    for j,state in zip(peers,mask):
                        if state:
                            ix,delivered=deliveries[j,state]
                            values[ix]=delivered
                    keep=values>=0
                    pred=predict(K[keep][:,keep],Q[:,keep],values[keep])
                    assert pred.min()>=0 and pred.max()<c
                    raw=pred.astype("uint8").tobytes()
                    if len(set(mask))==1:
                        arm=("P","S","R")[mask[0]]
                        start=pos+lock["arms"].index(arm)*n
                        assert raw==tensor[start:start+n]
                    out.extend(raw)
                pos+=a*n
        print(code,len(out),flush=True)
    assert len(tensor)==pos and len(out)*6==len(tensor)*27
    meta=dict(study43=lock["sha256"],bytes=len(out),sha256=sha256(out).hexdigest(),audit=audit)
    f=HERE/"interventions.bin.gz"
    if not f.exists() or gzip.decompress(f.read_bytes())!=out:
        f.write_bytes(gzip.compress(bytes(out),mtime=0))
    (HERE/"audits.json").write_text(json.dumps(meta,separators=(",",":"))+"\n",encoding="utf8",newline="\n")


if __name__=="__main__":
    build()
