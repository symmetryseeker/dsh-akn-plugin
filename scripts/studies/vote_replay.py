"""Utilities shared by the archived vote studies. No persistence or model calls."""
import json
from math import atan,cos,pi,sin,sqrt
from statistics import mean,stdev


def require(condition, message):
    if not condition:
        raise ValueError(message)


def archive(path):
    # Stream a JSON array one complete problem at a time.
    decoder = json.JSONDecoder()
    with path.open(encoding='utf8') as f:
        require(f.read(1) == '[', 'expected JSON array')
        left = ''
        first = True
        while True:
            left += f.read(4 * 1024**2)
            while True:
                left = left.lstrip()
                if left.startswith(']'):
                    require(not (left[1:] + f.read()).strip(), 'trailing data')
                    return
                start = 0 if first else 1
                if not left or (start and not left.startswith(',')):
                    break
                start += len(left[start:]) - len(left[start:].lstrip())
                try:
                    obj, end = decoder.raw_decode(left, start)
                except json.JSONDecodeError:
                    break
                first = False
                left = left[end:]
                yield obj
            require(len(left) < 32000000 and f.tell() < path.stat().st_size, 'truncated or malformed array')


def student_p(t,df):
    """One-sided survival, integrating cos(theta) ** (df - 1) by reduction."""
    def area(x):
        a,b = x,sin(x)
        for m in range(2,df):
            a,b = b, (sin(x)*cos(x)**(m-1)+(m-1)*a)/m
        return a if df==1 else b
    theta=atan(t/sqrt(df))
    norm=2*area(pi/2)
    p=0.5-area(theta)/norm
    if p<1e-8:
        # Integrate the small upper tail directly to avoid subtracting near-equals.
        step=(pi/2-theta)/4096
        weights=lambda i:4 if i%2 else 2
        inner=sum(weights(i)*cos(theta+i*step)**(df-1) for i in range(1,4096))
        p=(cos(theta)**(df-1)+inner+cos(pi/2)**(df-1))*step/(3*norm)
    return max(0,min(1,p))


def compare(d,margin):
    n = len(d)
    se = stdev(d)/sqrt(n)
    lo,hi = 0,100
    for _ in range(60):
        mid = (lo+hi)/2
        if student_p(mid,n-1) > .025:
            lo = mid
        else:
            hi = mid
    mu = mean(d)
    outcome={'delta':round(mu,9),'positive':sum(v>0 for v in d),
             'negative':sum(v<0 for v in d),'equal':d.count(0)}
    if margin is not None:
        valid = n>=100 and se>0
        p = student_p((mu-margin)/se,n-1) if valid else None
        outcome.update(margin=margin,standardError=round(se,9),p=(float(f'{p:.10g}') if p<1e-8 else round(p,12)) if valid else None,
                       ci95=[round(mu+s*hi*se,9) for s in (-1,1)] if valid else None,
                       passed=valid and p<.025)
    return outcome
