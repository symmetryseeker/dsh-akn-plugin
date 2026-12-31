"""Rebuild each allocation from raw cluster rewards, then grade held-out actions."""
import csv
from collections import Counter
import hashlib
import io
import json
import math
from pathlib import Path
from statistics import mean, stdev
import sys

ROOT=Path(__file__).resolve().parent
SLOTS=range(5)
ARMS='CPSBFEUDA'
K=1.645


def scaled(d):
    return d*(2 if d>=0 else 3)


def contrast(group,i,j):
    return sum(scaled(row[1][0][j]-row[1][0][i]) for row in group)/(2000*len(group))


def state(history):
    n=len(history)
    mu=math.fsum(history)/n
    m2=math.fsum((x-mu)**2 for x in history)
    low=mu-K*math.sqrt(m2/(n*(n-1)))
    # Independent form, using the increment relative to the current mean.
    a=(n+1)*m2/n
    def after(d):
        return mu+(d-K*math.sqrt(a+d*d))/(n+1)
    peak=min(1000-mu,math.sqrt(a/(K*K-1)))
    mx=after(peak)
    mn=min(after(-1500-mu),after(1000-mu))
    assert mx<=mu+1e-9 and mn<=mx+1e-9
    possible=mn<=1e-9 if low>0 else mu>0 and mx>=-1e-9
    return int(low>0),int(possible),math.floor(abs(low)*math.sqrt(n)*1e6+.5)


def rank(groups):
    return sorted(SLOTS,key=lambda i:-sum(item[1][0][i] for g in groups for item in g))


def choose(arm,turn,info,history):
    idx=turn%5
    order=list(SLOTS)[idx:]+list(SLOTS)[:idx]
    if arm=='U':
        return order[0]
    if idx==4:
        return min(order,key=lambda i:len(history[i]))
    return min(order,key=lambda i:(-info[i][1] if arm=='A' else 0,info[i][2],len(history[i])))


def bit(values):
    return ''.join(str(v) for v in values)


