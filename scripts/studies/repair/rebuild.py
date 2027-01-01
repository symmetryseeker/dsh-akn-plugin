"""Independent queue simulation of history and the entire visible search tree."""
import sys
import subprocess
from pathlib import Path
from dataset import HERE, SCOPE, locked, read
from verify import check_generation, makespan


def trace(routes,times,order):
    n,m = len(routes),len(order)
    job = [0]*n
    machine = [0]*m
    count = [0]*m
    step = [0]*n
    completed = []
    remaining = n*m
    end = [[0]*m for _ in routes]
    while remaining:
        prior = remaining
        for a,queue in enumerate(order):
            k = count[a]
            if k==n:
                continue
            j = queue[k]
            p = step[j]
            if routes[j][p]!=a:
                continue
            end[j][p] = job[j] = machine[a] = max(job[j],machine[a])+times[j][p]
            completed.append((j,p,a,k))
            count[a] += 1
            step[j] += 1
            remaining -= 1
        assert prior>remaining
    total = max(job)
    idx = [[0]*m for _ in routes]
    tail = [[0]*(m+1) for _ in routes]
    back = [0]*m
    for j,p,a,k in reversed(completed):
        idx[j][p] = k
        back[a] = tail[j][p] = max(back[a],tail[j][p+1])+times[j][p]
    # Projected durations are positive, so the earliest final job breaks ties.
    j,p = job.index(total),m-1
    chain = []
    while True:
        a,k = routes[j][p],idx[j][p]
        chain.append((a,k,j,p))
        if k:
            prev = order[a][k-1]
            pos = routes[prev].index(a)
            if end[prev][pos]+times[j][p]==end[j][p]:
                j,p = prev,pos
                continue
        if not p:
            break
        p -= 1
    chain.reverse()
    return total,end,tail,chain


def analyze(routes,times,order,tabu):
    n = len(routes)
    total,end,tail,chain = trace(routes,times,order)
    candidates = []
    for i,(a,k,x,px) in enumerate(chain[:-1]):
        b,l,y,py = chain[i+1]
        if a!=b or (a,k)==tabu:
            continue
        if i>0 and chain[i-1][0]==a and i+2<len(chain) and chain[i+2][0]==a:
            continue
        assert l==k+1
        tx,ty = times[x][px],times[y][py]
        rx = end[x][px-1] if px else 0
        ry = end[y][py-1] if py else 0
        qx,qy = tail[x][px+1],tail[y][py+1]
        def lookup(table,t):
            h = order[a][t]
            return table[h][routes[h].index(a)]
        rm = lookup(end,k-1) if k else 0
        qm = lookup(tail,l+1) if l+1<n else 0
        fy = max(rm,ry)+ty
        bound = max(fy+qy,max(rx,fy)+tx+max(qm,qx))
        values = [total-bound,tx,ty,rx-ry,qx-qy,end[x][px]-tx]
        features = [(v*2000+total)//(2*total) for v in values]
        candidates.append((bound,a,k,features))
    return total,[(a,k,f) for _,a,k,f in sorted(candidates)[:2]]


def swap(order,a,k):
    out = order.copy()
    queue = out[a] = order[a].copy()
    queue[k],queue[k+1] = queue[k+1],queue[k]
    return out


def check_history(shop,plans,truth,rank):
    routes,times = shop['routes'],shop['times']
    checks = 0
    rows = [[] for _ in range(6)]
    for r in range(4):
        order,tabu = plans[4*r],None
        for step in range(6):
            _,moves = analyze(routes,times,order,tabu)
            if not moves:
                break
            children = [swap(order,a,k) for a,k,_ in moves]
            checks += len(children)
            if len(children)==2:
                actual = [makespan(routes,truth,o) for o in [order,*children]]
                rows[step].append(dict(scope=SCOPE,task=shop['name'],source=r,rank=rank,step=step,
                    features=moves[0][2]+moves[1][2],actual=actual))
            i = min(range(len(children)),key=lambda t:makespan(routes,times,children[t]))
            order,tabu = children[i],moves[i][:2]
    return dict(name=shop['name'],checks=checks,cards=[v for v in rows if len(v)==4])


def check_tree(shop,plans,trees):
    routes,times = shop['routes'],shop['times']
    size = 0
    assert len(trees)==4
    for r,tree in enumerate(trees):
        seen = set()
        def visit(order,i,tabu):
            seen.add(i)
            t,moves = analyze(routes,times,order,tabu)
            if i>=64:
                moves = []
            row = [t,int(order not in plans)]
            for b,(a,k,f) in enumerate(moves):
                row.extend([a,k,*f])
                visit(swap(order,a,k),2*i+b,(a,k))
            assert tree[i]==row,(shop['name'],r,i,tree[i],row)
        visit(plans[r*4],1,None)
        assert len(tree)==128 and seen=={i for i,v in enumerate(tree) if v}
        size += len(seen)
    return size


def rebuild(folder):
    shops,hist,cal,forest = [locked(folder,k) for k in ['shops','history','calibration','forest']]
    subprocess.run(['node',str(HERE/'originals.mjs'),str(folder)],check=True)
    originals = read(folder/'originals.json')
    assert len(shops)==len(originals)==242 and len(cal)==len(hist)==82 and len(forest)==160
    size = 0
    for i,(s,plans) in enumerate(zip(shops,originals)):
        assert len(plans)==16
        for k,order in enumerate(plans):
            check_generation(s,order,*divmod(k,4))
        if i<82:
            assert check_history(s,plans,hist[i],i)==cal[i]
        else:
            assert forest[i-82]['name']==s['name']
            size += check_tree(s,plans,forest[i-82]['trees'])
    print('Independently reconstructed all history and',size,'development drafts')


if __name__=='__main__':
    rebuild(Path(sys.argv[1]))
