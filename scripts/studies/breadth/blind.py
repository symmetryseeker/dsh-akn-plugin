"""Freeze predictions with no evaluator import or access to held-out answers."""
import gzip
from hashlib import sha256
import json
from time import perf_counter
from agent import DATA,CACHE,MODELS,NODES,POOLS,load,gram,predict,np
from fetch import HERE

ARMS = ("P","S","M","G","R","C")


def labels(records,i,c):
    keys,owners,raw,reviewed = np.array(records,dtype=int).T
    own = owners==i
    k = np.bincount(reviewed[own],minlength=c)
    slots = np.zeros(c,dtype=int)
    small = np.zeros(len(keys),dtype=bool)
    for j,y in enumerate(reviewed):
        if slots[y]<k[y]:
            small[j]=True
            slots[y]+=1
    assert np.array_equal(slots,k)
    assert own.sum()==small.sum()
    return {"P":np.where(own,reviewed,-1),"S":reviewed,
            "M":np.where(small,reviewed,-1),"G":np.where(own,reviewed,raw),
            "R":np.where(own,reviewed,(reviewed+1)%c)}


def main():
    receipt = json.loads((HERE/"exchange.json").read_bytes())
    payload = (CACHE/"readback.json").read_bytes()
    assert sha256(payload).hexdigest()==receipt["readback"]
    book = json.loads(payload)
    assert list(book)==DATA
    raw = bytearray()
    shape={}
    for code in DATA:
        start = perf_counter()
        root = CACHE/code
        central = np.array(json.loads((root/"feedback.json").read_bytes()))
        for i in NODES:
            visible,idx,X = load(code,i)
            own = json.loads((root/f"sender-{i}.json").read_bytes())
            n,c = len(visible["tests"]),visible["nClasses"]
            assert n+len(idx)==X.shape[0] and c<256
            shape[code] = [len(NODES),len(POOLS),len(ARMS),n]
            T = X[len(idx):]
            for r in POOLS:
                items = book[code][r]
                assert [row[:2] for row in items]==visible["pools"][r]
                assert [[k,g,y] for k,node,g,y in items if node==i]==own[r]
                ix = [idx[row[0]] for row in items]
                assert len(set(ix))==len(items)
                H = X[ix]
                K,Q = gram(H,H),gram(T,H)
                results = {}
                for a,values in labels(items,i,c).items():
                    if a in ("P","M"):
                        keep = values>=0
                        results[a]=predict(K[keep][:,keep],Q[:,keep],values[keep])
                    else:
                        results[a]=predict(K,Q,values)
                # Independent access path to the training data, with identical
                # features, ordering and arithmetic. Never supplies labels to S.
                results["C"]=predict(K,Q,central[ix])
                assert np.array_equal(results["C"],results["S"])
                assert np.array_equal(central[ix],[row[3] for row in items])
                for a in ARMS:
                    pred=results[a]
                    assert pred.shape==(n,) and pred.min()>=0 and pred.max()<c
                    raw.extend(pred.astype("uint8").tobytes())
                del K,Q
        print(code,len(raw),round(perf_counter()-start,2),flush=True)
    assert len(raw)==sum(np.prod(d) for d in shape.values())
    dest = HERE/"predictions.bin.gz"
    if not dest.exists() or gzip.decompress(dest.read_bytes())!=raw:
        dest.write_bytes(gzip.compress(bytes(raw),mtime=0))
    lock = dict(shape=shape,models=MODELS,arms=ARMS,bytes=len(raw),
                sha256=sha256(raw).hexdigest(),exchange=receipt["readback"],
                versions={name:sha256((HERE/name).read_bytes().replace(b"\r\n",b"\n")).hexdigest()
                          for name in ("flow.json","refs.json","exchange.json")})
    (HERE/"lock.json").write_text(json.dumps(lock,indent=2)+"\n",encoding="utf8",newline="\n")
    print(lock["sha256"])


if __name__=="__main__":
    main()
