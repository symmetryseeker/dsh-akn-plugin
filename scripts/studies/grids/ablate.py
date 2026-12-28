"""Generate matched deletions for two within-family panels without test answers."""
import csv
import gzip
from hashlib import sha256
import json
from blind import (HERE, NODES, data, descriptor, grid, messages, orders, rank, pick,
                   select, write_json)
from programs import PROGRAMS


def panel():
    content = gzip.decompress((HERE/"natural.json.gz").read_bytes())
    assert sha256(content).hexdigest()==json.loads((HERE/"original.json").read_bytes())["natural"]
    return json.loads(content)


def blind_ablation():
    lock = json.loads((HERE/"lock.json").read_bytes())
    source = (HERE/"messages.json").read_bytes()
    assert sha256(source).hexdigest()==lock["messages.json"]
    cards = json.loads(source)["cards"]
    router = orders(cards)
    verified = [r for r in cards if r[-1]]
    owners = {r[0]:r[1] for r in verified}
    assert len(owners)==len(verified)==28 and list(PROGRAMS)==json.loads(source)["programs"]
    saved = gzip.decompress((HERE/"trace.json.gz").read_bytes())
    assert sha256(saved).hexdigest()==lock["trace"]
    repeat = {(f,n):t for p,f,n,t in json.loads(saved) if p=="repeat"}
    traces = []
    with (HERE/"deletions.csv").open("w",encoding="utf8",newline="") as fp:
        w = csv.writer(fp,lineterminator="\n")
        w.writerow(["phase","family","episode","node","owner","P","S","Pminus","Sminus",
                    "full","other"])
        for phase,tasks in (("repeat",data("queries")["repeat"]),("natural",panel())):
            for f,episodes in sorted(tasks.items()):
                for n,(ex,inputs) in enumerate(episodes):
                    demos = [(grid(x),grid(y)) for x,y in ex]
                    desc = descriptor(demos)
                    if phase=="natural":
                        trace = select("transfer",f,demos,[grid(x) for x in inputs],router)
                        trace.pop("actions")
                        traces.append([f,trace])
                    else:
                        trace = repeat[f,n]
                    eligible = set(trace["passed"])
                    d = router(desc,f)
                    owner = owners.get(f,-1)
                    def act(order,k=8):
                        slot,attempts = pick(order,eligible,k)
                        return f"{slot}/{attempts}"
                    def remove(excluded,node=None):
                        entries = messages(r for r in verified if r[0]!=excluded and
                                           (node is None or r[1]==node))
                        return act(rank(entries,desc))
                    full = act(tuple(range(len(PROGRAMS))),len(PROGRAMS))
                    s,sm = act(d["shared"]),act(d["exclude"])
                    assert sm==remove(f)
                    other = [remove(r[0]) for r in verified if r[0]!=f] if owner>=0 else [s]
                    assert owner>=0 or sm==s
                    for i in NODES:
                        p = act(d["private"][i])
                        pm = remove(f,i)
                        assert i==owner or p==pm
                        w.writerow([phase,f,n,i,owner,p,s,pm,sm,full,";".join(other)])
    trace = json.dumps(traces,separators=(",",":")).encode()
    path = HERE/"natural-trace.json.gz"
    if not path.exists() or gzip.decompress(path.read_bytes())!=trace:
        path.write_bytes(gzip.compress(trace,mtime=0))
    write_json("deletion-lock",dict(trace=sha256(trace).hexdigest(),
                                    actions=sha256((HERE/"deletions.csv").read_bytes()).hexdigest()))


if __name__=="__main__":
    blind_ablation()
