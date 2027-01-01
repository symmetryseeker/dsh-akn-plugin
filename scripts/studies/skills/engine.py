"""Independent rule discovery, starting queues and digests."""
import json
import sys
from itertools import product
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(1,str(HERE.parent/'block'))
from base import NODES, read, save, digest, project, cases
from verify import makespan

ARMS = 'DPFHKR'
GRAMMAR = [(0,0,0,0,0)]+[w for w in product((-1,0,2,4),(-4,0,4),(-8,-4,0),(-2,0,2),(-4,0,4)) if any(w)]


def locked(folder,key):
    raw = (folder/(key+'.json')).read_bytes().replace(b'\r\n',b'\n')
    assert digest(raw)==read(HERE/'lock.json')[key]
    return json.loads(raw)


def compact(data):
    return digest(json.dumps(data,separators=(',',':')).encode())


def split(names):
    return sorted(names,key=lambda name:(digest(('aen101/'+name).encode()),name))


def generate(shop,rule):
    routes,times = shop['routes'],shop['times']
    n,m = len(routes),len(routes[0])
    pending = list(map(sum,times))
    mean = sum(pending)//(n*m)
    jready,mready,steps = [0]*n,[0]*m,[0]*n
    queues = [[] for _ in range(m)]
    active = set(range(n))
    assert 0<=rule<=326
    a,b,c,d,e = GRAMMAR[rule if rule<324 else 0]
    attempt = max(0,rule-323)
    state = int(digest(f"aen97/v1/{shop['name']}/{attempt}".encode())[:8],16)
    while active:
        next_ops = []
        for j in active:
            k = steps[j]
            h,p = routes[j][k],times[j][k]
            start = max(mready[h],jready[j])
            next_ops.append((start+p,j,h,start,k,p))
        deadline,_,machine,*_ = min(next_ops)
        candidates = []
        for finish,j,h,start,k,p in next_ops:
            if h!=machine or start>=deadline:
                continue
            slack = start-mready[h]
            u = times[j][k+1] if k+1<m else 0
            delay = max(0,mready[routes[j][k+1]]-finish) if k+1<m else 0
            value = 4*pending[j]+a*(m-k)*mean+b*p+c*slack+d*u+e*delay
            candidates.append((-value,j,p,finish))
        candidates.sort()
        state = (1664525*state+1013904223)%2**32
        second = attempt and state%5==0 and len(candidates)>1
        _,j,p,finish = candidates[int(second)]
        queues[machine].append(j)
        mready[machine] = jready[j] = finish
        pending[j] -= p
        steps[j] += 1
        if steps[j]==m:
            active.remove(j)
    return queues
