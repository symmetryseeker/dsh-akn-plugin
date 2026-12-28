"""Prospective independent-pair design. Does not read outcomes or estimate AEN effects."""
import json
from math import comb, exp, fsum, isclose, log
from pathlib import Path

HERE = Path(__file__).resolve().parent
ALPHA = 0.025
CHANGE = 0.04
SIZES = (1000, 2500, 5000, 10000, 20000, 40000)
ALTERNATIVES = (0.625, 0.65, 0.70)
NULLS = (0.5, 0.6)
CAP = 2400


def trial(row, p):
    # Convolution with one more Bernoulli trial.
    return [(1-p)*a + p*b for a,b in zip(row+[0.0], [0.0]+row)]


def rejection(row):
    # Smallest number of wins with inclusive null upper tail <= alpha.
    mass = 0.0
    for k in range(len(row)-1, -1, -1):
        if mass+row[k] > ALPHA:
            assert mass <= ALPHA
            return k+1
        mass += row[k]
    raise AssertionError("invalid distribution")


def count_distribution(n):
    # Relative weights around the mode avoid underflow at d=0.
    mode = int((n+1)*CHANGE)
    row = [0.0]*(min(n,CAP)+1)
    row[mode] = 1.0
    odds = CHANGE/(1-CHANGE)
    for k in range(mode,0,-1):
        row[k-1] = row[k]*k/((n-k+1)*odds)
    for k in range(mode,len(row)-1):
        row[k+1] = row[k]*(n-k)*odds/(k+1)
    total = fsum(row)
    return [v/total for v in row]


def plan():
    mu = max(SIZES)*CHANGE
    # Multiplicative Chernoff bound for the omitted D>CAP tail.
    bound = exp(CAP-mu-CAP*log(CAP/mu))
    assert CAP > mu and bound < 1e-60
    rows = {p:[1.0] for p in (*NULLS,*ALTERNATIVES)}
    conditional = {(p,q):[] for p in NULLS for q in ALTERNATIVES}
    for d in range(CAP+1):
        for p in NULLS:
            k = rejection(rows[p])
            if d <= 40:
                # Check the rejection threshold against exact rational tails.
                a,b = (1,2) if p == 0.5 else (3,5)
                masses = [comb(d,j)*a**j*(b-a)**(d-j) for j in range(d+1)]
                assert 40*sum(masses[k:]) <= b**d < 40*sum(masses[k-1:])
            for q in ALTERNATIVES:
                conditional[p,q].append(fsum(rows[q][k:]))
        rows = {p:trial(row,p) for p,row in rows.items()}
    counts = {n:count_distribution(n) for n in SIZES}
    assert all(isclose(fsum(i*x for i,x in enumerate(row)), n*CHANGE, abs_tol=1e-9)
               for n,row in counts.items())
    scenarios = []
    for q in ALTERNATIVES:
        cases = []
        for n in SIZES:
            def power(p):
                return round(fsum(x*y for x,y in zip(counts[n], conditional[p,q])),8)
            accuracy, utility = map(power,NULLS)
            assert 0 <= utility <= accuracy <= 1
            cases.append(dict(tasks=n, accuracyPower=accuracy, utilityPower=utility))
        scenarios.append(dict(winShare=q, delta_pp=round(100*CHANGE*(2*q-1),6),
                              utility_per_1000=round(1000*CHANGE*(2.5*q-1.5),6), cases=cases))
    return dict(hypothetical=True, alphaOneSided=ALPHA, discordance=CHANGE,
                maxDiscordances=CAP, scenarios=scenarios)


if __name__ == "__main__":
    result = plan()
    (HERE/"power.json").write_text(json.dumps(result,indent=2)+"\n",encoding="utf8",newline="\n")
    for row in result["scenarios"]:
        print(row["winShare"], [(x["tasks"],x["accuracyPower"],x["utilityPower"]) for x in row["cases"]])
