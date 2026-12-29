"""Tight limits with one unknown label shared by all decisions on a query."""
import gzip
import json
from panel import HERE, hashof, seal

WIDTH=125
STATES=[(h,c,6 if h==c else 1) for h in range(3) for c in range(3)]


def analyzable():
    meta=json.loads((HERE/'inputs.json').read_bytes())
    return {k:v for k,v in meta['sources'].items() if 'ids' in v}


def columns():
    data=gzip.decompress((HERE/'pred.gz').read_bytes())
    pos=0
    for name,meta in analyzable().items():
        n=meta['unique']
        block=memoryview(data)[pos:pos+4*n*WIDTH]
        assert len(block)==4*n*WIDTH and max(block)<len(meta['labels'])
        yield name,meta,block
        pos+=len(block)
    assert pos==len(data)


def endpoints(block,n,classes):
    low=high=flips=0
    for j in range(n):
        contribution=[0]*classes
        fixed=0
        for a in range(4):
            base=(a*n+j)*WIDTH
            p=block[base]
            for h,c,w in STATES:
                g=block[base+17+12*(3*c+h)]
                k=block[base+2+c]
                if g==k:
                    continue
                flips+=w
                diff=int(g!=p)-int(k!=p)
                fixed-=10*w*diff
                contribution[g]+=1000*w
                contribution[k]-=1000*w
                contribution[p]-=500*w*diff
        low+=fixed+min(contribution)
        high+=fixed+max(contribution)
    assert low<=high
    return dict(low=low,high=high,flips=flips,scale=96*n)


def main():
    msg=gzip.decompress((HERE/'messages.gz').read_bytes())
    assert hashof(msg)==json.loads((HERE/'exchange.json').read_bytes())['readback']
    bounds={name:endpoints(block,spec['unique'],len(spec['labels']))
            for name,spec,block in columns()}
    seal('limits.json',bounds,'--freeze')
    lock={name:hashof((HERE/name).read_bytes()) for name in
          ('inputs.json','exchange.json','pred.gz','messages.gz','routes.json','limits.json')}
    seal('lock.json',lock,'--freeze')
    print('Could exceed +10:',sum(b['high']>10*b['scale'] for b in bounds.values()),'of',len(bounds))
    print('Mean endpoints and answer change fraction',
          [sum(b[k]/b['scale'] for b in bounds.values())/len(bounds) for k in ('low','high','flips')])


if __name__=='__main__':
    main()
