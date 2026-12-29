"""Policies know the delivered version, local predictions and historical flags only."""
def select(current,local,flags,ask):
    assert len(current)==len(local)==36 and len(flags)==3
    order=[sorted(range(12*s,12*s+12),key=lambda j:current[j]==local[j]) for s in range(3)]
    first=[rows[0] for rows in order]
    bad=[s for s,j in enumerate(first) if ask(j)!=current[j]]
    assert len(bad)<=1
    fixed=first+[rows[1] for rows in order]
    adaptive=first+order[bad[0]][1:4] if bad else fixed
    return dict(D=adaptive,R=fixed,B=[0,1,12,13,24,25],
                H=[rows[:6] if flags[s] else fixed for s,rows in enumerate(order)])


def corrected(current,indices,ask):
    assert len(set(indices))==len(indices)==6 and all(0<=j<36 for j in indices)
    result=current.copy()
    for j in indices:
        result[j]=ask(j)
    return result
