"""Freeze routes and forecasts. Reads calibration labels only, never target.bin."""
import gzip
import json
import sys
import numpy as np
from split import HERE, ROOT, digest, seal
from routing import assignment, route

sys.path.insert(0, str(HERE.parent / 'writers'))
from predict import pixels, decide


def generate():
    inputs = json.loads((HERE/'inputs.json').read_bytes())
    ex = json.loads((HERE/'exchange.json').read_bytes())
    def read(name, width, check=None):
        raw = (ROOT/(name+'.bin')).read_bytes()
        assert digest(raw) == (check or inputs[name+'SHA256'])
        return np.frombuffer(raw, dtype='u1').reshape(100, -1, width)
    history = read('history', 785)
    train_y = history[:, :, 784].copy().reshape(100, 4, 64)
    delivered = read('readback', 32, ex['verified'])
    assert np.array_equal(train_y[:, :, 32:], delivered)
    train_y[:, :, 32:] = delivered
    c = read('cal', 785)
    q = read('query', 784)
    assert c.shape[1] == 128 and q.shape[1] == 80
    cal, test = bytearray(), bytearray()
    routes = []
    for i in range(100):
        x, y = pixels(history[i, :, :784]), train_y[i].reshape(-1)
        query = pixels(np.vstack((c[i, :, :784], q[i])))
        for algorithm, stream in enumerate(assignment(i)):
            first = stream*64 + np.arange(32)
            private = first+32
            peers = [((stream+h) % 4)*64 + 32 + np.arange(32) for h in (1, 2, 3)]
            mixed = np.stack(peers, axis=1).ravel()[:32]
            assert len(np.unique(np.r_[first, private, mixed])) == 96
            sets = (first, np.r_[first, private], np.r_[first, mixed])
            pred = np.column_stack([decide(algorithm, query, x[j], y[j]) for j in sets])
            assert pred.shape == (208, 3) and pred.dtype == np.uint8
            block = np.column_stack([pred[:128], c[i, :, 784]]).tobytes()
            routes.append(route(block))
            cal.extend(block)
            test.extend(pred[128:].tobytes())
    seal(HERE/'routes.json', routes, '--freeze')
    for name, payload in (('cal', cal), ('test', test)):
        path = HERE/(name+'.gz')
        if '--freeze' in sys.argv:
            with path.open('xb') as handle:
                handle.write(gzip.compress(bytes(payload), mtime=0))
        assert gzip.decompress(path.read_bytes()) == payload
    manifest = {name: digest((HERE/name).read_bytes())
                for name in ('inputs.json', 'exchange.json', 'routes.json', 'cal.gz', 'test.gz')}
    seal(HERE/'lock.json', manifest, '--freeze')
    print(manifest)


if __name__ == '__main__':
    generate()
