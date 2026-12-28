"""Build label-separated, compact panels from two pinned public archives."""
from hashlib import sha256
from pathlib import Path
from urllib.request import urlopen
from zipfile import ZipFile
import gzip
import json

HERE = Path(__file__).resolve().parent
CACHE = HERE.parents[2]/".work/study40"
ARC = "399030444e0ab0cc8b4e199870fb20b863846f34"
REARC = "e5b7f1d06362a76f9d3b8c25154ff1fafca897ce"
ZIPS = {
    "arc": ("https://codeload.github.com/fchollet/ARC-AGI/zip/"+ARC,
            "c57507f289aa398fc22547901ee05af61c8e71e4fe6795b73ee4dd5795bd8950"),
    "rearc": ("https://raw.githubusercontent.com/michaelhodel/re-arc/"+REARC+"/re_arc.zip",
              "4a7c309499f450eb47c2117fa06f3c97fe741cf6e7912579c0b5b8cc759e9ac4")
}


def source(name):
    url,pin = ZIPS[name]
    f = CACHE/(name+".zip")
    if not f.exists():
        with urlopen(url,timeout=120) as stream:
            raw = stream.read()
        assert sha256(raw).hexdigest()==pin
        f.parent.mkdir(parents=True,exist_ok=True)
        f.write_bytes(raw)
    assert sha256(f.read_bytes()).hexdigest()==pin
    return ZipFile(f)


def encode(grid):
    assert grid and grid[0] and all(len(x)==len(grid[0]) for x in grid), (len(grid),[len(x) for x in grid][:10])
    assert all(type(v)==int and 0<=v<=9 for row in grid for v in row)
    return "/".join("".join(map(str,r)) for r in grid)


def pair(row):
    return [encode(row[k]) for k in ("input","output")]


def store(name,data):
    raw = json.dumps(data,separators=(",",":"),sort_keys=True).encode()
    path = HERE/(name+".json.gz")
    if not path.exists() or gzip.decompress(path.read_bytes())!=raw:
        path.write_bytes(gzip.compress(raw,mtime=0))
    return sha256(raw).hexdigest()


def main():
    bank,omitted = {},{}
    panels = {"repeat":{},"transfer":{}}
    labels = {"repeat":{},"transfer":{}}
    def add(phase,family,examples,tests):
        x,y = zip(*tests)
        panels[phase].setdefault(family,[]).append([examples,list(x)])
        labels[phase].setdefault(family,[]).append(list(y))

    with source("rearc") as z:
        names = sorted(n for n in z.namelist() if n.startswith("re_arc/tasks/") and n.endswith(".json"))
        assert len(names)==400
        for path in names:
            f = Path(path).stem
            raw = json.loads(z.read(path))
            assert len(raw)==1000
            used,subset = set(),[]
            for j in sorted(range(1000),key=lambda k:sha256(f"aen40/{f}/{k}".encode()).digest()):
                try:
                    x,y = pair(raw[j])
                except AssertionError as exc:
                    raise ValueError((f,j,exc.args)) from None
                if max(len(raw[j][a]) for a in ("input","output"))>30 or max(len(raw[j][a][0]) for a in ("input","output"))>30:
                    print("extended",f,j,[(len(raw[j][a]),len(raw[j][a][0])) for a in ("input","output")])
                if x not in used:
                    used.add(x)
                    subset.append([x,y])
                    if len(subset)==28:
                        break
            if len(subset)<28:
                omitted[f] = len(subset)
                continue
            bank[f] = subset[:8]
            for start in range(8,28,5):
                add("repeat",f,subset[start:start+3],subset[start+3:start+5])
    with source("arc") as z:
        for path in sorted(z.namelist()):
            if "/data/evaluation/" not in path or not path.endswith(".json"):
                continue
            task = json.loads(z.read(path))
            add("transfer",Path(path).stem,list(map(pair,task["train"])),list(map(pair,task["test"])))
    assert len(panels["transfer"])==400 and not (set(bank)&set(panels["transfer"]))
    known = {x for rows in bank.values() for x,y in rows}
    overlap = {}
    for phase,tasks in panels.items():
        demos = {x for rounds in tasks.values() for examples,_ in rounds for x,y in examples}
        queries = [x for rounds in tasks.values() for _,tests in rounds for x in tests]
        overlap[phase] = dict(families=len(tasks),queries=len(queries),uniqueQueries=len(set(queries)),
                              queriesSeenInHistory=sum(x in known for x in queries),
                              queriesSeenInAnyDemo=sum(x in demos for x in queries),
                              demosSeenInHistory=len(demos&known))
    assert overlap["transfer"]["queries"]==419
    meta = dict(sources=ZIPS,omitted=omitted,overlap=overlap,uniqueHistoryInputs=len(known),
                historyInputs=8*len(bank),acrossPanelInputs=len(
                    {x for rounds in panels["repeat"].values() for ex,tests in rounds for x in [*tests,*(a for a,b in ex)]} &
                    {x for rounds in panels["transfer"].values() for ex,tests in rounds for x in [*tests,*(a for a,b in ex)]}))
    for name,data in (("history",bank),("queries",panels),("labels",labels)):
        meta[name] = store(name,data)
    (HERE/"source.json").write_text(json.dumps(meta,indent=2)+"\n",encoding="utf8",newline="\n")
    print(overlap,omitted)


if __name__=="__main__":
    main()
