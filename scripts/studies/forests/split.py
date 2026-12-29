"""Use the published Covertype train/validation/test roles. No label-based sampling."""
import gzip
from hashlib import sha256
import io
import json
from pathlib import Path
import sys
from urllib.request import urlopen
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2] / '.work' / 'study52'
URL = 'https://archive.ics.uci.edu/static/public/31/covertype.zip'
FILE = 'covtype.data.gz'
SOURCE = '614360d0257557dd1792834a85a1cdebfadc3c4f30b011d56afee7ffb5b15771'
N, TRAIN, TEST = 32, 12, 128


def digest(b):
    return sha256(b).hexdigest()


def seal(name, value, flag):
    path = HERE / name
    if flag in sys.argv:
        with path.open('x', encoding='utf8', newline='\n') as f:
            json.dump(value, f, indent=2)
            f.write('\n')
    else:
        assert json.loads(path.read_bytes()) == value


def split():
    ROOT.mkdir(exist_ok=True, parents=True)
    path = ROOT / FILE
    if not path.exists() and '--fetch' in sys.argv:
        with urlopen(URL, timeout=120) as response:
            raw = ZipFile(io.BytesIO(response.read(15000000))).read(FILE)
        assert digest(raw) == SOURCE
        path.write_bytes(raw)
    raw = path.read_bytes()
    assert digest(raw) == SOURCE
    lines = gzip.decompress(raw).splitlines()
    assert len(lines) == 581012
    groups = {k: [[],[],[],[]] for k in ('train','val','test')}
    seen = set()
    for j, row in enumerate(lines):
        x = row.rsplit(b',',1)[0]
        assert x not in seen
        seen.add(x)
        role = 'train' if j < 11340 else 'val' if j < 15120 else 'test'
        fields = x.split(b',',14)[10:14]
        assert fields.count(b'1') == 1 and fields.count(b'0') == 3
        groups[role][fields.index(b'1')].append(j)
    spec = dict(source=SOURCE, available={k:list(map(len,v)) for k,v in groups.items()},
                pools=N, trainPerRegion=TRAIN, testPerRegion=TEST)
    for role, n, name in [('train',TRAIN,'history'), ('test',TEST,'query')]:
        for group in groups[role]:
            assert len(group) >= n*N
            group.sort(key=lambda i:digest(f'aen52/{role}/{i}'.encode()))
        ids = [j for p in range(N) for group in groups[role] for j in group[n*p:n*(p+1)]]
        rows = [lines[j].rsplit(b',',1) for j in ids]
        data = {name:b''.join(x+b'\n' for x,_ in rows),
                'classes' if name=='history' else 'target':bytes(int(y) for _,y in rows)}
        for key, buf in data.items():
            spec[key+'SHA256'] = digest(buf)
            (ROOT/(key+'.bin')).write_bytes(buf)
    seal('inputs.json', spec, '--record')
    print(spec)


if __name__ == '__main__':
    split()
