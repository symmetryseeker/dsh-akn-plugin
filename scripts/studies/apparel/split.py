"""Deterministic upstream split. No fitting or evaluation here."""
from bisect import bisect_right
import gzip
from hashlib import sha256
import json
from pathlib import Path
from struct import pack
import sys
from urllib.request import urlopen

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2] / '.work' / 'study51'
URL = 'https://raw.githubusercontent.com/zalandoresearch/fashion-mnist/master/data/fashion/'
HASHES = {
    'train-images-idx3-ubyte.gz': '3aede38d61863908ad78613f6a32ed271626dd12800ba2636569512369268a84',
    'train-labels-idx1-ubyte.gz': 'a04f17134ac03560a47e3764e11b92fc97de4d1bfaf8ba1a3aa29af54cc90845',
    't10k-images-idx3-ubyte.gz': '346e55b948d973a97e58d2351dde16a484bd415d4595297633bb08f03db6a073',
    't10k-labels-idx1-ubyte.gz': '67da17c76eaffca5446c3361aaab5c3cd6d1c2608764d35dfb1850b086bf8dd5',
}


def digest(data):
    return sha256(data).hexdigest()


def seal(file, value, flag):
    if flag in sys.argv:
        with file.open('x', encoding='utf8', newline='\n') as out:
            json.dump(value, out, indent=2)
            out.write('\n')
    else:
        assert json.loads(file.read_bytes()) == value


def load(name, header, length):
    path = ROOT / name
    if not path.exists() and '--fetch' in sys.argv:
        with urlopen(URL + name, timeout=120) as response:
            data = response.read(35000000)
        assert digest(data) == HASHES[name]
        path.write_bytes(data)
    raw = path.read_bytes()
    assert digest(raw) == HASHES[name]
    body = gzip.decompress(raw)
    assert body.startswith(header) and len(body) == length + len(header)
    return body[len(header):]


def read(prefix, n):
    x = load(prefix+'-images-idx3-ubyte.gz', pack('>IIII', 2051, n, 28, 28), n*784)
    y = load(prefix+'-labels-idx1-ubyte.gz', pack('>II', 2049, n), n)
    assert max(y) == 9
    return [(x[784*i:784*i+784], y[i:i+1]) for i in range(n)]


def split():
    ROOT.mkdir(exist_ok=True, parents=True)
    train, test = read('train', 60000), read('t10k', 10000)
    cuts = sorted(sum(x) for x, _ in train[:4000])[1000::1000]
    seen = set(x for x, _ in train[:4000])
    def groups(name, rows, start, width):
        streams = [[] for _ in range(4)]
        for j in range(start, len(rows)):
            x, _ = rows[j]
            if x not in seen:
                streams[bisect_right(cuts, sum(x))].append(j)
                seen.add(x)
        for stream in streams:
            stream.sort(key=lambda i: digest(f'aen51/{name}/{i}'.encode()))
            assert len(stream) >= 100*width
        return streams
    hist = groups('train', train, 4000, 96)
    future = groups('test', test, 0, 20)
    data = {k: bytearray() for k in ('history', 'cal', 'query', 'target')}
    for i in range(100):
        for s in range(4):
            for j, k in enumerate(hist[s][96*i:96*(i+1)]):
                x, y = train[k]
                data['history' if j < 64 else 'cal'].extend(x+y)
            for k in future[s][20*i:20*(i+1)]:
                x, y = test[k]
                data['query'].extend(x)
                data['target'].extend(y)
    spec = dict(upstream=HASHES, cuts=cuts, trainAvailable=list(map(len, hist)),
                testAvailable=list(map(len, future)), uniquePixels=len(seen), pools=100)
    for k, raw in data.items():
        spec[k+'SHA256'] = digest(raw)
        (ROOT / (k+'.bin')).write_bytes(raw)
    seal(HERE / 'inputs.json', spec, '--record')
    print(spec)


if __name__ == '__main__':
    split()
