"""Reconstruct all 18,272 candidate queues without test outcomes."""
import sys
from pathlib import Path
from audit import NODES, OPTIONS, choose, locked, decisions
from verify import check_generation, makespan


def features(routes, times):
    n,m = len(routes),len(routes[0])
    loads = [sum(t[row.index(a)] for row,t in zip(routes,times)) for a in range(m)]
    jobs = list(map(sum,times))
    total = sum(jobs)
    def scale(x,y):
        return (2_000*x+y)//(2*y)
    def uneven(data):
        mass = len(data)*max(data)
        return scale(mass-total,mass)
    occupied = len(set(row[0] for row in routes))
    dev = sum(abs(t*n*m-total) for row in times for t in row)
    return [10*n,10*m,scale(n,n+m),uneven(loads),uneven(jobs),
            scale(min(n,m)-occupied,min(n,m)),scale(dev,n*m*total)],max(jobs+loads)


def verify(folder):
    shops,plans,hist = [locked(folder,f) for f in ['shops','plans','history']]
    calibration,choices = decisions(folder)
    assert len(hist)==242
    for i,(shop,orders,c) in enumerate(zip(shops,plans,calibration+choices,strict=True)):
        routes,times = shop['routes'],shop['times']
        assert c['name']==shop['name'] and c['features']==features(routes,times)[0]
        assert len(orders)==16
        for j,o in enumerate(orders):
            check_generation(shop,o,*divmod(j,4))
        f = [makespan(routes,times,o) for o in orders]
        if i>=242:
            assert f==c['forecast']
            continue
        actual = [makespan(routes,hist[i],o) for o in orders]
        bound = features(routes,hist[i])[1]
        def loss(r,s):
            value = sum(actual[choose(f,r,q,s)] for q in NODES)
            return (value*500_000+bound)//(2*bound)
        assert c['loss']==[[loss(r,s) for s in OPTIONS[r]] for r in NODES]
    print('All 18,272 proposals, forecasts, calibration losses and decisions verified')


if __name__=='__main__':
    verify(Path(sys.argv[1]))
