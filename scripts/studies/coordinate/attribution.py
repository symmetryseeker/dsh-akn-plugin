"""Descriptive decomposition of the registered A versus S comparison."""
import csv
from pathlib import Path

HERE = Path(__file__).resolve().parent


def breakdown():
    with (HERE/'grades.csv').open(newline='') as f:
        rows = {(r['group'],r['item'],r['arm']):r for r in csv.DictReader(f)}
    parts = [[] for _ in range(5)]
    for (g,j,a),row in rows.items():
        if a == 'A':
            baseline = rows[g,j,'S']
            parts[int(row['source'])].append(int(row['score'])-int(baseline['score']))
    n = sum(map(len,parts))
    assert n == 355
    for i,ds in enumerate(parts):
        print(i, len(ds), sum(x>0 for x in ds), sum(x<0 for x in ds), ds.count(0),
              f'{sum(ds)/n/10000:+.6f}')
    gain = sum(max(x,0) for ds in parts for x in ds)/n/10000
    loss = sum(max(-x,0) for ds in parts for x in ds)/n/10000
    print('F1 contributions and utility before reads',gain,loss,10*gain-15*loss)
    return gain,loss


if __name__ == '__main__':
    breakdown()
