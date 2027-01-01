"""Score only the frozen equivalence classes. No raw responses or remote calls."""
from collections import Counter
from itertools import chain
from math import atan,cos,pi,sin,sqrt
from pathlib import Path
from statistics import mean,stdev
import csv
import json
import sys

from sources import require

HERE = Path(__file__).resolve().parent
ARMS = 'PADFCH'


def read(name):
    with (HERE/name).open(encoding='utf8',newline='') as f:
        yield from csv.DictReader(f)


def winner(s):
    values = s.replace('0','')
    return max(values, key=values.count) if values else '0'


def predict(s):
    """Independent check of every action using only the anonymous eight positions."""
    require(len(s)==8 and set(s)<=set('012345678'), 'bad pattern')
    keys = ''.join(dict.fromkeys(s.replace('0','')))
    require(keys == '12345678'[:len(keys)], 'noncanonical codes')
    x,y,u,v = s[:2],s[2:4],s[4:6],s[6:]
    exchange = winner(v+x)+winner(u+y)
    private = winner(x+y)+winner(u+v)
    request = x[0]=='0' or x[0]!=x[1]
    return {'pattern':s,'requested':str(int(request)),'P':private,'A':exchange,
            'D':exchange if request else private,'F':winner(x+v)+winner(u+y),
            'C':winner(v)+winner(u),'H':private[1]*2}


def student_p(t,df):
    """One-sided survival, integrating cos(theta) ** (df - 1) by reduction."""
    def area(x):
        a,b = x,sin(x)
        for m in range(2,df):
            a,b = b, (sin(x)*cos(x)**(m-1)+(m-1)*a)/m
        return a if df==1 else b
    return max(0,min(1,0.5-area(atan(t/sqrt(df)))/(2*area(pi/2))))


def compare(d,margin):
    n = len(d)
    se = stdev(d)/sqrt(n)
    lo,hi = 0,100
    for _ in range(60):
        mid = (lo+hi)/2
        if student_p(mid,n-1) > .025:
            lo = mid
        else:
            hi = mid
    mu = mean(d)
    outcome={'delta':round(mu,9),'positive':sum(v>0 for v in d),
             'negative':sum(v<0 for v in d),'equal':d.count(0)}
    if margin is not None:
        valid = n>=100 and se>0
        p = student_p((mu-margin)/se,n-1) if valid else None
        outcome.update(margin=margin,standardError=round(se,9),p=round(p,12) if valid else None,
                       ci95=[round(mu+s*hi*se,9) for s in (-1,1)] if valid else None,
                       passed=valid and p<.025)
    return outcome


