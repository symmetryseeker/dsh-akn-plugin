"""Certified rule and its same-information controls, no access to the test split."""
from functools import lru_cache
import sys
from split import HERE, digest

sys.path.insert(0, str(HERE.parent / 'certify'))
from replay import gap, bounds

N = 128
LIMIT = N * 10
POLICIES = ('G', 'F', 'M', 'F_all', 'M_all', 'T', 'S')


def assignment(pool):
    return sorted(range(4), key=lambda i: digest(f'aen51/assign/{pool}/{i}'.encode()))


@lru_cache(None)
def interval(p, t, s):
    values = [gap(p, t, s, y) for y in range(10)]
    return min(values), max(values)


def choose(pred, answer):
    lo, hi = [0]*4, [0]*4
    pending = []
    for j, row in enumerate(pred):
        a, b = interval(*row)
        s = j // 32
        lo[s] += a
        hi[s] += b
        if a < b:
            pending.append((a-b, j % 32, s, a, b))
    pending.sort(reverse=True)
    asked = []
    while True:
        lower, upper, witness = bounds(lo, hi)
        if lower > LIMIT or upper <= LIMIT:
            break
        _, offset, stream, a, b = pending.pop()
        j = stream * 32 + offset
        observed = gap(*pred[j], answer(j))
        assert a <= observed <= b
        asked.append(j)
        lo[stream] += observed-a
        hi[stream] += observed-b
    mids = [l+h for l, h in zip(lo, hi)]
    fixed = 15 if sum(mids) > 0 else 0
    mixed = sum(1 << i for i, d in enumerate(mids) if d > 0)
    chosen = witness if lower > LIMIT else fixed
    return dict(low=lower, high=upper, passed=lower > LIMIT, asked=asked,
                masks=[chosen, fixed, mixed], disagreements=len(asked)+len(pending))


def route(cal):
    rows = list(zip(*[iter(cal)] * 4))
    assert len(rows) == N and len(cal) == N*4
    entry = choose([r[:3] for r in rows], lambda j: rows[j][3])
    # Only the comparator and the post-decision invariant checks use complete feedback.
    full = [sum(gap(*r) for r in rows[j:j+32]) for j in range(0, N, 32)]
    best = sum(max(0, v) for v in full) - max(0, sum(full))
    assert entry['low'] <= best <= entry['high']
    assert entry['passed'] == (best > LIMIT)
    if entry['passed']:
        value = sum(v for i, v in enumerate(full) if entry['masks'][0] >> i & 1)
        assert value - max(0, sum(full)) >= entry['low']
    entry['masks'] += [15 if sum(full) > 0 else 0,
                       sum(1 << i for i, v in enumerate(full) if v > 0), 0, 15]
    return entry
