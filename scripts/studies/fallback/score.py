"""Study 89. Check the frozen policy independently, then score using exact fractions."""
from collections import Counter, defaultdict
import csv
from fractions import Fraction
import json
from pathlib import Path
import sys

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from vote_replay import compare, require

ALL='D S C B R all none privateGate strongGate'.split()
ARMS={'balanced':ALL[:-1],'prior':[k for k in ALL if k not in ('S','privateGate')]}


def load(name):
    with (HERE/name).open(encoding='utf8',newline='') as f:
        yield from csv.DictReader(f)


def cell(r):
    return (r['cohort'],int(r['item']),r['proposer']),tuple(int(r[k]) for k in ('local','private','cross','strong'))


def read_blocks():
    blocks=defaultdict(dict)
    for row in load('counts.csv'):
        key,stats=cell(row)
        n=int(row['count'])
        require(stats not in blocks[key] and n>0,'counts collision')
        blocks[key][stats]=n
    policy={}
    for row in load('policy.csv'):
        key,stats=cell(row)
        require((key,stats) not in policy and int(row['count'])==blocks[key][stats],'bad policy key')
        policy[key,stats]=row
    grades=defaultdict(Counter)
    for row in load('grades.csv'):
        key,stats=cell(row)
        g,n=int(row['grade']),int(row['count'])
        require((key,stats) in policy and n>0 and g not in grades[key,stats],'bad partition key')
        require(g in ([0,1] if stats[0] else [-1]),'candidate identity changed')
        grades[key,stats][g]=n
    require(len(policy)==sum(len(g) for g in blocks.values())==len(grades),'missing strata')
    roster=json.loads((HERE.parent/'adjudication'/'roster.json').read_bytes())['retained']
    require({(i,m) for c,i,m in blocks if c=='balanced'}=={(i,m) for i in roster for m in ('8B','7B')},'roster')
    require(len(blocks)==275 and all(k[0]=='balanced' or (k[0]=='prior' and k[2]=='8B' and k[1] in roster)
                                     for k in blocks),'unexpected blocks')
    return blocks,policy,grades


def reconstruct(rows,history):
    quota=sum(n for (l,p,x,h),n in rows.items() if min(l,x)>=2)
    ranks={'C':lambda l,p,x,h:l+x,'B':lambda l,p,x,h:l,'R':lambda *k:0}
    if not history:
        ranks['S']=lambda l,p,x,h:(min(l,p),l+p)
    ret={}
    for s in rows:
        l,p,x,h=s
        r=dict(D=int(min(l,x)>=2),none=0,all=int(l>0))
        r['strongGate' if history else 'privateGate']=int(min(l,h if history else p)>=2)
        for arm,rank in ranks.items():
            if not l:
                r[arm]=0
                continue
            above=sum(n for t,n in rows.items() if t[0] and rank(*t)>rank(*s))
            tied=sum(n for t,n in rows.items() if t[0] and rank(*t)==rank(*s))
            r[arm]=Fraction(min(tied,max(0,quota-above)),tied)
        ret[s]=r
    return ret


def evaluate(blocks,policy,grades):
    result={}
    for key,rows in blocks.items():
        cohort,item,model=key
        if cohort=='balanced':
            require(sum(rows.values())==625,'wrong balanced exposure')
        table=reconstruct(rows,cohort=='prior')
        v=Counter()
        for s,n in rows.items():
            r=policy[key,s]
            g=grades[key,s]
            require(sum(g.values())==n,'incomplete grades')
            l,p,x,h=s
            reason='missing' if not l else 'local-split' if l==1 else 'unconfirmed' if x<2 else 'corroborated'
            require(r['reason']==reason,'reason')
            v['n']+=n
            v[reason]+=n
            for arm in ALL:
                if arm not in ARMS[cohort]:
                    require(r[arm]=='-','unavailable arm')
                    continue
                f=Fraction(r[arm])
                require(f==table[s][arm],'wrong allocation')
                v[arm+'OK']+=f*g[1]
                v[arm+'Wrong']+=f*g[0]
        for arm in ARMS[cohort]:
            ok,bad=v[arm+'OK'],v[arm+'Wrong']
            v[arm+'U']=ok-2*bad
            if arm in ('D','S','C','B','R'):
                require(ok+bad==v['corroborated'],'coverage mismatch')
        result[key]=v
    return result


def number(n):
    return round(float(n),9)


def metrics(rows,cohort):
    total=Counter()
    for row in rows:
        total.update(row)
    n=total['n']
    arms={}
    for arm in ARMS[cohort]:
        good,bad=total[arm+'OK'],total[arm+'Wrong']
        accepted=good+bad
        require(accepted.denominator==1,'quota not integral')
        arms[arm]=dict(correct=number(good),wrong=number(bad),unresolved=n-int(accepted),
                       coverage=number(accepted/n),risk=number(bad/accepted) if accepted else None,
                       utilityPer1000=number(1000*total[arm+'U']/n))
    return dict(n=n,noCandidate=total['missing'],noRequestWithCandidate=total['local-split'],
                reviewed=total['unconfirmed']+total['corroborated'],refused=total['unconfirmed'],arms=arms)


def main():
    blocks,policy,grades=read_blocks()
    scored=evaluate(blocks,policy,grades)
    old=[r for k,r in scored.items() if k[0]=='prior']
    history=metrics(old,'prior')
    require(history['n']==1830 and history['arms']['all']['correct']==285
            and history['arms']['all']['wrong']==1317 and history['noCandidate']==228,'prior results')
    data={(i,m):r for (c,i,m),r in scored.items() if c=='balanced'}
    balanced=metrics(data.values(),'balanced')
    directions={m:metrics([v for (_,a),v in data.items() if a==m],'balanced') for m in ('8B','7B')}
    questions=sorted({i for i,m in data})
    tests={}
    for arm in ARMS['balanced']:
        changes=[sum((data[i,m]['DU']-data[i,m][arm+'U']) for m in directions)/1250 for i in questions]
        tests[arm]=compare([float(d) for d in changes],{'none':.01,'S':.005}.get(arm))
    report=dict(questionCount=len(questions),priorItemCount=len(old),prior=history,balanced=balanced,
                byProposer=directions,DminusPerOpportunity=tests,
                jointPass=tests['none']['passed'] and tests['S']['passed'])
    columns=sorted({field for row in scored.values() for field in row})
    table='cohort,item,proposer,'+','.join(columns)+'\n'
    for k,v in sorted(scored.items()):
        table+=','.join([*map(str,k),*[str(v[col]) if col in v else '' for col in columns]])+'\n'
    for name,text in [('summary.json',json.dumps(report,indent=2)+'\n'),('by-block.csv',table)]:
        path=HERE/name
        if '--check' in sys.argv:
            require(path.read_text(encoding='utf8')==text,'changed '+name)
        else:
            path.write_text(text,encoding='utf8',newline='\n')
    print('Verified all strata, tie probabilities and matched coverage. Joint gate',report['jointPass'])


if __name__=='__main__':
    main()
