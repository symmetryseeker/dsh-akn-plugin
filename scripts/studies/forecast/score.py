"""Study 102. Paired inference on disjoint eight-series networks only."""
import json
from math import sqrt
from statistics import mean,stdev
import sys
from audit import audit
from common import HERE, UNIT, ARMS, FREQ, load

from math import atan,cos,exp,fsum,lgamma,pi
sys.path.insert(0,str(HERE.parent))
from vote_replay import student_p as central_p


def student_p(t,df):
    # In the extreme tail the archived 4096-panel quadrature loses
    # precision at large df. Integrate the small tail directly.
    if abs(t)<5:
        return central_p(t,df)
    theta = atan(abs(t)/sqrt(df))
    step = (pi/2-theta)/65536
    norm = sqrt(pi)*exp(lgamma(df/2)-lgamma((df+1)/2))
    inner = fsum((4 if j%2 else 2)*cos(theta+j*step)**(df-1) for j in range(1,65536))
    tail = (cos(theta)**(df-1)+inner)*step/(3*norm)
    return tail if t>0 else 1-tail


def infer(d):
    mu = mean(d)
    se = stdev(d)/sqrt(len(d))
    if not se:
        return dict(ci95=None,p=None,adjustedP=None,passed=False)
    left,right = 0,8
    for _ in range(55):
        mid = (left+right)/2
        if student_p(mid,len(d)-1)>.025:
            left = mid
        else:
            right = mid
    p = student_p((mu-.10)/se,len(d)-1)
    return dict(ci95=[round(mu+sign*right*se,7) for sign in (-1,1)],
                p=float(f'{p:.7g}'),adjustedP=float(f'{min(1,p*5):.7g}'),passed=p<.01)


def signs(xs):
    return dict(better=sum(i>0 for i in xs),worse=sum(i<0 for i in xs),same=xs.count(0))


def audit_losses():
    panels,choices = audit()
    costs = iter(load(HERE/'losses.json'))
    groups = []
    for (freq,_,panel),routes in zip(panels,choices,strict=True):
        h,m = FREQ[freq]
        group = []
        for node,((key,n,_,_),allocated) in enumerate(zip(panel,routes,strict=True)):
            values = next(costs)
            assert len(values)==6 and all(type(x)==int and 0<=x<=200*UNIT for x in values)
            actions = [c[0] for c in allocated]+[0,5]
            loss = [values[a] for a in actions]
            group.append(dict(freq=freq,node=node,overlap=n<4*h+max(4,2*m),key=key,
                              actions=actions,loss=loss,best=min(values[:5]),
                              nearestSources=len({slot//4 for slot in allocated[2][1:]}),
                              nearestLocal=any(slot//4==node for slot in allocated[2][1:])))
        groups.append(group)
    assert next(costs,None) is None
    return groups


def points(raw):
    return round(sum(raw)/(len(raw)*UNIT),7)


def describe(rows):
    s = dict(n=len(rows),scores={},contrasts={})
    for i,arm in enumerate(ARMS):
        s['scores'][arm] = points([r['loss'][i] for r in rows])
        if i:
            gains = [r['loss'][i]-r['loss'][0] for r in rows]
            s['contrasts'][arm] = dict(mean=points(gains),**signs(gains),
                 different=sum(r['actions'][0]!=r['actions'][i] for r in rows),
                 ceiling=points([r['loss'][i]-r['best'] for r in rows]))
    return s


def substitution_bound(delta):
    """Post hoc accounting only. No learned gate or new comparison.
    A veto returns the comparator. Keeping all wins and vetoing the
    largest losses first gives a lower bound on required interventions."""
    total = sum(delta)
    positive = sum(max(v,0) for v in delta)
    damages = sorted((-v for v in delta if v<0),reverse=True)
    negative = sum(damages)
    assert positive-negative==total
    target = len(delta)*100_000
    prefix = 0
    vetoes = None
    for i in range(len(damages)+1):
        if total+prefix>target:
            vetoes = i
            break
        if i<len(damages):
            prefix += damages[i]
    return dict(upside=round(positive/(UNIT*len(delta)),8),
                downside=round(negative/(UNIT*len(delta)),8),
                minHarmFractionAtFullUpside=round((target-total)/negative,8) if negative else None,
                minVetoes=vetoes)


def report():
    groups = audit_losses()
    n = len(groups)
    flat = [r for g in groups for r in g]
    overall = describe(flat)
    for i,arm in enumerate(ARMS[1:],1):
        nets = [sum(r['loss'][i]-r['loss'][0] for r in g) for g in groups]
        d = [value/(8*UNIT) for value in nets]
        overall['contrasts'][arm].update(networks=signs(nets),**infer(d))
    byfreq = {name:describe([r for r in flat if r['freq']==name]) for name in FREQ}
    for i,arm in enumerate(ARMS[1:],1):
        gains = [[r['loss'][i]-r['loss'][0] for r in flat if r['freq']==f] for f in FREQ]
        equal = mean([mean(delta) for delta in gains])/UNIT
        drop = {name:points([v for j,vs in enumerate(gains) if j!=idx for v in vs])
                for idx,name in enumerate(FREQ)}
        overall['contrasts'][arm].update(equalFrequency=round(equal,7),without=drop)
    actions = {}
    for i,arm in enumerate(ARMS[:4]):
        changed = [r for r in flat if r['actions'][i]!=0]
        gains = [r['loss'][4]-r['loss'][i] for r in changed]
        actions[arm] = dict(counts=[sum(r['actions'][i]==a for r in flat) for a in range(5)],
                            correctionVsBase=signs(gains),reads=4*len(flat),available=32*len(flat) if arm in 'DH' else 4*len(flat),
                            headersPerNetwork=32,uniqueHeaderScans=len(flat)*32,withEchoScans=len(flat)*64,withGain=round(sum(max(v,0) for v in gains)/(len(flat)*UNIT),7),
                            withHarm=round(sum(max(-v,0) for v in gains)/(len(flat)*UNIT),7))
    passes = sum(v['passed'] for v in overall['contrasts'].values())
    positive = all(s['contrasts'][k]['mean']>0 for k in 'PH' for s in byfreq.values())
    def by(key,levels):
        parts = [[r for r in flat if r[key]==i] for i in levels]
        return [describe(part) if part else None for part in parts]
    bounds = {a:substitution_bound([r['loss'][i]-r['loss'][0] for r in flat]) for i,a in [(1,'P'),(2,'H')]}
    return dict(postHocBounds=bounds,networks=n,passes=passes,broad=passes==5 and positive,overall=overall,
                resources=dict(discoveryOrigins=4*len(flat),historicalScores=20*len(flat),
                               testScores=6*len(flat),actions=actions,
                               nearestSourceCount=[sum(r['nearestSources']==i for r in flat) for i in range(1,5)],
                               nearestHadLocal=sum(r['nearestLocal'] for r in flat)),
                frequencies=byfreq,receivers=by('node',range(8)),overlap=by('overlap',[False,True]),
                byDAction=[describe(sub) if (sub:=[r for r in flat if r['actions'][0]==i]) else None for i in range(5)])


if __name__=='__main__':
    result = report()
    text = json.dumps(result,indent=2,allow_nan=False)+'\n'
    dest = HERE/'summary.json'
    if '--check' in sys.argv:
        assert dest.read_text()==text
    else:
        dest.write_text(text,newline='\n')
    print(result['networks'],'networks,',result['passes'],'of five tests passed')
    for key,v in result['overall']['contrasts'].items():
        print(key,v['mean'],v['ci95'],v['adjustedP'],v['networks'],v['passed'])
