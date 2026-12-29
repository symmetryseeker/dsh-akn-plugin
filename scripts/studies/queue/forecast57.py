"""Freeze all arms from the same unlabeled queue and isolated AEN readback."""
import json
import numpy as np
from ledger57 import WORK,N,Q,WIDTH,COL,read,check,sha
from rank import Batch,apply,choose,snapshots,distances,decide,NOW,compact


def prepared(name,spec):
    for key,shape in [('x',(N,120,-1)),('y',(N,120)),('q',(N,Q,-1))]:
        raw=(WORK/(name+'.'+key)).read_bytes()
        assert sha(raw)==spec['hashes'][key]
        yield np.frombuffer(raw,dtype='u1' if key=='y' else '<i2').reshape(shape).astype('i8')


def check_claims(x,y,packet):
    # Python cross-check of the JavaScript senders before exposing a delayed view.
    for s in range(3):
        i=(s+1)*30
        train=x[i:i+12]
        q=x[i+12:i+30]
        cost=-(q@train.T) if s==2 else distances(q,train,s==1)
        assert np.array_equal(y[i+cost.argmin(axis=1)],packet[s,:,0])
        assert np.array_equal(y[i+12:i+30],packet[s,:,1])


def run(x,y,q,packet,a):
    b=Batch(x,y[:12],q,a)
    local=b.local()
    target=packet[:,6:,1].ravel().tolist()
    table=np.empty((Q,WIDTH),dtype='u1')
    table[:,0]=decide(a,b.first,b.seed_y)
    own=distances(q,x[12:30])
    idx=own.argsort(axis=1,kind='stable')[:,:6]
    metric=distances(q,x[12:30],True) if a==3 else own
    table[:,1]=decide(a,np.column_stack((b.first,np.take_along_axis(metric,idx,axis=1))),
                      np.column_stack((b.seed_y,y[12+idx])))
    table[:,2]=b.predict(packet[:,:,1].ravel())
    # V counts only neighbors that actually enter the classifier.
    slots=np.column_stack((np.full_like(b.first,-1),b.near))
    active=np.take_along_axis(slots,b.voters,axis=1)
    votes=np.bincount(active[active>=0],minlength=54)[NOW].tolist()
    choices=[]
    for c,view in enumerate(snapshots(packet)):
        table[:,COL['K']+c]=b.predict(view)
        impact=b.influence(view,local)
        ranks=dict(I=impact,B=b.hits,V=votes,D=[0]*36)
        requests={}
        for arm,scores in ranks.items():
            ids=choose(view[NOW],local,scores,target.__getitem__)
            table[:,COL[arm]+c]=b.predict(apply(view,ids,target))
            requests[arm]=ids
        choices.append(dict(impact=impact,requests=requests))
    return table.tobytes(),dict(local=local.tolist(),hits=b.hits,votes=votes,choices=choices)


def main():
    raw=read('messages.gz')
    assert sha(raw)==read('exchange.json')['readback']
    messages=json.loads(raw)
    table=bytearray()
    plans={}
    for name,spec in read('inputs.json')['meta'].items():
        x,y,q=prepared(name,spec)
        plans[name]=[]
        for i in range(N):
            packet=np.array(messages[name][i])
            check_claims(x[i],y[i],packet)
            group=[]
            for a in range(4):
                block,record=run(x[i],y[i,:30],q[i],packet,a)
                table.extend(block)
                group.append(record)
            plans[name].append(group)
    check('plans.gz',compact(plans),'--freeze')
    check('pred.gz',bytes(table),'--freeze')
    print('Matched',len(table),'predictions without accessing evaluation labels')


if __name__=='__main__':
    main()
