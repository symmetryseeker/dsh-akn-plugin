"""Replay every candidate without using exact evaluation times."""
import sys
from pathlib import Path
from engine import locked, split, generate, compact, makespan, NODES, save
from reconstruct import reconstruct, revise


def features(s):
    routes,times = s['routes'],s['times']
    n,m = len(routes),len(routes[0])
    jobs = list(map(sum,times))
    machines = [sum(t[row.index(h)] for row,t in zip(routes,times)) for h in range(m)]
    total = sum(jobs)
    def ratio(x,y):
        return (2000*x+y)//(2*y)
    def skew(load):
        upper = max(load)*len(load)
        return ratio(upper-total,upper)
    occupied = len({row[0] for row in routes})
    dev = sum(abs(v*m*n-total) for row in times for v in row)
    return [10*n,10*m,ratio(n,n+m),skew(machines),skew(jobs),
            ratio(min(n,m)-occupied,min(n,m)),ratio(dev,n*m*total)]


def replay(shop,rule,trace,summary):
    order = generate(shop,rule)
    best = makespan(shop['routes'],shop['times'],order)
    result,previous = order,None
    checks = cycles = changes = returned = 0
    assert len(trace['steps'])==18
    for k,(forecast,status,count,*moves) in enumerate(trace['steps'],1):
        total,_,menus,num = reconstruct(shop,order,previous,True)
        assert total==(trace['steps'][k-2][0] if k>1 else best)
        assert menus[2]==moves and num==count
        if not moves:
            assert status=='idle'
            previous = None
        else:
            checks += 1
            revised = revise(order,moves)
            if status=='cycle':
                try:
                    makespan(shop['routes'],shop['times'],revised)
                except AssertionError:
                    cycles += 1
                    previous = None
                else:
                    raise ValueError('False cycle rejection')
            else:
                assert status=='applied'
                changes += len(moves)
                previous,order = order,revised
        if forecast<best:
            best,result,returned = forecast,order,k
    assert makespan(shop['routes'],shop['times'],order)==forecast
    assert compact(result)==trace['hash']
    assert summary==dict(forecast=best,returned=returned,checks=checks,cycles=cycles,changes=changes)
    return result


def check(root):
    shops,history,groups,calibration,choices,logs = [locked(root,k) for k in
        ['shops','history','discovery','calibration','choices','logs']]
    assert len(shops)==242 and len(history)==82
    tasks = {s['name']:s for s in shops}
    assert len(tasks)==242
    names = split([s['name'] for s in shops[:82]])
    truth = {s['name']:h for s,h in zip(shops[:82],history)}
    for r in NODES:
        assert [h['task'] for h in groups[r]['tasks']]==names[r:64:4]
        for h in groups[r]['tasks']:
            s = tasks[h['task']]
            assert h['costs']==[makespan(s['routes'],truth[s['name']],generate(s,id)) for id in range(324)]
    print('Verified all 20,736 discovery runs including MWKR',flush=True)
    assert [h['task'] for h in calibration]==names[64:]
    assert [h['task'] for h in choices]==[s['name'] for s in shops[82:]]
    final = []
    for item,log in zip(calibration+choices,logs,strict=True):
        name = item['task']
        s = tasks[name]
        assert log['task']==name and features(s)==item['features']
        assert log['traces'].keys()==item['offers'].keys()
        outputs = {}
        for id,entry in log['traces'].items():
            plan = replay(s,int(id),entry,item['offers'][id])
            if name in truth:
                assert makespan(s['routes'],truth[name],plan)==item['actual'][id]
            else:
                outputs[id] = plan
        if outputs:
            final.append(outputs)
    assert len(final)==160
    save(root/'orders.json',final)
    print('Verified every local rule and joint repair on calibration and development')


if __name__=='__main__':
    check(Path(sys.argv[1]))
