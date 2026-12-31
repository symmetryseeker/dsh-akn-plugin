"""Replay all policies from actual histories, without analytic pruning."""
import csv
from hashlib import sha256
import json
import math
from pathlib import Path

HERE = Path(__file__).resolve().parent
IDS = range(5)
ACTIVE = 'UDAHTR'
ARMS = 'PSBF' + ACTIVE


def load(name):
    return json.loads((HERE/name).read_text(encoding='utf8'))


def csv_rows(name):
    with (HERE/name).open(newline='') as f:
        return list(csv.reader(f))[1:]


def gain(delta):
    return delta * (2 if delta >= 0 else 3)


def rewards(doc, i, j):
    a, b = doc[i][0], doc[j][0]
    return sum(gain(y-x) for x, y in zip(a, b, strict=True))/(2000*len(a))


def lower(xs):
    n = len(xs)
    mu = math.fsum(xs)/n
    return mu - 1.645*math.sqrt(math.fsum((x-mu)**2 for x in xs)/(n*(n-1)))


def movable(xs):
    mu = math.fsum(xs)/len(xs)
    if lower(xs) > 0:
        return min(lower(xs+[x]) for x in [-1500, 1000]) <= 1e-9
    if mu <= 0:
        return False
    n = len(xs)
    peak = mu + math.sqrt(math.fsum((x-mu)**2 for x in xs)*(n+1)/n/(1.645**2-1))
    return lower(xs+[min(peak, 1000)]) >= -1e-9


def priority(history, fit, h, slots, sizes):
    effect = 0
    for i in range(len(fit)):
        circle = fit[i:]+fit[:i]
        change = int(lower(history+circle[:h]) > 0)-int(lower(history) > 0)
        effect += change * circle[h]
    remaining = sum(n for t, n in enumerate(sizes) if t % 4 and t >= slots[h-1]+3)
    cost = 3.25*sum(sizes[t] for t in slots[:h])
    return math.floor((remaining*effect/len(fit)-cost)/h*1e6+.5)


def allocate(a, r, slots, sizes, history, fit):
    order = [*IDS][r%5:] + [*IDS][:r%5]
    if a == 'U':
        return order[0], 1, ''
    if a in 'DA':
        if r%5 == 4:
            return min(order, key=lambda i: len(history[i])), 1, ''
        def key(i):
            xs = history[i]
            distance = math.floor(abs(lower(xs))*math.sqrt(len(xs))*1e6+.5)
            return (a == 'A' and not movable(xs), distance, len(xs))
        return min(order, key=key), 1, ''
    best = min((-priority(history[i], fit[i], h, slots[r:], sizes), h,
                len(history[i]), order.index(i), i)
               for h in ([1] if a == 'H' else [1, 2, 4]) if r+h <= len(slots) for i in order)
    negative, h, _, _, receiver = best
    if a == 'R' and negative >= 0:
        return -1, 0, -negative
    return receiver, h, -negative


def routes(lang, blocks, clock, ticks, choices, sources):
    fit, gate, stream = [dict(blocks[k]) for k in ['fit', 'gate', 'stream']]
    def rank(docs):
        return sorted(IDS, key=lambda i: -sum(sum(doc[i][0]) for doc in docs.values()))
    ranking = rank(fit)
    anchor = rank(fit | gate)[0]
    peers = [next(j for j in ranking if j != i) for i in IDS]
    assert sources == dict(rank=ranking, anchor=anchor, peers=peers)
    def history(docs):
        return [[rewards(d, i, peers[i]) for d in docs.values()] for i in IDS]
    cases = history(fit)
    priors = {a: history(gate) for a in ACTIVE}
    start = [lower(xs) > 0 for xs in priors['T']]
    previous = {a: start for a in ACTIVE}
    busy = {a: [] for a in ACTIVE}
    probes = {a: {} for a in ACTIVE}
    sizes = [len(stream[d][0][0]) if d in stream else 0 for d in clock]
    slots = [t for t, n in enumerate(sizes) if n and t%4 == 0]
    logs = {a: dict(pairs=[0]*5, late=0, skipped=0, changes=[], starts=[0]*3) for a in ACTIVE}
    actions = {}
    for t, n in enumerate(sizes):
        masks = {}
        for a, hist in priors.items():
            log = logs[a]
            returned = ''
            if t-3 in probes[a]:
                returned = t-3
                j = probes[a][returned]
                hist[j].append(rewards(stream[clock[returned]], j, peers[j]))
            mask = masks[a] = [lower(xs) > 0 for xs in hist]
            for j in IDS:
                if previous[a][j] != mask[j]:
                    assert probes[a][returned] == j
                    log['changes'].append([t, j, int(mask[j])])
            previous[a] = mask
            receiver = h = value = ''
            if t in slots:
                if busy[a]:
                    receiver, h = busy[a].pop(), 0
                else:
                    receiver, h, value = allocate(a, slots.index(t), slots, sizes, hist, cases)
                    if h:
                        log['starts'][[1, 2, 4].index(h)] += 1
                        busy[a] = [receiver]*(h-1)
                if receiver == -1:
                    log['skipped'] += n
                else:
                    probes[a][t] = receiver
                    log['pairs'][receiver] += n
                    log['late'] += n*int(t+3 >= len(sizes))
            expected = [lang, t, a, ''.join(str(int(x)) for x in mask), receiver, h,
                        value, returned, sum(log['pairs'])]
            actual = next(ticks)
            assert actual == list(map(str, expected)), (actual, expected)
        if n and t%4:
            actions[t] = []
            for i in IDS:
                selected = [i, anchor, peers[i]] + [peers[i] if m[i] else i for m in [start, *masks.values()]]
                assert next(choices) == list(map(str, [lang, t, i, *selected]))
                actions[t].append(dict(zip(ARMS, selected, strict=True)))
    for a in ACTIVE:
        assert not busy[a]
        assert sum(logs[a]['pairs'])+logs[a]['skipped'] == sum(sizes[t] for t in slots)
    return actions, logs


def verify():
    lock = load('inputs.json')
    for file, digest in lock['files'].items():
        assert sha256((HERE/file).read_text(encoding='utf8').encode()).hexdigest() == digest
    data = load('panels.json')
    sources = load('sources.json')
    keys = {k: {d for panel in data.values() for d, _ in panel[k]} for k in ['fit','gate','stream']}
    assert [len(v) for v in keys.values()] == [93,47,327]
    assert len(set.union(*keys.values())) == 467
    clock = sorted(keys['stream'])
    ticks, choices = iter(csv_rows('ticks.csv')), iter(csv_rows('choices.csv'))
    actions, logs = {}, {}
    for lang, blocks in data.items():
        for k, rows in blocks.items():
            assert [[doc, len(cols[0][0])] for doc, cols in rows] == lock['groups'][lang][k]
            for doc, cols in rows:
                assert len(cols) == 5
                for scores, stats, empty in cols:
                    assert len(scores) == len(cols[0][0]) and len(stats) == 28
                    assert all(0 <= s <= 1000000 for s in scores) and 0 <= empty <= len(scores)
        actions[lang], logs[lang] = routes(lang, blocks, clock, ticks, choices, sources[lang])
    assert next(ticks, None) is None and next(choices, None) is None
    print('Rebuilt all 9,810 ticks and all choices without pruning the empirical windows.')
    return clock, data, actions, logs


if __name__ == '__main__':
    verify()
