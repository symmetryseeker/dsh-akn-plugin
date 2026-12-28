"""Build the blind intervention tensor and receiver audits without importing any test categories."""
from hashlib import sha256
import gzip
import json
from classify import load,decide,np,MODELS
from fetch import HERE,ROOT,NAMES

SCENARIOS=("clean","shifted","forecast")


def build():
    back=(ROOT/"back.json").read_bytes()
    assert sha256(back).hexdigest()==json.loads((HERE/"exchange.json").read_bytes())["readback"]
    book=json.loads(back)
    inputs=json.loads((HERE/"inputs.json").read_bytes())
    assert list(book)==list(inputs)==NAMES
    pending=bytearray()
    audits={}
    for name,streams in book.items():
        data,index,X=load(name)
        full=X[len(index):]
        c=data["classes"]
        assert c==len(inputs[name]["counts"]) and len(full)==inputs[name]["uniqueTest"]
        groups=audits[name]=[]
        for i in range(4):
            peers=[j for j in range(4) if i!=j]
            for r,pool in enumerate(data["pools"]):
                items={k:(owner,g,y) for owner,stream in enumerate(streams) for t,k,g,y in stream if t==r}
                assert len(items)==len(pool)
                assert all(items[k][0]==j for k,j in pool)
                H=X[[index[k] for k,j in pool]]
                owners,guesses,truth=np.array([items[k] for k,j in pool],dtype=int).T
                assert min(guesses)>=0 and max(guesses)<c
                local=owners==i
                assert all(np.array_equal(np.bincount(truth[owners==j]),np.bincount(truth[local])) for j in peers)
                count=np.bincount(truth[local],minlength=c).tolist()
                assert min(count)>=2
                group=dict(count=count,errors=[],reviews=[])
                # Delivery forms are indexed as verified, shifted and sender's own forecast.
                for j in peers:
                    sel=owners==j
                    group["errors"].append(int((guesses[sel]!=truth[sel]).sum()))
                    reviews=[]
                    for arr in (truth[sel],(truth[sel]+1)%c,guesses[sel]):
                        pred=decide(i,H[sel],arr,H[local])
                        good=truth[local][pred==truth[local]]
                        reviews.append(np.bincount(good,minlength=c).tolist())
                    group["reviews"].append(reviews)
                groups.append(group)
                cache={}
                for scenario,sources in ((0,[-1]),(1,range(3)),(2,range(3))):
                    for pos in sources:
                        labels=truth.copy()
                        if scenario:
                            sel=owners==peers[pos]
                            labels[sel]=((truth[sel]+1)%c if scenario==1 else guesses[sel])
                        for mask in range(8):
                            state=tuple((scenario if k==pos else 0) if mask>>k&1 else -1 for k in range(3))
                            if state not in cache:
                                keep=local.copy()
                                for b,peer in zip(state,peers):
                                    if b>=0:
                                        keep|=owners==peer
                                pred=decide(i,H[keep],labels[keep],full)
                                assert len(pred)==len(full) and min(pred)>=0 and max(pred)<c
                                cache[state]=pred.astype(np.uint8).tobytes()
                            pending.extend(cache[state])
                assert len(cache)==32
        print(name,len(pending),flush=True)
    assert len(pending)==sum(s["uniqueTest"] for s in inputs.values())*16*7*8
    dest=HERE/"predict.gz"
    if not dest.exists() or gzip.decompress(dest.read_bytes())!=pending:
        dest.write_bytes(gzip.compress(bytes(pending),mtime=0))
    (HERE/"reviews.json").write_text(json.dumps(audits,separators=(",",":"))+"\n",encoding="utf8",newline="\n")
    lock=dict(models=MODELS,scenarios=SCENARIOS,bytes=len(pending),sha256=sha256(pending).hexdigest(),
              versions={k:sha256((HERE/k).read_bytes().replace(b"\r\n",b"\n")).hexdigest()
                        for k in ("reviews.json","exchange.json","inputs.json")})
    (HERE/"lock.json").write_text(json.dumps(lock,indent=2)+"\n",encoding="utf8",newline="\n")


if __name__=="__main__":
    build()
