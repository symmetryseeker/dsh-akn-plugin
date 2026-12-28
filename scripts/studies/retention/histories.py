"""Read only the visible file. Construct balanced histories for four senders."""
from hashlib import sha256
import json
from prepare import HERE, WORK, write


def priority(name, r, j):
    return sha256(f'aen47/{name}/{r}/{j}'.encode()).digest()


def load(name, spec):
    raw = (WORK / (name+'.json')).read_bytes()
    assert sha256(raw).hexdigest() == spec['visible']
    return json.loads(raw)


def allocate(name, data):
    senders = [[] for _ in range(4)]
    for r in range(4):
        for c in range(data['classes']):
            ids = [j for j, _, y in data['train'] if y == c]
            ids.sort(key=lambda j: priority(name, r, j))
            for t, j in enumerate(ids[:4 * data['k']]):
                senders[t % 4].append([r, j, c])
    return senders


if __name__ == '__main__':
    refs = json.loads((HERE/'inputs.json').read_bytes())['inputs']
    write(WORK/'senders.json', {n: allocate(n, load(n, spec)) for n,spec in refs.items()})
