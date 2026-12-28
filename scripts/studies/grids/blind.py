"""Learn and route executable recipes with no access to evaluation labels."""
from collections import Counter
import csv
import gzip
from hashlib import sha256
import json
from pathlib import Path

from programs import PROGRAMS, run

HERE = Path(__file__).resolve().parent
NODES = range(4)
BUDGETS = (1,4,8,16,32)
IDS = tuple(range(len(PROGRAMS)))
PHASES = ("repeat","transfer")
VIEWS = ("static","unchecked","provisional","frequency","central","exhaustive")
MODES = tuple(f"{prefix}{k}" for prefix in ("P","S") for k in BUDGETS)+VIEWS+("exclude",)
WEIGHTS = (4,2,1)


def data(name):
    assert name in ("history","queries")
    raw = gzip.decompress((HERE/(name+".json.gz")).read_bytes())
    assert sha256(raw).hexdigest()==json.loads((HERE/"source.json").read_bytes())[name]
    return json.loads(raw)


def write_json(name,obj):
    (HERE/(name+".json")).write_text(json.dumps(obj,indent=2)+"\n",encoding="utf8",newline="\n")


def grid(s):
    return tuple(s.split("/"))


def descriptor(examples):
    keys = []
    for x,y in examples:
        a,b = (len(x),len(x[0])),(len(y),len(y[0]))
        shape = ("same" if a==b else "grow" if a[0]<=b[0] and a[1]<=b[1] else
                 "shrink" if a[0]>=b[0] and a[1]>=b[1] else "mixed")
        src,dst = set("".join(x)),set("".join(y))
        keys.append((shape,str(min(3,len(dst))),"new" if dst-src else "known"))
    return tuple(v[0] if len(set(v))==1 else "*" for v in zip(*keys))


def matches(i,examples,limit):
    return all(run(x,PROGRAMS[i],limit)==y for x,y in examples)


def learn(history):
    cards = []
    keys = sorted(history,key=lambda f:sha256(("aen40/owner/"+f).encode()).digest())
    for pos,f in enumerate(keys):
        examples = [(grid(x),grid(y)) for x,y in history[f]]
        i = next((j for j in IDS if matches(j,examples[:4],40)),None)
        if i is not None:
            # Family and owner are audit fields, excluded from scoring messages.
            cards.append((f,pos%4,i,descriptor(examples[:4]),matches(i,examples[4:],40)))
    return cards


def messages(cards):
    return [(i,desc) for _,_,i,desc,_ in cards]


def rank(entries,desc,frequency=False):
    totals,peaks = Counter(),Counter()
    high = {}
    for i,signature in entries:
        score = 0 if frequency else sum(w for w,a,b in zip(WEIGHTS,signature,desc) if a==b)
        totals[i]+=1
        if score>high.get(i,-1):
            peaks[i]=0
            high[i]=score
        if score==high[i]:
            peaks[i]+=1
    return tuple(sorted(IDS,key=lambda i:(-high.get(i,-1),-peaks[i],-totals[i],i)))


def orders(cards):
    verified = [r for r in cards if r[-1]]
    by_node = [messages([r for r in verified if r[1]==i]) for i in NODES]
    pooled = [card for group in by_node for card in group]
    cache = {}
    def build(desc,f):
        if desc not in cache:
            shared = rank(pooled,desc)
            central = rank(messages(verified),desc)
            assert central==shared
            cache[desc] = dict(shared=shared,central=central,
                               private=[rank(r,desc) for r in by_node],
                               frequency=rank(pooled,desc,True),provisional=rank(messages(cards),desc))
        without = rank(messages([r for r in verified if r[0]!=f]),desc) if f else cache[desc]["shared"]
        return dict(cache[desc],exclude=without)
    return build


def prediction(i,inputs,limit):
    results = [run(x,PROGRAMS[i],limit) for x in inputs]
    if None in results:
        return None
    return ["/".join(rows) for rows in results]


def pick(order,eligible,k):
    for j,i in enumerate(order[:k],1):
        if i in eligible:
            return i,j
    return -1,k


def select(phase,f,examples,inputs,router):
    limit = 40 if phase=="repeat" else 30
    desc = descriptor(examples)
    d = router(desc,f if phase=="repeat" else None)
    # The preview of all local checks supports the fixed full-library control.
    # Prefix policies receive only their own sequential accept/reject results.
    allowed = {}
    for i in IDS:
        if matches(i,examples,limit):
            ans = prediction(i,inputs,limit)
            if ans is not None:
                allowed[i] = ans
    fallback = ["/".join(x) for x in inputs]
    unchecked = (-1,8)
    raw = {}
    for j,i in enumerate(d["shared"][:8],1):
        ans = prediction(i,inputs,limit)
        if ans is not None:
            unchecked = (i,j)
            raw[i] = ans
            break
    common = dict(static=pick(IDS,allowed,8),unchecked=unchecked,exhaustive=pick(IDS,allowed,len(IDS)))
    for name in ("central","frequency","provisional","exclude"):
        common[name] = pick(d[name],allowed,8)
    for k in BUDGETS:
        common["S"+str(k)] = pick(d["shared"],allowed,k)
    assert common["S8"]==common["central"]
    out = []
    for receiver in NODES:
        actions = {**common,**{"P"+str(k):pick(d["private"][receiver],allowed,k) for k in BUDGETS}}
        out.append([actions[m] for m in MODES])
    return dict(desc=desc,passed=sorted(allowed),outputs={-1:fallback,**allowed,**raw},actions=out)


def blind():
    history = data("history")
    panels = data("queries")
    cards = learn(history)
    write_json("messages",dict(programs=PROGRAMS,cards=cards))
    router = orders(cards)
    trace = []
    with (HERE/"actions.csv").open("w",encoding="utf8",newline="") as fp:
        writer = csv.writer(fp,lineterminator="\n")
        writer.writerow(["phase","family","episode","receiver",*MODES])
        for phase in PHASES:
            for f,episodes in sorted(panels[phase].items()):
                for n,(demos,inputs) in enumerate(episodes):
                    examples = [(grid(x),grid(y)) for x,y in demos]
                    result = select(phase,f,examples,[grid(x) for x in inputs],router)
                    for receiver,choices in enumerate(result.pop("actions")):
                        writer.writerow([phase,f,n,receiver,*(f"{i}/{k}" for i,k in choices)])
                    trace.append([phase,f,n,result])
    raw = json.dumps(trace,separators=(",",":")).encode()
    tracefile = HERE/"trace.json.gz"
    # Compression headers and zlib output can vary across platforms.
    if not tracefile.exists() or gzip.decompress(tracefile.read_bytes())!=raw:
        tracefile.write_bytes(gzip.compress(raw,mtime=0))
    write_json("lock",dict(trace=sha256(raw).hexdigest(),**{
        name:sha256((HERE/name).read_bytes()).hexdigest()
        for name in ("messages.json","actions.csv")}))
    print(len(PROGRAMS),"programs",len(cards),"provisional",sum(c[-1] for c in cards),"verified",len(trace),"episodes")


if __name__=="__main__":
    blind()
