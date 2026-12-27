"""Post-hoc test of the one-hop property. Deliberately uses no evaluation outcomes."""
import json
from itertools import combinations, product
from pathlib import Path

from replay import read
from route import select

HERE = Path(__file__).resolve().parent


def score_matrix(history, penalty, fee):
    cols = list(zip(*history))
    return [[sum((100 if b > a else -penalty if a > b else 0) - fee
                 for a, b in zip(x, y)) if i != j else 0
             for j, y in enumerate(cols)] for i, x in enumerate(cols)]


def graph(actions):
    """Self loops are terminal decisions. Other directed cycles are reported once."""
    cycles, violations = set(), []
    for i, j in enumerate(actions):
        if actions[j] != j:
            violations.append(i)
        path = []
        while j not in path:
            path.append(j)
            j = actions[j]
        cycle = path[path.index(j):]
        if len(cycle) > 1:
            start = cycle.index(min(cycle))
            cycles.add(tuple(cycle[start:]+cycle[:start]))
    return dict(actions=list(actions), nonterminal=violations, cycles=sorted(cycles))


def check(matrix, n, fee, subgroup=False):
    ids = range(len(matrix))
    for i, j, k in product(ids, repeat=3):
        if len({i, j, k}) == 3:
            assert matrix[i][k] >= matrix[i][j]+matrix[j][k]+n*fee
    checked, primary = 0, None
    for size in range(2 if subgroup else len(ids), len(ids)+1):
        for members in combinations(ids, size):
            selected = {i: max(members, key=lambda j: (matrix[i][j], i == j, -j)) for i in members}
            assert all(selected[selected[i]] == selected[i] for i in members)
            checked += 1
            if size == len(ids):
                primary = list(selected.values())
    return checked, primary


def main():
    names, history, _, _ = read()
    trials, tested = [], 0
    for penalty, fee in product((100, 150, 200, 300), (0, 1, 5)):
        matrix = score_matrix(history, penalty, fee)
        count, dense = check(matrix, len(history), fee, True)
        choices = select(history, penalty, fee)
        assert dense == [x.full for x in choices]
        trials.append(dict(penalty=penalty/100, fee=fee/100, paired=graph(dense),
                           private=graph([x.private for x in choices])))
        tested += count
    toy = 0
    for columns in product(range(8), repeat=4):
        hist = [[(x >> t) & 1 for x in columns] for t in range(3)]
        check(score_matrix(hist, 150, 1), 3, 1)
        toy += 1
    output = dict(names=names, historicalSubpanels=tested, syntheticPanels=toy, priceGrid=trials)
    (HERE/"structure.json").write_text(json.dumps(output, indent=2)+"\n", encoding="utf-8", newline="\n")
    print(tested, toy, trials[4])
    print("Private cycles", sum(bool(t["private"]["cycles"]) for t in trials))


if __name__ == "__main__":
    main()
