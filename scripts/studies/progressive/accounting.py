"""Post-score accounting identities for the registered wire and routing contrasts."""
from fractions import Fraction
from math import comb
from statistics import mean
import sys
from replay import read,groups,save,PANEL,check_pins


def inspect(t,record,ys):
    size=t['classes']
    width=lambda mass,k:((comb(mass+k-1,k-1)-1).bit_length()+7)//8
    length=[width(4096,size),width(16,size+1),size-1]
    service=[0,0,0]
    requests=[0,0,0]
    harmful=beneficial=positive=negative=0
    n=0
    for c in record['cases']:
        for row,y in zip(c['rows'],ys,strict=True):
            n+=1
            actions=row[3]
            o,a,b=actions[0],actions[5],actions[2]
            if a!=b:
                beneficial+=int(a==y)
                harmful+=int(b==y)
                positive+=(1500 if o==y else 1000)*int(a==y)
                negative+=(1500 if o==y else 1000)*int(b==y)
            for j,(amount,path) in enumerate(row[4]):
                assert amount==sum(1+length[i%3] for i in path)
                service[j]+=amount
                requests[j]+=len(path)
    diff=service[1]-service[2]
    extra=requests[2]-requests[1]
    assert extra>=0
    return dict(n=n,bytes=service,requests=requests,saved=diff,extra=extra,
                corrected=beneficial,regressed=harmful,credit=positive,debit=negative)


def ratio(x,y):
    return None if y==0 else round(float(x/y),6)


def main():
    check_pins()
    summary=read('summary.json')
    tasks=read('../channels/inputs.json')['datasets']
    routes=read('routes.json')['results']
    details={t['name']:inspect(t,routes[t['name']],read(PANEL+t['name']+'.json')['admission']) for t in tasks}
    def rates(field):
        return groups(tasks,{k:Fraction(v[field],v['n']) for k,v in details.items()})
    credit,debit=rates('credit'),rates('debit')
    saved,extra=rates('saved'),rates('extra')
    for k in saved:
        assert abs(float(credit[k]-debit[k])-summary['utility']['DT'][k])<1e-8
        assert abs(float(saved[k])-summary['wire']['bytes_saved'][k])<1e-8
        assert abs(float(extra[k])-summary['wire']['extra_requests'][k])<1e-8
    savings=groups(tasks,{k:Fraction(v['saved'],v['bytes'][1]) for k,v in details.items()})
    assert abs(float(mean(savings.values()))-summary['primary']['mean'])<1e-10
    return dict(details=details,break_even={k:ratio(saved[k],extra[k]) for k in saved},
                average_break_even=ratio(mean(saved.values()),mean(extra.values())),
                credit=float(mean(credit.values())),debit=float(mean(debit.values())),
                totals={k:sum(d[k] for d in details.values()) for k in
                        ['n','saved','extra','corrected','regressed','credit','debit']})


if __name__=='__main__':
    assert __debug__ and sys.argv[1] in ('--write','--check')
    result=main()
    save('accounting.json',result,sys.argv[1]=='--write')
    print(result['average_break_even'],result['break_even'],result['totals'],result['credit'],result['debit'])
