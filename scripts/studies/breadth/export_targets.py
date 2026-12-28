"""Export test category indices after publishing the prediction lock."""
import gzip
from hashlib import sha256
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
CACHE = HERE.parents[2]/".work/study43"


def export():
    lock = json.loads((HERE/"lock.json").read_bytes())
    packed = gzip.decompress((HERE/"predictions.bin.gz").read_bytes())
    assert sha256(packed).hexdigest()==lock["sha256"]
    flow = json.loads((HERE/"flow.json").read_bytes())
    labels = json.loads((CACHE/"keys.json").read_bytes())
    assert list(labels)==list(flow)==list(lock["shape"])
    raw = bytearray()
    for code,(_,_,_,n) in lock["shape"].items():
        y = labels[code]
        assert len(y)==n==flow[code]["test"]["kept"]
        assert all(type(k) is int and 0<=k<flow[code]["classes"] for k in y)
        raw.extend(y)
    digest = sha256(raw).hexdigest()
    target,seal = HERE/"targets.bin.gz",HERE/"targets.sha256"
    if target.exists() or seal.exists():
        assert gzip.decompress(target.read_bytes())==raw
        assert seal.read_text().strip()==digest
    else:
        target.write_bytes(gzip.compress(bytes(raw),mtime=0))
        seal.write_text(digest+"\n",encoding="ascii",newline="\n")
    print(len(raw),digest)


if __name__=="__main__":
    export()
