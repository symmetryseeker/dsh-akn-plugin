"""Integrate nine delayed-delivery states exactly. Aggregate at pool level."""
import gzip
import json
from math import comb, lcm
from random import Random
import sys
from split import HERE, ROOT, sha, seal

ARMS = 'GKMTCU'
FIELDS = ('correct','fixes','harms','changes','peers','value')
N = 30


def load(name):
    return gzip.decompress((HERE/name).read_bytes())


def tests(pools, counts):
    common = lcm(*counts)
    scale = 72*4*common
    rng = Random(5301)
    draws = [bytes(rng.randrange(N) for _ in range(N)) for _ in range(20000)]
    out = {}
    for k in ARMS[1:]:
        raw = [(v['G']-v[k])*(common//n) for v,n in zip(pools,counts)]
        above = sum(x>10*scale for x in raw)
        total = sum(raw)
        boot = sorted(sum(raw[j] for j in draw) for draw in draws)
        out[k] = dict(mean=total/(scale*N),above10=above,positive=sum(x>0 for x in raw),
                      negative=sum(x<0 for x in raw),
                      interval=[boot[j]/(scale*N) for j in (499,19499)],
                      minLeaveOne=(total-max(raw))/(scale*(N-1)),
                      p=sum(comb(N,i) for i in range(above,N+1))/2**N)
    level = 0
    for i,k in enumerate(sorted(ARMS[2:],key=lambda a:out[a]['p'])):
        level = min(1,max(level,(4-i)*out[k]['p']))
        out[k]['holm'] = level
    for row in out.values():
        row['met'] = row['mean']>10 and row['minLeaveOne']>0 and row.get('holm',row['p'])<=.05
    return out


def metrics(p,z,y,remote):
    fix = int(p!=y==z)
    harm = int(p==y!=z)
    changed = int(z!=p)
    return (int(y==z),fix,harm,changed,remote,1000*fix-1500*harm-10*changed-remote)


def check_routes(routes):
    msgs = load('messages.gz')
    assert len(msgs)==4320 and sha(msgs)==json.loads((HERE/'exchange.json').read_bytes())['verified']
    audit = load('audit.gz')
    assert len(audit)==6480 and len(routes)==30
    for i,v in enumerate(routes):
        def label(s,j,review):
            return msgs[144*i+48*s+2*j+review]
        errors = [sum(label(s,j,0)!=label(s,j,1) for j in range(6)) for s in range(3)]
        assert v['errors']==errors and v['gate']==[int(e>=2) for e in errors]
        for a in range(4):
            for current in range(3):
                errors_now = [sum(audit[216*i+54*a+18*s+j]!=label(s,j+6,int(s!=current))
                                  for j in range(18)) for s in range(3)]
                assert v['drops'][a][current]==errors_now.index(max(errors_now))


def score(pred,routes,truth,counts):
    assert len(pred)==1559*4*15 and sum(counts)==len(truth)==1559
    assert 1<=min(pred)<=max(pred)<=26 and 1<=min(truth)<=max(truth)<=26
    common = lcm(*counts)
    def empty():
        return {k:0 for k in ARMS}
    overall = {k:dict.fromkeys(FIELDS,0) for k in ARMS}
    algorithms = [empty() for _ in range(4)]
    regimes = [empty(),empty()]
    pools = []
    offset = initial = start = 0
    for i,n in enumerate(counts):
        w = common//n
        sums = empty()
        for a in range(4):
            for y in truth[start:start+n]:
                row = pred[offset:offset+15]
                offset += 15
                initial += w*(row[0]==y)
                marks = [metrics(row[0],z,y,int(j>=2)) for j,z in enumerate(row)]
                for previous in range(3):
                    active = routes[i]['gate'][previous]
                    for current in range(3):
                        stable = previous==current
                        weight = 18 if stable else 3
                        first = 3+4*current
                        bans = [first+1+s for s in range(3)]
                        selections = {'G':[bans[previous] if active else first],
                                      'K':[first],'M':bans if active else [first],
                                      'T':[1],'C':[2],'U':[bans[routes[i]['drops'][a][current]]]}
                        for k,indices in selections.items():
                            for j in indices:
                                units = weight//len(indices)
                                for f,val in zip(FIELDS,marks[j]):
                                    overall[k][f] += val*units*w
                                value = marks[j][-1]*units
                                sums[k] += value
                                algorithms[a][k] += value*w
                                regimes[int(stable)][k] += value*w
        pools.append(sums)
        start += n
    assert offset==len(pred)
    for k in ARMS:
        assert initial*72+overall[k]['fixes']-overall[k]['harms']==overall[k]['correct']
        assert sum(v[k] for v in algorithms)==sum(v[k] for v in regimes)==overall[k]['value']
        assert overall[k]['peers']==72*common*4*N*int(k!='T')
    return dict(tests=tests(pools,counts),pools=pools,common=common,overall=overall,
                algorithms=algorithms,stay=regimes[1],switch=regimes[0],initial=initial)


def main():
    lock = json.loads((HERE/'lock.json').read_bytes())
    for name in ('pred.gz','audit.gz','messages.gz','routes.json','inputs.json','exchange.json'):
        assert sha((HERE/name).read_bytes())==lock[name]
    meta = json.loads((HERE/'inputs.json').read_bytes())
    routes = json.loads((HERE/'routes.json').read_bytes())
    check_routes(routes)
    if '--blind' in sys.argv:
        print('All prior gates and current checks verified')
        return
    release = '--release' in sys.argv
    if release:
        assert all(not (HERE/k).exists() for k in ('labels.gz','results.json'))
    truth = (ROOT/'target.bin').read_bytes() if release else load('labels.gz')
    assert sha(truth)==meta['target']
    results = score(load('pred.gz'),routes,truth,meta['counts'])
    if release:
        with (HERE/'labels.gz').open('xb') as out:
            out.write(gzip.compress(truth,mtime=0))
    seal('results.json',results,'--release')
    for k,v in results['tests'].items():
        print('G-'+k,v)


if __name__=='__main__':
    main()
