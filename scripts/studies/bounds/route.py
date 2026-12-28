"""Historical routing. All bounds and comparisons are exact in hundredths of a point."""
from dataclasses import dataclass
from fractions import Fraction


@dataclass(frozen=True)
class Choice:
    full: int
    sparse: int
    queried: tuple
    robust: int
    rates: int
    private: int


def winner(values, local):
    return max(range(len(values)), key=lambda j: (values[j], j == local, -j))


def interval(n, a, b, penalty, fee):
    """Sums on n paired trials with a local successes and b peer successes."""
    assert penalty >= 100 and 0 <= a <= n and 0 <= b <= n and n > 0
    base = 100 * (b - a) - fee * n
    return base - (penalty-100)*min(a, n-b), base - (penalty-100)*max(0, a-b)


def certify(margins, n, i, penalty, fee, read_losses):
    bounds = [interval(n, margins[i], b, penalty, fee) if i != j else (0, 0)
              for j, b in enumerate(margins)]
    lo, hi = map(list, zip(*bounds))
    observed = []
    while True:
        best = winner(lo, i)
        challenge = hi.copy()
        challenge[best] = lo[best]
        if winner(challenge, i) == best:
            return best, tuple(observed)
        unknown = [j for j in range(len(lo)) if lo[j] != hi[j]]
        j = max(unknown, key=lambda j: (hi[j], -j))
        loss = read_losses(j)
        exact = 100 * (margins[j] - margins[i]) - (penalty-100)*loss - fee*n
        assert lo[j] <= exact <= hi[j]
        lo[j] = hi[j] = exact
        observed.append(j)


def select(history, penalty=150, fee=1):
    n, k = len(history), len(history[0])
    cols = [set(t for t, row in enumerate(history) if row[j]) for j in range(k)]
    counts = list(map(len, cols))
    choices = []
    for i, own in enumerate(cols):
        sparse, queried = certify(counts, n, i, penalty, fee, lambda j: len(own - cols[j]))
        full, robust, rates, private = ([0]*k for _ in range(4))
        for j, peer in enumerate(cols):
            if i == j:
                continue
            full[j] = 100*len(peer - own) - penalty*len(own - peer) - fee*n
            robust[j] = interval(n, len(own), len(peer), penalty, fee)[0]
            rates[j] = 100*(len(peer)-len(own)) - fee*n
            mask = set(range((j-i) % k - 1, n, k-1))
            private[j] = Fraction(100*len((peer-own) & mask) - penalty*len((own-peer) & mask),
                                  len(mask)) - fee
        choices.append(Choice(winner(full, i), sparse, queried, winner(robust, i),
                              winner(rates, i), winner(private, i)))
    return choices
