"""Optional reconstruction of the original training tasks, never used in card learning."""
import json
from blind import data,write_json
from pack import source,store,pair


if __name__=="__main__":
    queries,labels = {},{}
    with source("arc") as z:
        for path in sorted(z.namelist()):
            if "/data/training/" not in path or not path.endswith(".json"):
                continue
            f = path.split("/")[-1][:-5]
            task = json.loads(z.read(path))
            x,y = zip(*map(pair,task["test"]))
            queries[f] = [[list(map(pair,task["train"])),list(x)]]
            labels[f] = [list(y)]
    bank = data("history")
    assert set(queries)==set(bank) and len(bank)==400
    known = {x for rows in bank.values() for x,y in rows}
    demos = [x for episodes in queries.values() for examples,_ in episodes for x,y in examples]
    tests = [x for episodes in queries.values() for _,xs in episodes for x in xs]
    overlap = dict(tests=len(tests),examples=len(demos),uniqueTests=len(set(tests)),
                   testsInHistory=sum(x in known for x in tests),
                   testsInDemos=sum(x in set(demos) for x in tests),
                   demosInHistory=sum(x in known for x in demos))
    write_json("original",dict(overlap=overlap,natural=store("natural",queries),keys=store("keys",labels)))
    print(overlap)
