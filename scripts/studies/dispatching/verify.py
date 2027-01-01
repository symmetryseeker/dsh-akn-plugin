"""Independent candidate validation, using machine queues instead of the offer DAG."""
import json
import sys
from pathlib import Path
from itertools import combinations, product
from project import HERE, digest

NODES = range(4)
PAIRS = [list(combinations([i for i in NODES if i!=r],2)) for r in NODES]


def locked(root):
    lock = json.loads((HERE/'lock.json').read_bytes())
    for name in ['plans','calibration','choices','history','shops']:
        assert digest((root/(name+'.json')).read_bytes())==lock['inputs' if name=='shops' else name]
    return lock


def check_generation(shop,orders,rule,attempt):
    routes,times = shop['routes'],shop['times']
    n,m = len(routes),len(orders)
    state = int(digest(f"aen97/v1/{shop['name']}/{attempt}".encode())[:8],16)
    remaining = list(map(sum,times))
    free,done,position = [0]*m,[0]*n,[0]*n
    active = set(range(n))
    queues = [[] for _ in range(m)]
    while active:
        tasks = []
        for j in active:
            k = position[j]
            a,t = routes[j][k],times[j][k]
            start = max(done[j],free[a])
            tasks.append((start+t,j,a,start,t))
        deadline,_,chosen,_,_ = min(tasks)
        conflict = [r for r in tasks if r[2]==chosen and r[3]<deadline]
        def key(x):
            end,j,_,_,length = x
            return (-remaining[j],position[j]-m,length,end)[rule],j
        conflict.sort(key=key)
        state = (1664525*state+1013904223)%2**32
        second = bool(attempt and state%5==0 and len(conflict)>1)
        end,j,a,_,length = conflict[int(second)]
        queues[a].append(j)
        done[j] = free[a] = end
        remaining[j] -= length
        position[j] += 1
        if position[j]==m:
            active.remove(j)
    assert queues==orders


def makespan(routes,times,orders):
    n,m = len(routes),len(routes[0])
    assert len(orders)==m and all(sorted(row)==list(range(n)) for row in orders)
    indices,step,jobs,avail = [0]*m,[0]*n,[0]*n,[0]*m
    left = n*m
    while left:
        previous = left
        for a,queue in enumerate(orders):
            if indices[a]==n:
                continue
            j = queue[indices[a]]
            pos = step[j]
            if routes[j][pos]!=a:
                continue
            avail[a] = jobs[j] = max(avail[a],jobs[j])+times[j][pos]
            indices[a] += 1
            step[j] += 1
            left -= 1
        assert left<previous
    return max(jobs)


def pick(cost,r,ids):
    return min(ids,key=lambda i:(cost[i],i//4!=r,i))


def mix(r,q,pair):
    return [4*model+(q+i)%4 for i,model in enumerate([r,r,*pair])]


def links(order):
    return {(a,b,c) for a,row in enumerate(order) for b,c in zip([-1]+row,row)}


def verify(root):
    def read(f):
        return json.loads((root/(f+'.json')).read_bytes())
    lock = locked(root)
    shops,plans,hist,choices = map(read,['shops','plans','history','choices'])
    assert len(shops)==len(plans)==242 and len(hist)==82 and len(choices)==160
    reference = []
    for i,(s,orders) in enumerate(zip(shops,plans)):
        routes = s['routes']
        assert len(orders)==16
        for j,order in enumerate(orders):
            check_generation(s,order,*divmod(j,4))
        cost = [makespan(routes,s['times'],o) for o in orders]
        private = [pick(cost,r,range(4*r,4*r+4)) for r in NODES]
        if i<82:
            times = hist[i]
            actual = [makespan(routes,times,o) for o in orders]
            machine = [0]*len(routes[0])
            for row,durations in zip(routes,times):
                for a,t in zip(row,durations):
                    machine[a]+=t
            bound = max(max(machine),max(map(sum,times)))
            def scale(values):
                return (sum(values)*2_000_000+len(values)*bound)//(2*len(values)*bound)
            solo = [scale([actual[v]]) for v in private]
            pairs = [[scale([actual[pick(cost,r,mix(r,q,p))] for q in NODES]) for p in PAIRS[r]] for r in NODES]
            reference.append(dict(name=s['name'],n=len(routes),m=len(machine),solo=solo,pairs=pairs))
            continue
        if i==82:
            assert reference==read('calibration')
            best = min(NODES,key=lambda r:sum(z['solo'][r] for z in reference))
            def choose(history):
                return [list(PAIRS[r][min(range(3),key=lambda a:sum(z['pairs'][r][a] for z in history))])
                        for r in NODES]
            fixed = choose(reference)
            assert fixed==lock['fixed'] and best==lock['leader']
        directed = choose(sorted(reference,key=lambda z:(
            abs(z['n']-len(routes))+abs(z['m']-len(routes[0])),z['name']))[:12])
        edges = list(map(links,orders))
        rows = []
        for r,q in product(NODES,repeat=2):
            ids = mix(r,q,directed[r])
            familiar = edges[ids[0]] | edges[ids[1]]
            eligible = [j for j in ids if edges[j]<=familiar]
            rows.append([pick(cost,r,ids),private[r],pick(cost,r,eligible),
                         pick(cost,r,mix(r,q,fixed[r])),pick(cost,r,[4*j+(q+j)%4 for j in NODES]),private[best]])
        assert choices[i-82]==dict(name=s['name'],directed=directed,rows=rows,forecast=cost)
    print('Verified all 3,872 orders, 82 history records and 2,560 paired selection windows')


if __name__=='__main__':
    verify(Path(sys.argv[1]))
