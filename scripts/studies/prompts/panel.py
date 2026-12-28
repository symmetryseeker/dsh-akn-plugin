"""Fixed subject partition and independent in-subject pilot allocations."""
from hashlib import sha256
from pathlib import Path
import json

HERE = Path(__file__).resolve().parent
META = json.loads((HERE/"source.json").read_text())
NAMES = META["models"]
MODELS = range(15)
TEMPLATES = range(100)
REPEATS = range(32)


def digest(key):
    return sha256(key.encode("utf8")).digest()


ORDER = sorted(META["subjects"], key=lambda s:digest("aen35/dev/"+s))
DEV, TEST = ORDER[:12], ORDER[12:]


def read():
    raw = (HERE/"outcomes.bin").read_bytes()
    assert sha256(raw).hexdigest()==META["sha256"]
    assert len(NAMES)==15 and len(TEST)==45
    pos, matrices = 0, {}
    for s,n in META["subjects"].items():
        size = (n+7)//8
        matrices[s] = []
        for _ in MODELS:
            rows = [int.from_bytes(raw[i:i+size],"little") for i in range(pos,pos+size*100,size)]
            assert max(rows).bit_length()<=n
            matrices[s].append(rows)
            pos += size*100
    assert pos==len(raw)
    return matrices


def masks(s,r):
    n=META["subjects"][s]
    order=sorted(range(n),key=lambda j:digest(f"aen35/{s}/{r}/{j}"))
    pilots = [sum(1<<x for x in order[4*i:4*i+4]) for i in MODELS]
    held=((1<<n)-1)^sum(pilots)
    assert held.bit_count()==n-60 and all(v.bit_count()==4 and not (v&held) for v in pilots)
    return pilots,held


def family(name):
    if name.startswith(("codellama","meta_llama")):
        return "llama"
    if name.startswith(("mistralai","ibm_mistralai")):
        return "mistral"
    return name.split("_")[0]


def local_stats(matrix,pilots):
    return [[(v&pilots[m]).bit_count() for v in matrix[m]] for m in MODELS]
