"""Fixed-horizon planning only. Exact integer binomial probabilities on rational inputs."""
from fractions import Fraction as Q


def tail(n, k, rate):
    """P(Bin(n,rate) >= k). k=None denotes an unreachable frontier."""
    if type(n) is not int or n <= 0 or (k is not None and (type(k) is not int or not 0 <= k <= n)):
        raise ValueError("Invalid pool or frontier count")
    if not isinstance(rate, Q) or not 0 <= rate <= 1:
        raise ValueError("Supply a rational probability")
    if k is None:
        return Q(0)
    if k == 0:
        return Q(1)
    if rate in (0, 1):
        return rate
    if k > (n+1)//2:
        return 1 - tail(n, n-k+1, 1-rate)
    a, d = rate.as_integer_ratio()
    b = d-a
    # term_i = binom(n,i) * a^i * b^(n-i) has a common denominator d^n.
    term = cumulative = b**n
    for i in range(1, k):
        term = term * (n-i+1)*a // (i*b)
        cumulative += term
    return 1 - Q(cumulative, d**n)


def pilot_upper(n, possible, alpha, choices):
    """One-sided Clopper-Pearson upper limit, rounded outward to 1e-9.

    Fixed-size i.i.d. pilot, fixed candidate list and event definition.
    choices counts every prespecified policy considered on this same pilot.
    Missing or uncertain opportunities must be counted as possible.
    """
    if type(n) is not int or n < 1 or type(possible) is not int or not 0 <= possible <= n:
        raise ValueError("Invalid pilot counts")
    if type(choices) is not int or choices < 1 or not isinstance(alpha, Q) or not 0 < alpha < 1:
        raise ValueError("Invalid pilot error budget")
    if possible == n:
        return Q(1)
    lo, hi = 0, 10**9
    while hi-lo > 1:
        mid = (lo+hi)//2
        if 1-tail(n, possible+1, Q(mid, 10**9)) <= alpha/choices:
            hi = mid
        else:
            lo = mid
    return Q(hi, 10**9)


def power_upper(n, minimum_pools, *, pilot_pools, possible, alpha, choices):
    """Upper confidence bound on final gate probability, not expected power.

    Also requires a fresh independent study with the same i.i.d. opportunity
    law, and a valid pointwise cost-saving bound for every planned pool.
    """
    upper = pilot_upper(pilot_pools, possible, alpha, choices)
    return upper, tail(n, minimum_pools, upper)
