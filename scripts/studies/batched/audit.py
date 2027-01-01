"""Rebuild every request and reply from public probabilities, no JS or test labels."""
from collections import defaultdict
from hashlib import sha256
from math import comb
from fractions import Fraction
from pathlib import Path
from statistics import mean,median
import json,struct,sys
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'progressive'))
from replay import choose,encode,wire

MODES=('full','serial','separate','pipeline')
read=lambda f:json.loads((HERE/f).read_bytes())
WINDOW=64


def packet(scope,seq,slot,payload):
    return struct.pack('>BI32sIB',0,len(payload)+37,scope,seq,slot)+payload


def reconstruct(name,digest,i,order,mode,steps,rows):
    scope=sha256(f'AEN84/{name}/{digest}/{i}/{order[0]}/{order[1]}/{mode}/{WINDOW}'.encode()).digest()
    events=defaultdict(lambda:defaultdict(dict))
    expected=0
    for j,trace in enumerate(steps):
        block,pos=divmod(j,WINDOW)
        size,path=trace
        expected+=size-len(path)
        for action in path:
            peer,op=divmod(action,3)
            wave=(block*4 if mode=='separate' else block)+peer+2*(op==2)
            data=encode(rows[j][order[peer]],op)
            events[wave,peer][block,op][pos]=data
    sent=returned=payload=groups=fragments=0
    transcript=sha256()
    for (wave,peer),jobs in sorted(events.items()):
        req,reply=bytearray(),bytearray()
        for (block,op),positions in sorted(jobs.items()):
            width=min(WINDOW,len(rows)-block*WINDOW)
            mask=sum(2**p for p in positions)
            req.extend(struct.pack('>HB',block,op))
            req.extend(mask.to_bytes((width+7)//8,'little'))
            for pos,b in sorted(positions.items()):
                reply.extend(b)
                fragments+=1
            groups+=1
        request=packet(scope,wave,peer,req)
        response=packet(scope,wave,peer+128,reply)
        transcript.update(request)
        transcript.update(response)
        sent+=len(request)
        returned+=len(response)
        payload+=len(reply)
    assert payload==expected and payload+42*len(events)==returned
    actual=dict(requests=len(events),requestBytes=sent,replyBytes=returned,fragments=fragments,
                waves=len(set(j[0] for j in events)),wire=transcript.hexdigest())
    return actual,dict(bytes=sent+returned,requests=len(events),masks=groups,payload=payload,
                       mask_bytes=sent-42*len(events),fragments=fragments,waves=actual['waves'],
                       isolated=payload+88*fragments)


def inspect(t,record):
    name=t['name']
    path='panels/'+name+'.json'
    digest=sha256((HERE/path).read_text(encoding='utf8').encode()).hexdigest()
    assert digest==record['hash'] and len(record['receivers'])==3
    panel=read(path)
    rows=panel['messages']
    assert len(rows)==t['counts'][2]
    out={m:defaultdict(int) for m in MODES}
    for i,r in enumerate(record['receivers']):
        order=sorted([z for z in range(3) if z!=i],key=panel['risk'].__getitem__)
        assert r['other']==order
        assert r['oracle']==[choose(row[i],row[order[0]],row[order[1]]) for row in rows]
        traces=[wire(row[i],order,row,sha256()) for row in rows]
        for m,k in zip(MODES,[0,1,2,2]):
            actual,cost=reconstruct(name,digest,i,order,m,[z[k] for z in traces],rows)
            assert actual==r['modes'][m],(name,i,m,actual,r['modes'][m])
            for key,val in cost.items():
                out[m][key]+=val
    a,b=out['separate'],out['pipeline']
    assert a['bytes']-b['bytes']==84*(a['requests']-b['requests'])>=0
    assert all(a[key]==b[key] for key in ('fragments','masks','payload','mask_bytes'))
    return dict(n=3*len(rows),cost=out)


def describe(d):
    values=sorted(d.values())
    assert len(values)==16
    wins=sum(v>Fraction(1,10) for v in values)
    return dict(mean=float(mean(values)),median=float(median(values)),interval=[float(values[3]),float(values[12])],
                over=wins,loss=sum(v<0 for v in values),worst=float(min(values)),
                sign_tail=sum(comb(16,k) for k in range(wins,17))/65536)


def summarize(tasks,records):
    data={t['name']:inspect(t,records[t['name']]) for t in tasks}
    families={}
    for name,row in data.items():
        c=row['cost']
        def diff(a,b,field='bytes',extra=0):
            def charge(m):
                return c[m][field]+extra*c[m]['requests']
            return 1-Fraction(charge(a),charge(b))
        families[name]=dict(primary=diff('pipeline','serial'),overhead=diff('pipeline','serial',extra=18),
            coalesce=diff('pipeline','separate'),separate=diff('separate','serial'),
            full=diff('pipeline','full'),isolated=diff('pipeline','serial','isolated'),
            payload=diff('pipeline','serial','payload'))
    effects={k:describe({n:d[k] for n,d in families.items()}) for k in next(iter(families.values()))}
    means={m:{k:mean(v['cost'][m][k]/v['n'] for v in data.values()) for k in
              ('bytes','requests','masks','fragments','payload','mask_bytes')} for m in MODES}
    totals={m:{k:sum(v['cost'][m][k] for v in data.values()) for k in next(iter(data.values()))['cost'][m]} for m in MODES}
    primary=effects['primary']['over']>=13
    assert sum(v['n'] for v in data.values())==12951
    return dict(data=data,totals=totals,means=means,effects=effects,passed=primary,
                families={k:{a:float(b)for a,b in v.items()}for k,v in families.items()})


if __name__=='__main__':
    assert __debug__ and sys.argv[1] in ('--check','--write')
    meta=read('inputs.json')
    for f,pin in meta['files'].items():
        assert sha256((HERE/f).read_text(encoding='utf8').encode()).hexdigest()==pin
    result=summarize(meta['tasks'],read('frames.json'))
    blob=json.dumps(result,sort_keys=True,indent=2)+'\n'
    out=HERE/'summary.json'
    if sys.argv[1]=='--write':
        with out.open('x',encoding='utf8',newline='\n') as f:
            f.write(blob)
    assert out.read_text(encoding='utf8')==blob
    print('Verified transport, primary screen',result['passed'],result['effects']['primary'])
