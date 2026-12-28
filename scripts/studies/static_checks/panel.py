"""Release only historical labels to the check selection procedure."""
from dataclasses import dataclass
from hashlib import sha256
import csv
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
COLUMNS = range(16)
LEVELS = ("easy","medium","hard")
CELLS = range(6)
METHODS = ("raw","first","central","private","shared","shift","full","pooled")


@dataclass(frozen=True)
class Check:
    date: str
    level: str
    model: int
    a: int
    b: int
    cell: int


def read():
    meta = json.loads((HERE/"source.json").read_bytes())
    for name in ("checks","verdicts"):
        assert sha256((HERE/(name+".csv")).read_bytes()).hexdigest()==meta[name]
    table, labels = {}, {}
    with (HERE/"checks.csv").open(encoding="utf8") as f:
        for r in csv.DictReader(f):
            i = int(r["model"])
            key = r["id"],i
            a,b,z,n,ok = [int(r[k]) for k in ("first","central","supported","parsed","compliant")]
            cell = 2*LEVELS.index(r["level"])+z
            assert key not in table and z in (0,1) and 0 <= a <= b < 10 and 0 <= ok <= n <= 10
            assert n or not (a or b or z)
            table[key] = Check(r["date"],r["level"],i,a,b,cell)
    with (HERE/"verdicts.csv").open(encoding="utf8") as f:
        for r in csv.DictReader(f):
            key = r["id"],int(r["model"])
            assert key not in labels
            assert len(r["passMask"])==10 and set(r["passMask"]) <= set("01")
            labels[key] = tuple(map(int,r["passMask"]))
    assert len(meta["models"])==16 and set(table)==set(labels)
    ids = {q for q,i in table}
    assert len(table)==880*16 and len(ids)==880
    for q in ids:
        assert len({(table[q,i].date,table[q,i].level) for i in COLUMNS})==1
    train = {k:r for k,r in table.items() if r.date<"2024-01-01"}
    test = {k:r for k,r in table.items() if k not in train}
    assert len(train)==326*16 and len(test)==554*16 and len({r.date for r in test.values()})==64
    return meta,train,test,{k:labels[k] for k in train},{k:labels[k] for k in test}


def allocate(train):
    return sorted({q for q,i in train},key=lambda q:sha256(("aen37/"+q).encode()).digest())


def packet(train, outcomes, keys):
    rows = [[0,0,0] for _ in CELLS]
    for k in keys:
        check = train[k]
        assert check.date < "2024-01-01"
        if check.a == check.b:
            continue
        values = rows[check.cell]
        a,b = outcomes[k][check.a],outcomes[k][check.b]
        values[0] += b > a
        values[1] += b < a
        values[2] += 1
    return rows


def aggregate(packets):
    return [[sum(p[c][k] for p in packets) for k in range(3)] for c in CELLS]


def policy(rows):
    return tuple(100*g-150*l-m>0 for g,l,m in rows)


def fit(train, outcomes):
    assert set(outcomes)==set(train)
    order = allocate(train)
    full = [policy(packet(train,outcomes,[(q,i) for q in order])) for i in COLUMNS]
    configs = []
    for r in COLUMNS:
        keys = [(q,(j+r)%16) for j,q in enumerate(order)]
        local = [[k for k in keys if k[1]==i] for i in COLUMNS]
        assert sorted(map(len,local))==[20]*10+[21]*6
        packets = [packet(train,outcomes,history) for history in local]
        pooled = packet(train,outcomes,keys)
        assert pooled == aggregate(packets)
        rotated = [p[-1:]+p[:-1] for p in packets]
        by_model = []
        for i in COLUMNS:
            sent = [p if j==i else rotated[j] for j,p in enumerate(packets)]
            by_model.append((policy(packets[i]),policy(aggregate(packets)),policy(aggregate(sent)),
                             full[i],policy(pooled)))
        configs.append((packets,by_model))
    return configs


def decide(check, rules):
    return (0,check.a,check.b,*(check.b if use[check.cell] else check.a for use in rules))
