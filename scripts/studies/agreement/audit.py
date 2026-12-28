"""Standard-library reimplementation using exact fractions and batch history windows."""
import csv
import hashlib
import json
from fractions import Fraction as Q
from pathlib import Path

root=Path(__file__).resolve().parent
def read(name,pin=None):
    content=(root/name).read_bytes().replace(b'\r\n',b'\n')
    if pin:assert hashlib.sha256(content).hexdigest()==pin
    return content.decode('utf8')
report=json.loads(read('summary.json'))
rows=json.loads(read('panel.json','43d1b3c230e13981729b7a3ac4b8ae01df53c55738e7ebf9805e0fe29af43e75'))['rows']
prior=json.loads(read('diagnostic.json','9d3c3266519332428dfbe893f705e32931ca91330eeccfe162f9af930ec0400b'))['rows']
trace=list(csv.DictReader(read('decisions.csv',report['trace']).splitlines()))
assert len(rows)==207 and len(trace)==828 and len(set(x[0] for x in rows))==207
assert len(prior)==85 and not set(x[0] for x in rows)&set(x[0] for x in prior)
for j,detail in enumerate(report['historical']):
    observed=[x[2] for x in prior if min(x[2][i][j] for i in (0,1))>0]
    assert len(observed)==detail['known']
    assert sum(pair[0][j]!=pair[1][j] for pair in observed)==detail['different']
names=['OH','AC','AG','SG']
def close(x,y):
    assert abs(float(x)-y)<1e-7,(x,y)
def strength(t,i,refs,k):
    signatures=rows[t][2]
    if any(not signatures[p][0] for p in [i,i^1,*refs]):return 0
    matched=(h+1 for h,v in enumerate(signatures[i][:k]) if v and v in [signatures[r][h] for r in refs])
    return max(matched,default=0)

choices={}
for t,(_,_,evidence,_) in enumerate(rows):
    for i,name in enumerate(names):
        other=[r for r in range(4) if r//2!=i//2]
        def prefer(refs,k):
            return int(strength(t,i^1,refs,k)>strength(t,i,refs,k))
        d={'ready':int(all(x[0] for x in evidence)),
           'own':strength(t,i,other,4),'peer':strength(t,i^1,other,4),
           'oneReviewer':Q(sum(prefer([r],4) for r in other),2)}
        for depth,key in enumerate(('files','functions','regions','edits'),1):
            d[key]=prefer(other,depth)
        row=trace[t*4+i]
        assert row['receiver']==name and int(row['index'])==t
        for k,x in d.items():close(x,float(row[k]))
        choices[t,i]=d

def score(t,i):
    v=rows[t][3]
    return 0 if v[i]==v[i^1] else 2 if v[i^1] else -3

def replay(mode):
    ref=report['results'][mode]
    task_ids=range(207) if mode=='same' else range(50,207)
    selected={}
    for t in task_ids:
        for i in range(4):
            d=choices[t,i]
            if mode=='same':
                selected[t,i]=dict(d,local=0,blind=1)
                continue
            stop={'next':t,'lag21':t-20,'frozen':50}[mode]
            history=[sum(score(e,j) for e in range(stop) if choices[e,j]['edits']
                         and choices[e,j]['peer']==d['peer']) for j in range(4)]
            personal=history[i]
            borrowed=sum(history[j] for j in range(4) if i//2!=j//2)
            new=dict(local=0,current=d['edits'],private=int(d['edits'] and personal>0),
                     shared=int(d['edits'] and personal+borrowed>0))
            for key,v in dict(personal=personal,borrowed=borrowed,private=new['private'],shared=new['shared']).items():
                assert int(trace[t*4+i][mode+'_'+key])==v
            selected[t,i]=new

    groups={rows[t][1] for t in task_ids}
    if mode=='same':
        for repo in groups:
            active=[t for t in task_ids if rows[t][1]==repo]
            for i in range(4):
                rate=Q(sum(choices[t,i]['edits'] for t in active),len(active))
                for t in active:selected[t,i]['matched']=rate

    def metrics(ts,i,arm):
        count=len(ts)
        before=sum(rows[t][3][i] for t in ts)
        switches=sum(selected[t,i][arm] for t in ts)
        gains=sum(selected[t,i][arm] for t in ts if score(t,i)>0)
        losses=sum(selected[t,i][arm] for t in ts if score(t,i)<0)
        correct=before+gains-losses
        U=gains-Q(3,2)*losses
        checks=0 if arm in ('blind','local') else count*4
        queries=count*{'blind':1,'local':0}.get(arm,3)
        V=U-Q(queries*10+checks,1000)
        return dict(before=before,switches=switches,gains=gains,losses=losses,count=count,
                    correct=correct,U=U,V=V,queries=queries,checks=checks,accuracy=Q(correct,count))
    treat,control=('edits','files') if mode=='same' else ('shared','private')
    assert (ref['treated'],ref['control'])==(treat,control)
    assert ref['ready']==sum(choices[t,0]['ready'] for t in task_ids)
    def difference(ts,i):
        return metrics(ts,i,treat)['V']-metrics(ts,i,control)['V']
    total=0
    passed=True
    for i,n in enumerate(names):
        for arm,summary in ref['byNode'][n].items():
            expected=metrics(task_ids,i,arm)
            assert expected.keys()==summary.keys()
            for k,x in expected.items():close(x,summary[k])
        delta=difference(task_ids,i)
        close(delta,ref['effects'][n]['V'])
        for k,change in [('added',1),('dropped',-1)]:
            assert sum(selected[t,i][treat]-selected[t,i][control]==change for t in task_ids)==ref['effects'][n][k]
        passed=passed and delta>0 and metrics(task_ids,i,treat)['V']>0
        total+=delta
    for arm,h in ref['pooled'].items():
        for k,v in h.items():
            if k=='perDecision':
                close(Q(sum(metrics(task_ids,i,arm)['U'] for i in range(4)),4*len(task_ids)),v)
            else:close(sum(metrics(task_ids,i,arm)[k] for i in range(4)),v)
    assert set(ref['groups'])==groups
    worst=[]
    for repo in groups:
        active=[t for t in task_ids if rows[t][1]==repo]
        excluded=[t for t in task_ids if rows[t][1]!=repo]
        r=ref['groups'][repo]
        assert r['size']==len(active)
        close(sum(difference(active,i) for i in range(4)),r['V'])
        worst.append(sum(difference(excluded,i) for i in range(4)))
        close(worst[-1],r['without'])
    assert (passed and min(worst)>0)==ref['pass']
    close(total,ref['delta'])
    close(min(worst),ref['worst'])
    print(mode,len(task_ids),'tasks, exact contrast',total,'gate',ref['pass'])
for mode in ('same','next','lag21','frozen'):replay(mode)
print('All 828 current-task decisions and 1884 history decisions match.')