def reconstruct(band,parts,sources,ticks,choices):
    fit,gate,stream=[parts[x] for x in ['fit','gate','stream']]
    ranking=rank(fit)
    peer=[next(k for k in ranking if k!=i) for i in SLOTS]
    anchor=rank(fit+gate)[0]
    assert sources==dict(rank=ranking,sources=peer,anchor=anchor)
    initial=[[contrast(g,i,peer[i]) for g in gate] for i in SLOTS]
    first=[state(hist)[0] for hist in initial]
    history={a:[xs[:] for xs in initial] for a in 'UDA'}
    previous={a:first for a in history}
    schedule={a:{} for a in history}
    logs={a:dict(probes=[0]*5,movable=0,events=[],late=0,initial=bit(first)) for a in history}
    actions={}
    for t,group in enumerate(stream):
        masks={}
        for a,h in history.items():
            due=t-3 if t-3 in schedule[a] else None
            if due is not None:
                j=schedule[a][due]
                h[j].append(contrast(stream[due],j,peer[j]))
            info=list(map(state,h))
            mask=masks[a]=[x[0] for x in info]
            for i,old in enumerate(previous[a]):
                if mask[i]!=old:
                    assert due is not None and schedule[a][due]==i
                    logs[a]['events'].append([t,i,mask[i]])
            previous[a]=mask
            slot=source=''
            if t%4==0:
                slot=choose(a,t//4,info,h)
                source=peer[slot]
                schedule[a][t]=slot
                logs[a]['probes'][slot]+=len(group)
                logs[a]['movable']+=info[slot][1]
                logs[a]['late']+=int(t+3>=len(stream))*len(group)
            expect=[band,t,a,bit(mask),bit(x[1] for x in info),'|'.join(str(len(x)) for x in h),
                    slot,'' if due is None else due,source,'|'.join(str(x[2]) for x in info)]
            assert next(ticks)==list(map(str,expect)), (band,t,a)
        if t%4:
            actions[t]=[]
            for i in SLOTS:
                fixed=peer[i] if first[i] else i
                rosters=dict(C=i,P=i,S=anchor,B=peer[i],F=fixed,E=fixed,
                             **{a:peer[i] if masks[a][i] else i for a in 'UDA'})
                assert next(choices)==list(map(str,[band,t,i,*rosters.values()]))
                actions[t].append(rosters)
    for a in history:
        logs[a]['final']=bit(previous[a])
        logs[a]['turns']=len(schedule[a])
        assert sum(logs[a]['probes'])==sum(len(g) for g in stream[::4])
    return logs,actions


def grade(parts,logs,actions):
    stream=parts['stream']
    n=sum(len(stream[t]) for t in actions)
    books={}
    for t,receivers in actions.items():
        entries=[]
        for i,selected in enumerate(receivers):
            ledger={}
            for a,j in selected.items():
                count=logs['A' if a=='E' else a]['probes'][i] if a in 'EUDA' else 0
                entry=Counter()
                for row in stream[t]:
                    values,missing=row[0 if a=='C' else 1]
                    baseline,blanks=row[1]
                    delta=values[j]-baseline[i]
                    fee=3.25*count/n
                    gross=scaled(delta)/2000
                    any_empty=bool((missing>>j)&1 or (blanks>>i)&1)
                    entry.update(n=1,score=values[j],peer=int(j!=i),blank=int((missing>>j)&1),
                                 any_empty=int(any_empty),blank_delta=delta if any_empty else 0,
                                 valid_delta=0 if any_empty else delta,improved=int(delta>0),
                                 worse=int(delta<0),gross=gross,fee=fee,net=gross-fee,
                                 different_from_U=int(j!=selected['U']),different_from_F=int(j!=selected['F']))
                ledger[a]=entry
            entries.append(ledger)
        books[t]=entries
    return books


def total(rows):
    result=Counter()
    for row in rows:
        result.update(row)
    return result


def snapshot(books,receiver=None):
    return {a:{name:[total(row[a] for row in block) if receiver is None else block[receiver][a]
                     for block in data.values()] for name,data in books.items()} for a in ARMS}


def describe(view):
    r=total(x for rows in view.values() for x in rows)
    def avg(k):
        return mean(mean(x[k]/x['n'] for x in xs) for xs in view.values())
    return dict(**r,f1_points=r['score']/r['n']/10000,macro_f1=avg('score')/10000,
                macro_net=avg('net'),macro_gross=avg('gross'),micro_net=r['net']/r['n'],
                empty_contribution=r['blank_delta']/r['n']/10000,
                nonempty_contribution=r['valid_delta']/r['n']/10000)


def compare(left,right,critical):
    by_band={k:[(x['net']-y['net'])/x['n'] for x,y in zip(left[k],right[k])] for k in left}
    means={k:mean(xs) for k,xs in by_band.items()}
    delta=mean(means.values())
    half=critical*math.sqrt(sum(stdev(xs)**2/len(xs) for xs in by_band.values()))/2
    micro=describe(left)['micro_net']-describe(right)['micro_net']
    return dict(delta=delta,lower=delta-half,upper=delta+half,micro=micro,bands=means)


def calculate(books,logs):
    view=snapshot(books)
    arms={a:describe(rows) for a,rows in view.items()}
    for a,r in arms.items():
        assert r['n']==2615 and abs(r['fee']-(578.5 if a in 'EUDA' else 0))<1e-6
        assert abs(r['empty_contribution']+r['nonempty_contribution']-
                   (r['f1_points']-arms['P']['f1_points']))<1e-7
    tests={}
    testing=True
    for a in 'UDFPS':
        c=compare(view['A'],view[a],1.98)
        ok=c['lower']>10 and c['micro']>0
        c['status']=('pass' if ok else 'stop') if testing else 'descriptive'
        testing=testing and ok
        tests[a]=c
    risks=[]
    for i in SLOTS:
        selected=snapshot(books,i)
        risks.append(compare(selected['A'],selected['P'],2.62))
    return dict(arms=arms,logs=logs,tests=tests,risk=risks,protected=all(x['lower']>=-10 for x in risks))


def rounded(v):
    if isinstance(v,dict):
        return {k:rounded(x) for k,x in v.items()}
    if isinstance(v,list):
        return [rounded(x) for x in v]
    return round(v,6) if isinstance(v,float) else v


def emit(name,content):
    target=ROOT/name
    if sys.argv[1:]==['--write']:
        with target.open('x',encoding='ascii',newline='\n') as out:
            out.write(content)
    else:
        assert len(sys.argv)==1 and target.read_text(encoding='ascii')==content,name


def main():
    lock=json.loads((ROOT/'inputs.json').read_text())
    for name,h in lock['files'].items():
        assert hashlib.sha256((ROOT/name).read_text(encoding='utf8').encode()).hexdigest()==h
    panels=json.loads((ROOT/'panels.json').read_text())
    sources=json.loads((ROOT/'sources.json').read_text())
    ticks,choices=[csv.reader(io.StringIO((ROOT/name).read_text())) for name in ['ticks.csv','choices.csv']]
    next(ticks)
    next(choices)
    logs,books={},{}
    for name,groups in panels.items():
        assert {k:list(map(len,v)) for k,v in groups.items()}==lock['bands'][name]['sizes']
        logs[name],actions=reconstruct(name,groups,sources[name],ticks,choices)
        books[name]=grade(groups,logs[name],actions)
    assert next(ticks,None) is None and next(choices,None) is None
    result=rounded(calculate(books,logs))
    out=io.StringIO()
    writer=csv.writer(out,lineterminator='\n')
    fields=list(books['direct'][1][0]['A'])
    writer.writerow(['band','tick','receiver','arm',*fields])
    for band,data in books.items():
        for t,block in data.items():
            for i,selected in enumerate(block):
                for a,r in selected.items():
                    writer.writerow([band,t,i,a,*(round(r[k],9) for k in fields)])
    emit('groups.csv',out.getvalue())
    emit('summary.json',json.dumps(result,indent=2)+'\n')
    print('Verified all 2,082 schedule ticks and 23,535 item-level choices.',result['tests']['U'])


if __name__=='__main__':
    main()
