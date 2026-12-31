"""Independent Python reconstruction of roster, receipts, delays, actions and cost."""
from collections import Counter
import csv
import hashlib
import io
import json
import math
from pathlib import Path
from statistics import mean, stdev
import sys

ROOT=Path(__file__).resolve().parent
ARMS='LSIWFEA'
SLOTS=range(5)


def calibrate(groups,options):
    fit=[r for block in groups['fit'] for r in block]
    train=fit+[r for block in groups['gate'] for r in block]
    hits=[sum(v[i]==gold for v,gold in train) for i in SLOTS]
    order=sorted(SLOTS,key=lambda j:(-hits[j],j))
    weights=[]
    for i in SLOTS:
        valid=[v[i]==y for v,y in fit if v[i]>=0]
        if valid:
            ratio=(options-1)*(1+sum(valid))/(1+len(valid)-sum(valid))
            weights.append(math.floor(1e6*max(0,math.log(ratio))+.5))
        else:
            weights.append(0)
    return dict(hits=hits,order=order,weights=weights)


def review(v,i,w,options):
    assert v[i]>=0
    def choose(pairs):
        totals=Counter()
        first={}
        for j,(c,amount) in pairs.items():
            totals[c]+=amount
            first[c]=min(first.get(c,j),j)
        top=max(totals,key=lambda c:(totals[c],-first[c]))
        return v[i] if totals[top]<=totals[v[i]]+405465 else top
    complete={j:(x,w[j] if x>=0 else 0) for j,x in enumerate(v)}
    order=sorted((j for j in SLOTS if j!=i),key=lambda j:(-w[j],j))
    prefix={i:complete[i]}
    path=''
    while order:
        candidates={x[0] for x in prefix.values()}
        if len(candidates)<options+1:
            candidates.add(99)
        possible={choose({**prefix,**{j:(c,w[j]) for j in order}}) for c in candidates}
        if len(possible)==1 and 99 not in possible:
            break
        j=order.pop(0)
        path+=str(j)
        prefix[j]=complete[j]
    assert choose(prefix)==choose(complete)
    return choose(complete),path


def charge(own,answer,path,y):
    change=int(own!=answer)
    gain=change*int(answer==y)
    loss=change*int(own==y)
    before=1000*gain-1500*loss-change
    return Counter(n=1,correct=int(answer==y),gain=gain,loss=loss,changed=change,reads=len(path),
                   silent=int(not path),before=before,regular=before-1.125*len(path))


def switches(histories):
    def enabled(xs):
        return len(xs)>=2 and mean(xs)>1.645*stdev(xs)/math.sqrt(len(xs))
    return ''.join(str(int(enabled(xs))) for xs in histories)


def replay(name,data,options,models,ticks,probes,actions):
    fit=calibrate(data,options)
    assert fit==models[name]
    w,order=fit['weights'],fit['order']
    payments=[Counter(checks=0,reads=0,pending=0) for _ in SLOTS]
    history=[[] for _ in SLOTS]
    stream=data['stream']
    transitions=[]
    changes=Counter()
    rescued=Counter()
    books=[]

    def shadow(block,tick=None):
        samples=[[] for _ in SLOTS]
        for t,(v,y) in enumerate(block):
            for i in SLOTS:
                if v[i]<0:
                    continue
                a,path=review(v,i,w,options)
                samples[i].append(charge(v[i],a,path,y)['regular'])
                if tick is not None:
                    assert next(probes)==list(map(str,[name,tick,t,i,a,path]))
                    payments[i].update(checks=1,reads=len(path),pending=int(tick+4>=len(stream)))
        return samples

    def apply(batch):
        for i,xs in enumerate(batch):
            if xs:
                history[i].append(mean(xs))

    for block in data['gate']:
        apply(shadow(block))
    fixed=previous=switches(history)
    pending={}
    for j,block in enumerate(stream):
        is_probe=j%5==0
        due=j-4 if j>=4 and (j-4)%5==0 else None
        if due is not None:
            apply(pending.pop(due))
        current=switches(history)
        for i in SLOTS:
            if previous[i]!=current[i]:
                transitions.append([j,i,previous[i],current[i]])
        previous=current
        expected=[name,j,len(block),int(is_probe),'' if due is None else due,fixed,current,
                  '|'.join(str(len(xs)) for xs in history)]
        assert next(ticks)==list(map(str,expected)), (name,j)
        if is_probe:
            pending[j]=shadow(block,j)
            continue
        sums=[{a:Counter() for a in ARMS} for _ in SLOTS]
        for t,(v,y) in enumerate(block):
            assert y==-2 or y in v and y>=0
            for i,own in enumerate(v):
                def take(k):
                    return (own,'') if k==i else (v[k] if v[k]>=0 else own,str(k))
                local=(own,'')
                repair=local if own>=0 else take(next(k for k in order if k!=i))
                weighted=review(v,i,w,options) if own>=0 else repair
                start=weighted if fixed[i]=='1' else repair
                active=weighted if current[i]=='1' else repair
                choices=dict(L=local,S=take(order[0]),I=repair,W=weighted,F=start,E=start,A=active)
                for a,(answer,path) in choices.items():
                    assert next(actions)==list(map(str,[name,j,t,i,a,answer,path])),(name,j,t,i,a)
                    sums[i][a].update(charge(own,answer,path,y))
                if own<0:
                    assert active==start==repair
                    rescued.update(charge(own,*repair,y))
                elif fixed[i]!=current[i]:
                    old=charge(own,*start,y)
                    new=charge(own,*active,y)
                    changes.update(valid=1,reopened=int(current[i]=='1'),paused=int(current[i]=='0'),
                                   different=int(start[0]!=active[0]),correct_delta=new['correct']-old['correct'],
                                   gain_delta=new['gain']-old['gain'],loss_delta=new['loss']-old['loss'],
                                   reads_delta=new['reads']-old['reads'])
        books.append((j,sums))
    n=sum(block[0]['L']['n'] for _,block in books)
    for i,pay in enumerate(payments):
        pay['charge']=pay['checks']+1.125*pay['reads']
        for _,block in books:
            for a,r in block[i].items():
                assert r['correct']==block[i]['L']['correct']+r['gain']-r['loss']
                r['net']=r['regular']-(pay['charge']*r['n']/n if a in 'EA' else 0)
    return books,dict(fixed=fixed,final=previous,switches=transitions,probes=payments,
                      pending_clusters=len(pending),different_gate=changes,invalid=rescued)


