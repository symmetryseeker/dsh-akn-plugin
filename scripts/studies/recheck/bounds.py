"""Shared-label limits for D-R and actual verification counts, without TEST labels."""
import gzip
import json
from panel import HERE,N,Q,sha,seal

ARMS='DRBHKTF'
WIDTH=24
WEIGHT=4*24*Q
STATES=[(h,c,6 if h==c else 1) for h in range(3) for c in range(3)]


def unpack(name):
    return gzip.decompress((HERE/name).read_bytes())


def blocks():
    table=unpack('pred.gz')
    meta=json.loads((HERE/'inputs.json').read_bytes())['meta']
    offset=0
    for name,item in meta.items():
        width=4*Q*WIDTH
        for i in range(N):
            data=memoryview(table)[offset:offset+width]
            assert len(data)==width and max(data)<len(item['vocabulary'])
            yield name,i,data,len(item['vocabulary'])
            offset+=width
    assert offset==len(table)


def interval(data,classes):
    low=high=flips=0
    for j in range(Q):
        constant=0
        coefficients=[0]*classes
        for a in range(4):
            b=(a*Q+j)*WIDTH
            p=data[b]
            for c in range(3):
                d,r=data[b+12+c],data[b+9+c]
                flips+=8*(d!=r)
                delta=int(d!=p)-int(r!=p)
                constant-=80*delta
                coefficients[d]+=8000
                coefficients[r]-=8000
                coefficients[p]-=4000*delta
        low+=constant+min(coefficients)
        high+=constant+max(coefficients)
    return dict(low=low,high=high,flips=flips)


def audits(packet,records):
    fixed=dict.fromkeys('DRBH',0)
    triggers=0
    for a in range(4):
        for c in range(3):
            plan=records[a]['requests'][c]
            def error(j):
                guess,label=packet[j//12][6+j%12]
                return int(j//12==c and guess!=label)
            assert plan['D'][:3]==plan['R'][:3]
            found=sum(error(j) for j in plan['D'][:3])
            assert 0<=found<=1
            triggers+=found
            assert (plan['D']!=plan['R'])==bool(found)
            for h in range(3):
                for k in fixed:
                    rows=plan[k][h] if k=='H' else plan[k]
                    assert len(set(rows))==len(rows)==6 and min(rows)>=0 and max(rows)<36
                    fixed[k]+=(6 if c==h else 1)*sum(error(j) for j in rows)
    assert fixed['D']>=fixed['R']
    return dict(fixed=fixed,triggers=triggers)


def main():
    packets=unpack('messages.gz')
    assert sha(packets)==json.loads((HERE/'exchange.json').read_bytes())['readback']
    messages=json.loads(packets)
    requests=json.loads(unpack('requests.gz'))
    out={}
    for name,i,b,classes in blocks():
        info=audits(messages[name][i],requests[name][i])
        out.setdefault(name,[]).append({**interval(b,classes),**info})
    for name,rows in out.items():
        print(name,'possible',sum(r['high']>10*WEIGHT for r in rows),'of',N,
              'mean upper',sum(r['high'] for r in rows)/(N*WEIGHT),
              'changed',sum(r['flips'] for r in rows)/(N*WEIGHT))
    seal('limits.json',out,'--freeze')
    lock={k:sha((HERE/k).read_bytes()) for k in
          ('inputs.json','exchange.json','pred.gz','messages.gz','requests.gz','limits.json')}
    seal('lock.json',lock,'--freeze')


if __name__=='__main__':
    main()
