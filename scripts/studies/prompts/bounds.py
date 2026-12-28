"""Post-hoc upper bounds for binary adoption without any claim of deployability."""
from collections import defaultdict
import csv
from fractions import Fraction as Q
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def upper(rows, label):
    # Accumulate all allocations before allowing a subject x receiver decision.
    blocks = {}
    models = defaultdict(lambda: [Q(), Q()])
    n = len(rows)
    assert n == 45*15
    for row in rows:
        key = (row["subject"], int(row["model"]))
        assert key not in blocks
        gain, loss = (Q(int(row[label+"_"+k]), n*int(row["denominator"])) for k in ("gain","loss"))
        blocks[key] = (gain, loss)
        models[key[1]][0] += gain
        models[key[1]][1] += loss
    assert len(models) == 15
    gain, loss = map(sum, zip(*blocks.values()))
    def best(groups, price, scale):
        return scale*sum(max(0, g-price*l) for g,l in groups.values())
    out = dict(delta_pp=100*(gain-loss), utility_per_1000=1000*(gain-Q(3,2)*loss),
               breakEvenPenalty=gain/loss,
               minLossReductionKeepAll=1-gain/(Q(3,2)*loss),
               minLossReductionKeep90=1-Q(9,10)*gain/(Q(3,2)*loss))
    for metric, price, scale, baseline in (("pp",1,100,"delta_pp"),
                                          ("utility",Q(3,2),1000,"utility_per_1000")):
        coarse = best(models, price, scale)
        fine = best(blocks, price, scale)
        assert max(out[baseline],0) <= coarse <= fine <= gain*scale
        out["receiver_"+metric] = coarse
        out["subjectReceiver_"+metric] = fine
    return {k:round(float(v),9) for k,v in out.items()}


def run():
    result = {}
    for filename, labels in (("paired",["H1","H2"]), ("sources",["same_local","near_local"])):
        with (HERE/(filename+".csv")).open(encoding="utf8") as f:
            rows = list(csv.DictReader(f))
        result.update({label:upper(rows,label) for label in labels})
    return result


if __name__ == "__main__":
    result = run()
    (HERE/"bounds.json").write_text(json.dumps(result,indent=2)+"\n",encoding="utf8",newline="\n")
    for label,row in result.items():
        print(label,row)
