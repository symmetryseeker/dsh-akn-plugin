"""Frozen dev-only baseline. Scores all pull candidates on choice and only the winner on screen."""
from fractions import Fraction as Q
import json
import sys
from prepare import HERE, require, inventory, digest
from receiver import Receiver, RULES, differs


def score(model, blocks, rules):
    totals = {rule: dict(correct=0, read=0, fixed=0, lost=0, net=Q(0)) for rule in rules}
    trace = []
    for p, pool in enumerate(blocks):
        size = sum(len(frames) for _, _, frames in pool)
        k = 0
        for _, turns, frames in pool:
            for i, service, ref in frames:
                now, selected, offer = model.choose(service, turns, i)
                # One classifier call on screen. Never score the intervention.
                predicted = {rule: model.predict(service, now, selected[rule]) for rule in rules}
                truth = ref["state"]["active_intent"].lower()
                require(truth in [s.lower() for s in model.labels[service]], "Unknown reference")
                for rule in rules:
                    passed = int(predicted[rule].lower() == truth)
                    card = selected[rule]
                    read = int(card is not None)
                    lag = i-card[0] if read else 0
                    totals[rule]["correct"] += passed
                    totals[rule]["read"] += read
                    if len(rules) > 1:
                        base = int(predicted["none"].lower() == truth)
                        fixed, lost = int(passed > base), int(passed < base)
                        totals[rule]["fixed"] += fixed
                        totals[rule]["lost"] += lost
                        totals[rule]["net"] += Q(1000*fixed - 1500*lost - 3*read, size)
                        trace.append((p,k,rule,passed,lag))
                    else:
                        trace.append((p,k,passed,lag,i-offer[0] if offer else 0,int(differs(card,offer))))
                k += 1
        require(k == size, "Incomplete pool")
    return totals, trace


def run():
    lock, labels, blocks = inventory()
    require(json.loads((HERE/"inputs.json").read_text(encoding="utf8")) == lock, "Changed design or data")
    model = Receiver(labels).fit(blocks["fit"])
    totals, choice = score(model,blocks["choice"],RULES)
    winner = max(RULES,key=lambda rule: totals[rule]["net"])
    for t in totals.values():
        t["net"] = str(t["net"]/len(blocks["choice"]))
    scores, rows = score(model,blocks["screen"],[winner])
    screen = scores[winner]
    return {
        "phase": "dev-pull-only", "lock": digest(lock), "winner": winner,
        "choice": totals, "choiceDigest": digest(choice), "screenDigest": digest(rows),
        "screen": {k: screen[k] for k in ("correct","read")},
    }, choice, rows


def csv(header, rows):
    return header+"\n"+"".join(",".join(map(str,r))+"\n" for r in rows)


if __name__ == "__main__":
    require(sys.argv[1:] in (["--record"],["--reproduce"]), "Expected --record or --reproduce")
    record = sys.argv[1:] == ["--record"]
    paths = [HERE/f for f in ("pull.json","choice.csv","screen.csv")]
    if record:
        require(not any(p.exists() for p in paths), "Already recorded")
    stats, choice, rows = run()
    output = [json.dumps(stats,indent=2)+"\n", csv("pool,frame,rule,passed,lag",choice),
              csv("pool,frame,passed,lag,offer_lag,changed",rows)]
    for path, raw in zip(paths,output,strict=True):
        if record:
            with path.open("x",encoding="utf8",newline="\n") as f:
                f.write(raw)
        else:
            require(raw == path.read_text(encoding="utf8"), "Reproduction mismatch")
    print(stats["winner"], stats["screen"], len(rows), "frames")
