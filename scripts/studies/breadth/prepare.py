"""Separate training feedback, blind queries and evaluator-only keys. No model calls."""
from collections import defaultdict
import gzip
from hashlib import sha256
import json
import unicodedata
from fetch import HERE,CACHE,REFS,verify

DATA = [k for k,r in REFS.items() if not r["model"]]
MODELS = [k for k,r in REFS.items() if r["model"]]+["word-tfidf"]
NODES = range(4)
POOLS = range(4)


def norm(text):
    return " ".join(unicodedata.normalize("NFKC",text).casefold().split())


def digest(x):
    return sha256(x.encode("utf8")).digest()


def raw(code,split):
    matches = [(f,pin) for f,pin in REFS[code]["files"].items() if split in f]
    assert len(matches)==1
    name,pin = matches[0]
    f = CACHE/code/name
    assert verify(f,pin)
    if name.endswith(".parquet"):
        import pyarrow.parquet as pq
        rows = pq.read_table(f,columns=["text","label"]).to_pylist()
    else:
        body = (gzip.decompress(f.read_bytes()) if name.endswith(".gz") else f.read_bytes()).decode("utf8")
        rows = json.loads(body) if body.startswith("[") else [json.loads(x) for x in body.splitlines()]
    return [(i,r["text"],str(r["label"])) for i,r in enumerate(rows)]


def clean(rows,blocked):
    accepted,seen = [],set()
    dropped = dict(empty=0,blocked=0,duplicate=0)
    for i,t,y in rows:
        key = norm(t)
        if not key:
            dropped["empty"]+=1
        elif key in blocked:
            dropped["blocked"]+=1
        elif key in seen:
            dropped["duplicate"]+=1
        else:
            seen.add(key)
            accepted.append((i,t,y))
    return accepted,seen,dict(raw=len(rows),kept=len(accepted),**dropped)


def save(path,obj):
    path.write_text(json.dumps(obj,ensure_ascii=False,separators=(",",":"))+"\n",encoding="utf8",newline="\n")


def prepare():
    tests,all_test,info = {},set(),{}
    for code in DATA:
        test,seen,flow = clean(raw(code,"test"),set())
        tests[code] = test
        info[code] = dict(test=flow,alsoInEarlierTest=len(seen&all_test))
        all_test.update(seen)
    labels = {}
    for code in DATA:
        training,_,flow = clean(raw(code,"train"),all_test)
        classes = sorted({y for _,_,y in training})
        ids = {y:i for i,y in enumerate(classes)}
        archive = defaultdict(list)
        source = {}
        for i,t,y in training:
            source[i] = (t,ids[y])
            archive[ids[y]].append(i)
        pools,union = [],set()
        for r in POOLS:
            owned = []
            for c in range(len(classes)):
                seq = sorted(archive[c],key=lambda j:digest(f"aen43/{code}/{r}/{j}"))
                count = min(32,len(seq)//4*4) if len(seq)>=4 else len(seq)
                for j,ix in enumerate(seq[:count]):
                    owned.append([ix,j%4])
                    union.add(ix)
            # Avoid label-ordered packets. The order within each class is
            # reconstructed from the original allocation key when required.
            owned.sort(key=lambda row:digest(f"aen43/{code}/{r}/{row[0]}"))
            pools.append(owned)
        indices = sorted(union)
        queries = tests[code]
        public = dict(ids=indices,train=[source[i][0] for i in indices],
                      tests=[t for _,t,_ in queries],pools=pools,nClasses=len(classes))
        save(CACHE/code/"visible.json",public)
        save(CACHE/code/"feedback.json",[source[i][1] for i in indices])
        labels[code] = [ids[y] for _,_,y in queries]
        info[code].update(train=flow,classes=len(classes),minTrain=min(map(len,archive.values())),
                          historyPerRound=len(pools[0]),uniqueHistory=len(indices),
                          testOrder=sha256(json.dumps([i for i,t,y in queries]).encode()).hexdigest())
        print(code,info[code],flush=True)
    save(CACHE/"keys.json",labels)
    (HERE/"flow.json").write_text(json.dumps(info,indent=2)+"\n",encoding="utf8",newline="\n")


if __name__=="__main__":
    prepare()