def total(rows):
    r=Counter()
    for row in rows:
        r.update(row)
    return r


def views(by_task,i=None):
    def arm(block,a):
        return block[i][a] if i is not None else total(receiver[a] for receiver in block)
    return {a:{name:[arm(b,a) for _,b in blocks] for name,blocks in by_task.items()} for a in ARMS}


def rate(rows,k):
    return mean(r[k]/r['n'] for r in rows)


def describe(sets):
    r=total(x for rows in sets.values() for x in rows)
    def avg(key):
        return mean(rate(rows,key) for rows in sets.values())
    return dict(**r,accuracy_pct=100*r['correct']/r['n'],macro_accuracy_pct=100*avg('correct'),
                micro_net=r['net']/r['n'],macro_net=avg('net'),macro_regular=avg('regular'),
                macro_before=avg('before'))


def compare(x,y,critical):
    deltas={task:[(a['net']-b['net'])/a['n'] for a,b in zip(x[task],y[task])] for task in x}
    means={t:mean(ds) for t,ds in deltas.items()}
    avg=mean(means.values())
    se=math.sqrt(sum(stdev(ds)**2/len(ds) for ds in deltas.values()))/len(deltas)
    micro=describe(x)['micro_net']-describe(y)['micro_net']
    return dict(delta=avg,lower=avg-critical*se,upper=avg+critical*se,micro=micro,tasks=means)


def summarize(by_task,logs):
    all_arms=views(by_task)
    arms={a:describe(rows) for a,rows in all_arms.items()}
    assert all(r['n']==5405 for r in arms.values())
    checks={}
    testing=True
    for control in 'FESIL':
        c=compare(all_arms['A'],all_arms[control],2.015)
        passed=c['lower']>10 and c['micro']>0
        c['status']=('pass' if passed else 'stop') if testing else 'descriptive'
        testing=testing and passed
        checks[control]=c
    risks=[]
    for i in SLOTS:
        subset=views(by_task,i)
        risks.append(compare(subset['A'],subset['L'],2.69))
    probes=total(p for log in logs.values() for p in log['probes'])
    assert abs(arms['A']['regular']-arms['A']['net']-probes['charge'])<1e-6
    assert abs(arms['F']['net']-arms['E']['net']-probes['charge'])<1e-6
    return dict(arms=arms,contrasts=checks,risk=risks,protected=all(c['lower']>=-10 for c in risks),
                logs=logs,probes=probes,different_gate=total(x['different_gate'] for x in logs.values()),
                invalid=total(x['invalid'] for x in logs.values()))


def rounded(o):
    if isinstance(o,dict):
        return {k:rounded(v) for k,v in o.items()}
    if isinstance(o,list):
        return [rounded(v) for v in o]
    return round(o,6) if isinstance(o,float) else o


def emit(name,text):
    p=ROOT/name
    if sys.argv[1:]==['--write']:
        with p.open('x',encoding='ascii',newline='\n') as f:
            f.write(text)
    else:
        assert len(sys.argv)==1 and p.read_text(encoding='ascii')==text, name


def main():
    lock=json.loads((ROOT/'inputs.json').read_text())
    for p,digest in lock['files'].items():
        assert hashlib.sha256((ROOT/p).read_text(encoding='utf8').encode()).hexdigest()==digest
    panels=json.loads((ROOT/'panels.json').read_text())
    models=json.loads((ROOT/'models.json').read_text())
    ticks,probes,actions=[csv.reader(io.StringIO((ROOT/(name+'.csv')).read_text()))
                          for name in ['ticks','probes','decisions']]
    for stream in (ticks,probes,actions):
        next(stream)
    books,logs={},{}
    for task,spec in lock['tasks'].items():
        assert all(list(map(len,panels[task][k]))==sz for k,sz in spec['sizes'].items())
        books[task],logs[task]=replay(task,panels[task],spec['options'],models,ticks,probes,actions)
    assert all(next(stream,None) is None for stream in (ticks,probes,actions))
    assert sum(map(len,books.values()))==561
    report=rounded(summarize(books,logs))
    f=io.StringIO()
    w=csv.writer(f,lineterminator='\n')
    fields=['n','correct','gain','loss','changed','reads','silent','before','regular','net']
    w.writerow(['task','tick','receiver','arm',*fields])
    for name,blocks in books.items():
        for tick,b in blocks:
            for i,arms in enumerate(b):
                for a,row in arms.items():
                    w.writerow([name,tick,i,a,*(round(row[k],9) for k in fields)])
    emit('groups.csv',f.getvalue())
    emit('summary.json',json.dumps(report,indent=2)+'\n')
    print('Verified every delayed update, probe and 37,835 choices.',report['contrasts']['F'])


if __name__=='__main__':
    main()