def evaluate():
    roster=json.loads((HERE/'roster.json').read_bytes())['retained']
    require(len(roster)==len(set(roster))==125, 'frozen roster')
    decisions={}
    for row in read('choices.csv'):
        sig=row['pattern']
        require(sig not in decisions and row==predict(sig), 'vote policy mismatch')
        decisions[sig]=row
    pending={}
    sizes=Counter()
    for row in read('patterns.csv'):
        item,sig,k = int(row['item']),row['pattern'],int(row['count'])
        require((item,sig) not in pending and k>0 and sig in decisions,'duplicate or unknown pattern')
        pending[item,sig]=k
        sizes[item]+=k
    require(sizes==Counter({i:2500 for i in roster}) and set(decisions)=={s for _,s in pending}, 'wrong exposure')
    scores={i:Counter() for i in roster}
    seen=set()
    for row in read('truth.csv'):
        i,s,g,k = int(row['item']),row['pattern'],row['correct'],int(row['count'])
        require((i,s,g) not in seen and len(g)==1 and g!='0' and (g=='9' or g in s)
                and k>0 and pending.get((i,s),0)>=k, 'invalid truth partition')
        seen.add((i,s,g))
        pending[i,s]-=k
        acts=decisions[s]
        q=scores[i]
        q['requests']+=k*int(acts['requested'])
        for m in (0,1):
            prefix=str(m)
            head=s[4*m:4*m+2]
            agreed=head[0]!='0' and head[0]==head[1]
            q['invalid'+prefix]+=k*s[4*m:4*m+4].count('0')
            q['agreed'+prefix]+=k*agreed
            q['agreedWrong'+prefix]+=k*(agreed and head[0]!=g)
            q['agreedFixed'+prefix]+=k*(agreed and head[0]!=g and acts['A'][m]==g)
            q['agreedSpoiled'+prefix]+=k*(agreed and head[0]==g and acts['A'][m]!=g)
            for a in ARMS:
                q[a+prefix]+=k*(acts[a][m]==g)
                q['missing'+a+prefix]+=k*(acts[a][m]=='0')
                if a=='A':
                    continue
                diff = int(acts['A'][m]==g)-int(acts[a][m]==g)
                if diff:
                    key=('gain' if diff==1 else 'loss')+a+prefix
                    q[key]+=k
                    if agreed:
                        q['agreed'+key]+=k
    require(not any(pending.values()),'incomplete truth coverage')
    allcounts=Counter()
    for q in scores.values():
        allcounts.update(q)
    n=2500*len(roster)
    r=allcounts['requests']/n
    endpoints={}
    for a in ARMS:
        endpoints[a]={'correct':[allcounts[a+m] for m in '01'],
                      'missing':[allcounts['missing'+a+m] for m in '01'],
                      'accuracy':(allcounts[a+'0']+allcounts[a+'1'])/(2*n)}
        if a=='A':
            continue
        def paired(q):
            return sum(q['A'+m]-q[a+m] for m in '01')/5000
        d = [paired(q) for q in scores.values()]
        delta = compare(d,{'P':.01,'D':.005}.get(a))
        corrections=[]
        for m in '01':
            gains,losses=allcounts['gain'+a+m],allcounts['loss'+a+m]
            require(gains-losses==allcounts['A'+m]-allcounts[a+m], 'transition mismatch')
            corrections.append(dict(gain=gains,loss=losses,
              amongAgreements=[allcounts['agreedgain'+a+m],allcounts['agreedloss'+a+m]],
              utilityPer1000=round((gains-2*losses)*1000/n,6)))
        delta.update(transitions=corrections,
                     utilityPer1000=round(sum(v['gain']-2*v['loss'] for v in corrections)*500/n,6))
        endpoints[a]['exchangeMinusThis']=delta
    endpoints['R']={'expectedAccuracy':round(r*endpoints['A']['accuracy']+(1-r)*endpoints['P']['accuracy'],10)}
    first=[{key:allcounts[key+m] for key in ['invalid','agreed','agreedWrong','agreedFixed','agreedSpoiled']} for m in '01']
    report={'questions':len(roster),'opportunities':n,'receivers':['8B','70B'],'initial':first,
            'exchanges':{'P':0,'D':allcounts['requests'],'A':n,'F':n,'C':n,'R_expected':allcounts['requests']},
            'arms':endpoints,'jointPass':all(endpoints[a]['exchangeMinusThis']['passed'] for a in 'PD')}
    keys=sorted(set(chain.from_iterable(q.keys() for q in scores.values())))
    table='item,'+','.join(keys)+'\n'+''.join(str(i)+','+','.join(str(q[k]) for k in keys)+'\n' for i,q in scores.items())
    return report,table


if __name__=='__main__':
    report,table = evaluate()
    for name,value in [('summary.json',json.dumps(report,indent=2)+'\n'),('by-question.csv',table)]:
        if '--check' in sys.argv:
            require((HERE/name).read_text(encoding='utf8')==value, 'changed '+name)
        else:
            (HERE/name).write_text(value,encoding='utf8',newline='\n')
    print('Verified 125 question blocks, all paired decisions and transitions, joint gate',report['jointPass'])
