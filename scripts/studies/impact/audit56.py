"""Truth-free influence: requests, corrected labels, vote changes and attainable intervals."""
from data56 import HERE,N,Q,sha,seal
import gzip
import json

WIDTH=21
ARMS='IDBRKTXF'
UNIT=Q*4*3
KEYS=['inputs.json','exchange.json','messages.gz','plans.gz','diagnostic.gz','pred.gz','votes.gz']


def read(name):
    return gzip.decompress((HERE/name).read_bytes())


def blocks():
    table=read('pred.gz')
    votes=read('votes.gz')
    cursor=0
    for name,spec in json.loads((HERE/'inputs.json').read_bytes())['meta'].items():
        size=len(spec['vocabulary'])
        for i in range(N):
            b=table[WIDTH*cursor:WIDTH*(cursor+Q*4)]
            v=votes[cursor*3:cursor*3+UNIT]
            assert len(b)==WIDTH*4*Q and max(b)<size and len(v)==UNIT
            yield name,i,b,v,size
            cursor+=Q*4
    assert cursor*WIDTH==len(table) and cursor*3==len(votes)


def analyze(block,votes,size):
    mass=[0,0,0]
    changed=[0,0,0]
    low=high=0
    for j in range(Q):
        fixed=0
        coeff=[0]*size
        for a in range(4):
            b=(a*Q+j)*WIDTH
            p=block[b]
            for c in range(3):
                diff=votes[3*(a*Q+j)+c]
                assert diff<=(1,5,7,1)[a]
                u=min(2,diff)
                mass[u]+=1
                z,r=block[b+15+c],block[b+6+c]
                if z!=r:
                    assert u>0
                    changed[u]+=1
                    d=int(z!=p)-int(r!=p)
                    coeff[z]+=1000
                    coeff[r]-=1000
                    coeff[p]-=500*d
                    fixed-=10*d
        high+=fixed+max(coeff)
        low+=fixed+min(coeff)
    assert sum(mass)==UNIT and changed[0]==0
    return dict(low=low,high=high,mass=mass,changed=changed)


def checks(packet,plan,extra):
    fixed=dict.fromkeys('IDBRX',0)
    simulations=0
    for a,record in enumerate(plan):
        for c,choice in enumerate(record['choices']):
            def wrong(j):
                guess,label=packet[j//12][6+j%12]
                return int(j//12==c and guess!=label)
            def offered(j):
                return packet[j//12][6+j%12][int(j//12!=c)]
            simulations+=sum(v!=offered(j) for j,v in enumerate(record['local']))
            for k,ids in {**choice['requests'],'X':extra[a][c]['chosen']}.items():
                assert len(ids)==len(set(ids))==6 and min(ids)>=0 and max(ids)<36
                assert [j//12 for j in ids[:3]]==[0,1,2]
                fixed[k]+=sum(wrong(j) for j in ids)
    assert fixed['I']>=fixed['R']
    return dict(fixed=fixed,simulations=simulations)


def main():
    result={}
    assert sha(read('messages.gz'))==json.loads((HERE/'exchange.json').read_bytes())['readback']
    packets,plans,diag=[json.loads(read(k+'.gz')) for k in ('messages','plans','diagnostic')]
    for name,i,b,v,size in blocks():
        counts=checks(packets[name][i],plans[name][i],diag[name][i])
        result.setdefault(name,[]).append({**analyze(b,v,size),**counts})
    seal('limits.json',result,'--freeze')
    seal('lock.json',{k:sha((HERE/k).read_bytes()) for k in KEYS+['limits.json']},'--freeze')
    for name,rows in result.items():
        print(name,'could exceed +10',sum(r['high']>10*UNIT for r in rows),
              'of',N,'flip rate',sum(sum(r['changed']) for r in rows)/(N*UNIT))


if __name__=='__main__':
    main()
