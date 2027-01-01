"""Project durations without exporting the exact test matrix to the planner."""
import json
import sys
import hashlib
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(1, str(HERE.parent/'dispatching'))
from project import digest, load, save, COMMIT, MODELS

SIZES = (5, 10, 15, 20, 30, 40)
ARMS = 'DMFSBP'


def cases(old, root):
    data, manifest = load(old)
    assert dict(commit=COMMIT, manifest=manifest) == json.loads((HERE.parent/'dispatching/source.json').read_bytes())
    seen = {(tuple(map(tuple, s['routes'])), tuple(map(tuple, s['times']))) for s in data}
    counts = Counter()
    checksum = hashlib.sha256()
    for path in sorted((root/'files/gen').glob('gen*.txt')):
        raw = path.read_bytes().replace(b'\r\n', b'\n')
        n, m, *values = map(int, raw.split())
        if n not in SIZES or m not in SIZES:
            continue
        name = 'gen/' + path.name
        checksum.update(f'{name} {digest(raw)}\n'.encode())
        assert len(values) == 2*n*m
        routes = [values[i:i+2*m:2] for i in range(0, len(values), 2*m)]
        times = [values[i+1:i+2*m:2] for i in range(0, len(values), 2*m)]
        assert all(sorted(row) == list(range(m)) for row in routes) and min(map(min, times)) > 0
        seen.add((tuple(map(tuple, routes)), tuple(map(tuple, times))))
        counts[n, m] += 1
        data.append(dict(name=name, routes=routes, times=times))
    assert counts == {(n, m):25 for n in SIZES for m in SIZES}
    assert len(data) == len(seen) == 1142
    return data, dict(commit=COMMIT, classical=manifest, generated=checksum.hexdigest())


def project(data):
    projected, widths = [], []
    for s in data:
        times = s['times']
        count = len(times)*len(times[0])
        w = max(1, (2*sum(map(sum, times))+5*count)//(10*count))
        widths.append(w)
        coarse = [[2*w*((max(t,1)-1)//w)+w+1 for t in row] for row in times]
        projected.append(dict(s, times=coarse))
    return projected, widths


if __name__ == '__main__':
    old, root = map(Path, sys.argv[1:3])
    data, metadata = cases(old, root)
    source = HERE/'source.json'
    if '--init' in sys.argv:
        with source.open('x', newline='\n') as f:
            print(json.dumps(metadata), file=f)
    assert metadata == json.loads(source.read_bytes())
    shops, _ = project(data)
    save(root/'shops.json', shops)
    save(root/'history.json', [s['times'] for s in data[:242]])
    print('Verified 242 history, 900 new cases', metadata)
