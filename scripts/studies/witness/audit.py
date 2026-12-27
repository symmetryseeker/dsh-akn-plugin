"""Independent standard-library reconstruction, including the historical opportunity ceiling."""
from collections import Counter,defaultdict
from fractions import Fraction as Q
from pathlib import Path
import csv,hashlib,json,sys

HERE=Path(__file__).resolve().parent
nodes=['MQ','OQ','MC','OC']
def checked(path,pin):
    raw=path.read_bytes().replace(b'\r\n',b'\n')
    assert hashlib.sha256(raw).hexdigest()==pin
    return raw.decode()
def close(value,stored):
    assert abs(float(value)-stored)<1e-7,(value,stored)
pins=json.loads((HERE/'pins.json').read_bytes())
data=json.loads(checked(HERE/'inputs.json',pins['inputs']))
rows=data['panel']
availability={(t,k):ok for t,k,ok in data['base']}
truth=checked(HERE.parent/'receiver/panel.csv','8a0759282460c49766cd149ccdd00aea7bce3b0739d6ec7987ff8a85705ddce2')
statuses={(x['task'],x['node']):x['official']=='1' for x in csv.DictReader(truth.splitlines())}
labels=[[statuses[r['task'],n] for n in nodes] for r in rows]
assert len(rows)==500 and len(set(r['task'] for r in rows))==500
report=json.loads((HERE/'summary.json').read_bytes())
traces=iter(csv.DictReader(checked(HERE/'decisions.csv',report['trace']).splitlines()))
used=set()
def independent_pick(t,limit,n):
    r=rows[t]
    options=[]
    for j,inter in r['edges']:
        if j>limit:continue
        v=rows[j]
        assert v['repo']==r['repo'] and j<t
        opinions=Counter()
        for i,edits in enumerate(v['edits']):
            if (n is None or i==n) and labels[j][i]:opinions.update(set(edits))
        if opinions:
            k=min(opinions,key=lambda k:(-opinions[k],k))
            options.append((Q(inter,r['size']+v['size']-inter),j,k))
    if not options:return -1,-1,-1
    _,j,k=max(options)
    used.add((t,k))
    return j,k,availability[t,k]

def outcomes(ts,n,arm):
    m=Counter(dict.fromkeys(['proposed','confirmed','queries','swaps','checks','gains','losses','before'],0))
    rate={}
    if arm=='matched':
        for t in ts:
            key=rows[t]['repo']
            if key not in rate:
                group=[u for u in ts if rows[u]['repo']==key]
                rate[key]=Q(sum(action[u,n,'shared'][4] for u in group),len(group))
    for t in ts:
        own,peer=labels[t][n],labels[t][n^1]
        m['before']+=own
        if arm in ('local','blind'):
            change=query=int(arm=='blind')
            checks=0
        else:
            src,_,ok,query,change,checks=action[t,n,'shared' if arm=='matched' else arm]
            m['proposed']+=src>=0
            m['confirmed']+=ok==1
            if arm=='matched':change=rate[rows[t]['repo']]
        m['queries']+=query
        m['swaps']+=change
        m['checks']+=checks
        if own!=peer:m['losses' if own else 'gains']+=change
    m['tasks']=len(ts)
    m['correct']=m['before']+m['gains']-m['losses']
    m['accuracy']=Q(m['correct'],len(ts))
    m['U']=m['gains']-Q(3,2)*m['losses']
    m['V']=m['U']-Q(10*m['queries']+m['checks'],1000)
    return m

targets=range(100,500)
repos={rows[t]['repo'] for t in targets}
assert len(repos)==12
for mode in ('next','lag21','frozen'):
    ref=report['results'][mode]
    action={}
    for t in targets:
        limit={'next':t-1,'lag21':t-21,'frozen':99}[mode]
        for n,name in enumerate(nodes):
            for s in ('private','shared'):
                j,k,exists=independent_pick(t,limit,n if s=='private' else None)
                local,peer=rows[t]['edits'][n],rows[t]['edits'][n^1]
                query=int(exists==1 and bool(local) and k not in local)
                swap=int(query and k in peer)
                checks=int(j>=0)+int(exists==1)+query
                vals=(j,k,exists,query,swap,checks)
                action[t,n,s]=vals
                assert list(next(traces).values())==[mode,str(t),name,s,*map(str,vals)]
    if mode=='next':primary=action
    diff=0
    passed=True
    for n,name in enumerate(nodes):
        for arm in ('local','blind','private','shared','matched'):
            stats=outcomes(targets,n,arm)
            expected=ref['byNode'][name][arm]
            assert set(stats)==set(expected)
            for k,v in stats.items():close(v,expected[k])
        a=outcomes(targets,n,'shared')
        b=outcomes(targets,n,'private')
        effects=ref['effects'][name]
        for k in ('U','V'):close(a[k]-b[k],effects[k])
        diff+=a['V']-b['V']
        passed=passed and a['V']>b['V'] and a['V']>0
        pairs=[(action[t,n,'shared'],action[t,n,'private']) for t in targets]
        assert effects['otherFile']==sum(x[1]!=y[1] for x,y in pairs)
        assert effects['differentQuery']==sum(x[3]!=y[3] for x,y in pairs)
        assert effects['sharedOnly']==sum(x[4]>y[4] for x,y in pairs)
        assert effects['privateOnly']==sum(x[4]<y[4] for x,y in pairs)
    close(diff,ref['total'])
    remain=[]
    for repo in repos:
        ts=[t for t in targets if rows[t]['repo']==repo]
        effect=sum(outcomes(ts,n,'shared')['V']-outcomes(ts,n,'private')['V'] for n in range(4))
        expected=ref['groups'][repo]
        assert expected['tasks']==len(ts)
        close(effect,expected['V'])
        close(diff-effect,expected['without'])
        remain.append(diff-effect)
    close(min(remain),ref['worst'])
    assert (passed and min(remain)>0)==ref['pass']
    print(mode,'verified',diff,'gate',ref['pass'])
assert next(traces,None) is None and used==set(availability)

# Exploratory upper bound. Use outcomes here only AFTER all actions are locked.
seen=defaultdict(set)
blocked=Counter()
queries=Counter()
expenditure=0
for t,r in enumerate(rows):
    if t>=100:
        for n,own in enumerate(labels[t]):
            other=labels[t][n^1]
            _,_,_,query,swap,checks=primary[t,n,'shared']
            expenditure+=10*query+checks
            if query:queries['own'+str(int(own))+'peer'+str(int(other))]+=1
            if swap:queries['swapped'+str(int(own))+str(int(other))]+=1
            if own or not other:continue
            a,b=[set(r['edits'][i]) for i in (n,n^1)]
            if not a or not b:kind='unknown'
            elif a==b:kind='equal'
            elif b<=a:kind='subset'
            elif not (b-a)&seen[r['repo']]:kind='absentFromHistory'
            else:kind='possible'
            blocked[kind]+=1
    for n,ok in enumerate(labels[t]):
        if ok:seen[r['repo']].update(r['edits'][n])
bound=dict(opportunities=sum(blocked.values()),partition=dict(blocked),decisions=dict(queries),
           price=expenditure/1000,ceilingAtThisPrice=(1000*blocked['possible']-expenditure)/1000)
dest=HERE/'ceiling.json'
if '--write' in sys.argv:
    with dest.open('xb') as f:f.write((json.dumps(bound,indent=2)+'\n').encode())
assert json.loads(dest.read_bytes())==bound
print('Verified 9600 actions and post-hoc bound',bound)
