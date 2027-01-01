"""Rebuild graph features and proposed edits from a separate queue simulation."""
import sys
import subprocess
from pathlib import Path
from base import HERE, SCOPE, NODES, locked, paths, read
from rebuild import trace
from verify import check_generation, makespan


def reconstruct(shop,order,prior,details=False):
    routes,times = shop['routes'],shop['times']
    n,m = len(routes),len(order)
    total,end,tail,chain = trace(routes,times,order)
    if not details:
        return total
    groups = []
    for a,k,j,p in chain:
        if not groups or groups[-1][0][0]!=a:
            groups.append([])
        groups[-1].append((a,k,j,p))
    options = [set() for _ in range(3)]
    for block in groups:
        length = len(block)
        if length<2:
            continue
        a,start = block[0][:2]
        row = order[a]
        stop = start+length
        items = row[start:stop]
        assert items==[t[2] for t in block]
        def prev(j):
            k = routes[j].index(a)
            return end[j][k-1] if k else 0
        def rest(j):
            return tail[j][routes[j].index(a)+1]
        release = {j:prev(j) for j in items}
        remain = {j:rest(j) for j in items}
        durations = {j:times[j][p] for _,_,j,p in block}
        t0 = end[row[start-1]][routes[row[start-1]].index(a)] if start else 0
        back = tail[row[stop]][routes[row[stop]].index(a)] if stop<n else 0
        def propose(jobs,level):
            if jobs==items or (prior is not None and row[:start]+jobs+row[stop:]==prior[a]):
                return
            t,finish = t0,0
            for j in jobs:
                t = max(t,release[j])+durations[j]
                finish = max(finish,t+remain[j])
            loss = max(finish,t+back)-total
            for l in range(level,3):
                options[l].add((loss,a,start,tuple(jobs)))
        for f in range(length):
            for to in range(length):
                if f==to or (min(f,to)!=0 and max(f,to)!=length-1):
                    continue
                jobs = items.copy()
                jobs.insert(to,jobs.pop(f))
                propose(jobs,int(abs(f-to)>1))
        jobs,left,now = [],set(items),t0
        while left:
            now = max(now,min(release[j] for j in left))
            j = min((j for j in left if release[j]<=now),key=lambda j:(-remain[j],j))
            jobs.append(j)
            left.remove(j)
            now += durations[j]
        propose(jobs,2)
    ranked = [sorted(pool) for pool in options]
    by_machine = {}
    for candidate in ranked[2]:
        if candidate[0]<0:
            by_machine.setdefault(candidate[1],candidate)
    joint = list(by_machine.values())[:4] or ranked[2][:1]
    menus = [[[a,start,*jobs] for _,a,start,jobs in selection]
             for selection in [ranked[0][:1],ranked[1][:1],joint]]
    load = [0]*m
    for r,t in zip(routes,times):
        for a,w in zip(r,t):
            load[a]+=w
    def scale(x,y):
        return (2000*x+y)//(2*y)
    features = [10*n,10*m,scale(n,n+m),scale(max(load+list(map(sum,times))),total),
                scale(len(chain)-len(groups),len(chain)),scale(max(map(len,groups)),n)]
    features.extend(scale(-g[0][0],total) if g else 0 for g in ranked[:2])
    return total,features,menus,len(options[2])


def revise(order,edits):
    out = order.copy()
    for a,start,*jobs in edits:
        assert out[a] is order[a] and sorted(jobs)==sorted(order[a][start:start+len(jobs)])
        out[a] = order[a][:start]+jobs+order[a][start+len(jobs):]
    return out


def check(shop,root,entry):
    states,changes = entry['states'],entry['changes']
    assert len(states)==len(changes) and not changes[0]
    paths(states)
    drafts = [root]
    parents = {s[0] for s in states}
    info = {}
    for i,(p,mode,cost,status,count,num) in enumerate(states):
        if i:
            _,_,menus,proposed = info[p]
            assert count==proposed and menus[mode]==changes[i] and num==len(changes[i])
            changed = revise(drafts[p],changes[i])
            if status==-1:
                try:
                    makespan(shop['routes'],shop['times'],changed)
                except AssertionError:
                    changed = drafts[p]
                else:
                    raise ValueError('Incorrect cycle rejection')
            drafts.append(changed)
        prior = drafts[p] if status==1 else None
        if i in parents:
            info[i] = reconstruct(shop,drafts[i],prior,True)
            assert info[i][0]==cost
        else:
            assert reconstruct(shop,drafts[i],prior)==cost
    return drafts,info[0][1]


def rebuild(folder):
    shops,truth,edits,cards,forest = [locked(folder,k) for k in ['shops','history','edits','cards','forest']]
    assert len(shops)==242 and len(truth)==len(cards)==82 and len(edits)==488 and len(forest)==160
    subprocess.run(['node',str(HERE.parent/'repair/originals.mjs'),str(folder)],check=True)
    originals = read(folder/'originals.json')
    for i,shop in enumerate(shops):
        for r in NODES:
            order = originals[i][4*r]
            check_generation(shop,order,r,0)
            if i>=82 and r:
                continue
            record = edits[4*i+r if i<82 else 328+i-82]
            assert record['task']==shop['name'] and record['source']==r
            drafts,features = check(shop,order,record)
            early,returned,_ = paths(record['states'])
            if i<82:
                def actual(k):
                    return makespan(shop['routes'],truth[i],drafts[k])
                assert cards[i][r]==dict(scope=SCOPE,task=shop['name'],rank=i,source=r,
                    features=features,initial=actual(0),early=list(map(actual,early)),
                    terminal=list(map(actual,returned)))
            else:
                assert forest[i-82]==dict(task=shop['name'],features=features,
                                           states=record['states'],terminal=returned)
    print('Rebuilt all 328 cards, 160 shared-start trees and 117,072 trials')


if __name__=='__main__':
    rebuild(Path(sys.argv[1]))
