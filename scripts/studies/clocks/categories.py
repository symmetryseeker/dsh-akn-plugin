"""Study 34. A factorial extension of the locked study 33 clocks."""
import json
from pathlib import Path
from functools import lru_cache
from collections import Counter, defaultdict
from policy import CATEGORIES, IDS, K, read, preferred, strongest, one_step
from replay import measure, display

HERE = Path(__file__).resolve().parent


def run():
    _, data = read()
    warm = [(c,-1) for c in CATEGORIES]
    total, transition = defaultdict(Counter), defaultdict(Counter)
    starts = {}
    @lru_cache(maxsize=None)
    def routes(keys):
        history = [data[k] for k in keys]
        pair = preferred(history)
        assert one_step(pair)
        return {"mean":(strongest(history),)*K, "pair":pair}

    for s in range(5):
        order = CATEGORIES[s:]+CATEGORIES[:s]
        stream = [(c,t) for c in order for t in range(10)]
        by_start = defaultdict(Counter)
        for t,key in enumerate(stream):
            for delay in (1,4):
                prefix = stream[:max(0,t+1-delay)]
                for update in ("fixed","update"):
                    if delay>1 and update=="fixed":
                        continue
                    visible = warm + (prefix if update=="update" else [])
                    for scope in ("global","category"):
                        history = tuple(sorted(x for x in visible if scope=="global" or x[0]==key[0]))
                        for kind,action in routes(history).items():
                            m = f"{scope}_{update}_{kind}"+(str(delay) if update=="update" else "")
                            value = measure(data[key],[action])
                            total[m].update(value)
                            by_start[m].update(value)
                            if t >= 10 and t%10 < 2:
                                transition[m].update(value)
        starts[order[0]] = {m:display(d)["V"] for m,d in by_start.items()}
    result = dict(overall={m:display(x) for m,x in total.items()},
                  transition={m:display(x) for m,x in transition.items()},byStart=starts)
    ref = json.loads((HERE/"summary.json").read_text())
    for split in ("overall","transition"):
        for m,old in (("category_fixed_mean","category"),("global_fixed_mean","global"),
                      ("global_update_pair1","long1"),("global_update_pair4","long4")):
            assert result[split][m]==ref[split][old]
        assert all(d["nonterminal"]==0 for d in result[split].values())
    return result


if __name__=="__main__":
    r=run()
    (HERE/"categories.json").write_text(json.dumps(r,indent=2)+"\n",encoding="utf-8",newline="\n")
    for m,x in sorted(r["overall"].items()):
        print(m,round(x["V"],3),round(r["transition"][m]["V"],3))
