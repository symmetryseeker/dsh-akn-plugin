"""After the prediction lock, export the held-out zero-based public class indices."""
import gzip
from hashlib import sha256
import json
from fetch import HERE,ROOT


def export():
    inputs=json.loads((HERE/"inputs.json").read_bytes())
    lock=json.loads((HERE/"lock.json").read_bytes())
    assert sha256(gzip.decompress((HERE/"predict.gz").read_bytes())).hexdigest()==lock["sha256"]
    rows=json.loads((ROOT/"evaluation.json").read_bytes())
    assert list(rows)==list(inputs)
    result=bytearray()
    for name,labels in rows.items():
        assert len(labels)==inputs[name]["uniqueTest"]
        assert all(0<=y<len(inputs[name]["counts"]) for y in labels)
        result.extend(labels)
    data,seal=HERE/"target.gz",HERE/"target.sha256"
    digest=sha256(result).hexdigest()
    if data.exists() or seal.exists():
        assert gzip.decompress(data.read_bytes())==result and seal.read_text().strip()==digest
    else:
        data.write_bytes(gzip.compress(bytes(result),mtime=0))
        seal.write_text(digest+"\n",encoding="ascii",newline="\n")
    print(len(result),digest)


if __name__=="__main__":
    export()
