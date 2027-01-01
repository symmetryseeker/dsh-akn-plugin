"""A deterministic necessary condition, never a new significance test."""
import json
import sys
from fractions import Fraction
from inputs import HERE, SIZES
from audit import locked, read

sys.path.insert(0,str(HERE.parent))
from vote_replay import student_p


def certificate():
    assert 175*25 < 31*144 and student_p(2.4,35)>.01
    groups = {(n,m):[] for n in SIZES for m in SIZES}
    leader = read(HERE/'lock.json')['leader']
    for c,actual in zip(locked(HERE,'choices'),read(HERE/'verified.json')['actual'],strict=True):
        # Re-derive B directly from its four forecast times rather than the arm column.
        idx = min(range(4*leader,4*leader+4),key=c['forecast'].__getitem__)
        assert {row[4] for row in c['rows']}=={idx}
        b = actual[idx]
        shape = tuple(x//10 for x in c['features'][:2])
        groups[shape].append(Fraction(100*(b-min(actual)),b))
    assert len(groups)==36 and all(len(g)==25 for g in groups.values())
    bounds = sorted((sum(group)/25,n,m) for (n,m),group in groups.items())
    upper = sum(v for v,_,_ in bounds[:31])/31
    # Round outward only for display. The comparison uses exact rational arithmetic.
    scale = 10**9
    def upward(x):
        return -((-x.numerator*scale)//x.denominator)/scale
    return dict(n=36,k=31,margin=1,upperOnLowerEndpoint=upward(upper),excluded=upper<=1,
                cells=[dict(n=n,m=m,upper=upward(v)) for v,n,m in bounds])


if __name__=='__main__':
    result = certificate()
    path = HERE/'certificate.json'
    if '--check' in sys.argv:
        assert read(path)==result
    else:
        path.write_text(json.dumps(result,indent=2)+'\n',newline='\n')
    print('Upper bound on the one-sided lower endpoint',result['upperOnLowerEndpoint'],
          'excludes passing:',result['excluded'])
