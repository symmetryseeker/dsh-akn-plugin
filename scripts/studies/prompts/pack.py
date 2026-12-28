"""Pack correctness bits with no question text, model outputs, credentials or labels."""
from hashlib import sha256
import json
import numpy as np
import pyarrow.parquet as pq
from fetch import HERE, ROOT, REV, NAME, manifest

def main():
    files = manifest()
    names = sorted({p.split("/")[1].split("-00000")[0] for p in files})
    subjects = sorted({p.split("/")[0] for p in files})
    assert len(names)==15 and len(subjects)==57
    packed = bytearray()
    sizes = {}
    for subject in subjects:
        for name in names:
            key = f"{subject}/{name}-00000-of-00001.parquet"
            f = ROOT/"data"/key
            if sha256(f.read_bytes()).hexdigest() != files[key]:
                raise ValueError(key)
            table = pq.read_table(f)
            n = len(table.column_names)
            assert table.column_names == [f"example_{i}" for i in range(n)]
            assert table.num_rows==100 and n==sizes.setdefault(subject,n) and n>60
            x = np.stack([v.to_numpy() for v in table.columns], axis=1)
            assert ((x==0)|(x==1)).all()
            packed.extend(np.packbits(x,axis=1,bitorder="little").tobytes())
    assert sum(sizes.values())==14042
    meta = dict(source=NAME,revision=REV,files=sha256(json.dumps(files,sort_keys=True).encode()).hexdigest(),
                sha256=sha256(packed).hexdigest(),models=names,subjects=sizes)
    (HERE/"outcomes.bin").write_bytes(packed)
    (HERE/"source.json").write_text(json.dumps(meta,indent=2)+"\n",encoding="utf-8",newline="\n")
    print("Packed",len(files),"matrices",len(packed),"bytes")


if __name__=="__main__":
    main()
