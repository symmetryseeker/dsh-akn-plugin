"""Replay archived outcomes at the original response position selected by each policy."""
import csv
from collections import Counter
import json
from pathlib import Path
import sys

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from vote_replay import compare,require

ARMS='PHAQTUWG'
CODES='0123456789ABC'


def read(name):
    with (HERE/name).open(encoding='utf8',newline='') as f:
        yield from csv.DictReader(f)


def actions(p):
    """Independently recover all selected positions using integer score orderings."""
    require(len(p)==12 and set(p)<=set(CODES),'invalid pattern')
    strong,weak=list(range(4)),list(range(4,8))
    valid=lambda slots:[i for i in slots if p[i]!='0']
    def vote(slots,score=None):
        if score is None:
            score=Counter(p[i] for i in slots).__getitem__
        indices=valid(slots)
        return max(indices,key=lambda i:score(p[i])) if indices else None
    def encode(i):
        return '-' if i is None else CODES[i]
    both=lambda i:2*encode(i)
    h,s=vote(strong),vote(weak)
    a,b=Counter(p[:4]),Counter(p[4:8])
    choices={p[i] for i in valid(strong) if a[p[i]]==a[p[h]]}
    reason='unique' if len(choices)==1 else 'tie' if choices else 'missing'
    q=vote(strong,lambda v:(a[v],b[v])) if choices else s
    t=vote(strong,lambda v:(a[v],int(s is not None and v==p[s]))) if choices else s
    w=vote(strong+weak,lambda v:5*a[v]+b[v])
    require(w==q,'weighted vote position mismatch')
    return dict(pattern=p,reason=reason,P=encode(h)+encode(s),H=both(h),
                A=encode(vote([0,1,6,7]))+encode(vote([2,3,4,5])),
                Q=both(q),T=both(t),U=both(vote(strong+weak)),W=both(w),
                G=both(vote(strong+list(range(8,12)))))


def analyse():
    ids=json.loads((HERE/'roster.json').read_bytes())['retained']
    require(ids==sorted(set(ids)) and len(ids)>1,'invalid roster')
    policies={}
    for row in read('choices.csv'):
        p=row['pattern']
        require(p not in policies and row==actions(p),'inconsistent blind choice')
        policies[p]=(row['reason'],{arm:tuple(-1 if x=='-' else CODES.index(x) for x in row[arm]) for arm in ARMS})
    remaining={}
    for row in read('patterns.csv'):
        i,p,n=int(row['item']),row['pattern'],int(row['count'])
        require(n>0 and i in ids and p in policies and (i,p) not in remaining,'unexpected pattern')
        remaining[i,p]=n
    require({p for i,p in remaining}==set(policies),'unused decisions')
    seen=set()
    rows={i:Counter() for i in ids}
    for row in read('grades.csv'):
        i,p,m,n=int(row['item']),row['pattern'],int(row['mask']),int(row['count'])
        require(0<=m<4096 and 0<n<=remaining.get((i,p),0) and (i,p,m) not in seen,'invalid grade partition')
        remaining[i,p]-=n
        seen.add((i,p,m))
        why,slots=policies[p]
        hits=lambda j: j>=0 and bool(m & (1<<j))
        q=rows[i]
        q['blocks']+=n
        q[why]+=n
        q[why+'Changed']+=n*(slots['Q'][0]!=slots['H'][0])
        d=int(hits(slots['Q'][0]))-int(hits(slots['H'][0]))
        q[why+'Gain']+=n*(d==1)
        q[why+'Loss']+=n*(d==-1)
        if why=='unique':
            require(slots['Q']==slots['H'],'unprotected decision')
        conflict=False
        flags={}
        for j,key in enumerate(p):
            if key=='0':
                q['invalid'+str(j//4)]+=n
                q['invalidButMarkedCorrect']+=n*hits(j)
            elif flags.setdefault(key,hits(j))!=hits(j):
                conflict=True
        q['withinBlockConflicts']+=n*conflict
        for arm,selected in slots.items():
            for x,idx in enumerate(selected):
                suffix=arm+str(x)
                hit=hits(idx)
                q[suffix]+=n*hit
                q['missing'+suffix]+=n*(idx<0)
                diff=int(hits(slots['Q'][x]))-int(hit)
                q['gain'+suffix]+=n*(diff==1)
                q['loss'+suffix]+=n*(diff==-1)
    require(not any(remaining.values()) and all(q['blocks']==1250 for q in rows.values()),'missing trials')
    total=Counter()
    for q in rows.values():
        total.update(q)
    n=total['blocks']
    arms={}
    for arm in ARMS:
        record={'correct':[total[arm+x] for x in '01'],'missing':[total['missing'+arm+x] for x in '01']}
        record['accuracy']=round(sum(record['correct'])/(2*n),10)
        gains=[total['gain'+arm+x] for x in '01']
        losses=[total['loss'+arm+x] for x in '01']
        diffs=[(q['Q0']+q['Q1']-q[arm+'0']-q[arm+'1'])/2500 for q in rows.values()]
        change=compare(diffs,{'H':.005,'P':.01}.get(arm))
        change.update(gains=gains,losses=losses,
                      utilityPer1000=round((sum(gains)-2*sum(losses))*500/n,6))
        for j in range(2):
            require(gains[j]-losses[j]==total['Q'+str(j)]-record['correct'][j],'bad change')
        record['Qminus']=change
        arms[arm]=record
    flow={r:{k or 'blocks':total[r+k] for k in ('','Changed','Gain','Loss')} for r in ('unique','tie','missing')}
    reads=total['tie']+total['missing']
    summary=dict(questions=len(ids),blocks=n,receivers=['70B','8B'],sourceMissing=[total['invalid'+str(j)] for j in range(3)],
                 invalidMarkedCorrect=total['invalidButMarkedCorrect'],blockGradeConflicts=total['withinBlockConflicts'],
                 vsDelegation=flow,weakSlots=dict(Q=4*reads,T=reads,W=4*n),arms=arms,
                 jointPass=all(arms[arm]['Qminus']['passed'] for arm in 'HP'))
    keys=sorted(total)
    table='item,'+','.join(keys)+'\n'+''.join(str(i)+','+','.join(str(q[k]) for k in keys)+'\n' for i,q in rows.items())
    return summary,table


if __name__=='__main__':
    summary,table=analyse()
    for name,value in [('by-question.csv',table),('summary.json',json.dumps(summary,indent=2)+'\n')]:
        path=HERE/name
        if '--check' in sys.argv:
            require(path.read_text(encoding='utf8')==value,'replay changed '+name)
        else:
            path.write_text(value,encoding='utf8',newline='\n')
    print('All policies and partitions verified. Joint gate',summary['jointPass'])
