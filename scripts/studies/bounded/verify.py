"""Independent NumPy reconstruction of training receipts, anchors and projected forecasts."""
import csv
import sys
from pathlib import Path
import numpy as np
from audit import audit,matrices
from data import OUT,FREQ,NAMES,load,UNIT

def source(inputs,name,part,ids):
    path = inputs/part/(name+'-'+part.lower()+'.csv')
    with path.open(encoding='utf-8-sig',newline='') as stream:
        return {r[0]:np.asarray([v for v in r[1:] if v.strip()],dtype=np.longdouble)
                for r in csv.reader(stream) if r[0] in ids}


def scores(y,candidates):
    denominator = np.abs(y[:,None,:])+np.abs(candidates)
    errors = np.divide(np.abs(y[:,None,:]-candidates),denominator,
                       out=np.zeros_like(denominator),where=denominator!=0)
    return errors.mean(axis=2)*200*UNIT


def verify_chunk(records,training,h,m,predictions,truth=None,answers=None):
    batch = len(records)
    sizes = np.array([len(training[r[0]]) for r in records])
    assert np.array_equal(sizes,[r[1] for r in records])
    row = np.arange(batch)[:,None]
    data = np.zeros((batch,sizes.max()),dtype=np.longdouble)
    for j,r in enumerate(records):
        data[j,:sizes[j]] = training[r[0]]
    lead = np.arange(h)[None,:]
    def windows(t):
        return data[row,t[:,None]+lead]
    def models(t):
        end = data[row,t[:,None]-1]
        last = end+np.zeros((1,h))
        seasonal = data[row,t[:,None]-m+lead%m]
        mean = sum(data[row,t[:,None]-k] for k in range(1,7)) if t.min()>=6 else None
        if mean is None:
            mask = np.arange(1,7)[None,:]<=t[:,None]
            mean = (data[row,t[:,None]-np.arange(1,7)]*mask).sum(axis=1,keepdims=True)
        avg = mean/np.minimum(6,t)[:,None]+np.zeros((1,h))
        w = np.minimum(2*h,t-1)[:,None]
        trend = end+(end-data[row,t[:,None]-1-w])/w*np.minimum(lead+1,h/2)
        raw = np.stack([last,seasonal,avg,trend],axis=1)
        center = raw.mean(axis=1,keepdims=True)
        return np.concatenate((center,(3*raw+center)/4),axis=1),raw
    def check_features(t,raw,stored):
        length = np.minimum(3*h+2*m,t)
        idx = np.arange(3*h+2*m)
        mask = idx<length[:,None]
        values = np.where(mask,data[row,np.maximum(0,t[:,None]-1-idx)],0)
        def lag(k):
            dx = np.abs(values[:,k:]-values[:,:-k])
            return (dx*mask[:,k:]).sum(axis=1)/(length-k)
        d = lag(1)
        def q(v,s=d):
            z = np.abs(v)+s
            return np.divide(v,z,out=np.zeros_like(z),where=z!=0)*10_000
        level = values[:,0]
        first = values[np.arange(batch),length-1]
        f = np.stack([q(d,np.abs(values).sum(axis=1)/length),
                      q(level-first,d*(length-1)),q(lag(m)),q(level-values.sum(axis=1)/length),
                      q(np.ptp(raw,axis=1).mean(axis=1)),q(raw[:,1].mean(axis=1)-level)],axis=1)
        assert np.max(np.abs(f-stored))<.501
    def check_anchor(t,stored):
        a = np.minimum(h,(t-h-max(4,2*m))/3)
        totals = np.zeros((batch,5),dtype=np.longdouble)
        for j in range(4):
            cut = t-h-np.floor(j*a+1e-9).astype(int)
            assert (cut>=max(4,2*m)).all() and (cut+h<=t).all()
            totals += scores(windows(cut),models(cut)[0])
        assert np.max(np.abs(totals-stored))<2.001
        best = np.argmin(stored,axis=1)
        return np.where(stored[:,0]-np.min(stored,axis=1)>400_000,best,0)
    def project(raw,p):
        base = raw[np.arange(batch),p,:][:,None,:]
        left,right = base*39/41,base*41/39
        return np.clip(raw,np.minimum(left,right),np.maximum(left,right))
    for j in range(4):
        receipts = [r[5][j] for r in records]
        a = np.minimum(h,(sizes-2*h-max(4,2*m)-3)/3)
        t = sizes-h-np.floor(j*a+1e-9).astype(int)
        assert np.array_equal(t,[c[0] for c in receipts])
        actions = check_anchor(t,np.array([c[4] for c in receipts]))
        assert np.array_equal(actions,[c[1] for c in receipts])
        rows,raw = models(t)
        check_features(t,raw,np.array([c[2] for c in receipts]))
        cost = scores(windows(t),project(rows,actions))
        gain = cost[np.arange(batch),actions,None]-cost
        assert np.max(np.abs(gain-[c[3] for c in receipts]))<1.001
    p = check_anchor(sizes,np.array([r[4] for r in records]))
    assert np.array_equal(p,[r[2] for r in records])
    base,raw = models(sizes)
    check_features(sizes,raw,np.array([r[3] for r in records]))
    bounded = project(base,p)
    for j,r in enumerate(records):
        key,den,original,limited,_ = next(predictions)
        assert key==r[0]
        assert np.allclose(base[j],np.asarray(original,dtype=np.longdouble)/np.longdouble(den),atol=1e-9,rtol=1e-12)
        assert np.allclose(bounded[j],np.asarray(limited,dtype=np.longdouble)/np.longdouble(den*1599),atol=1e-9,rtol=1e-12)
    if answers is not None:
        outcomes = np.stack([truth[r[0]] for r in records])
        actual = scores(outcomes,np.concatenate([base,bounded],axis=1))
        expected = np.array([next(answers)[:10] for _ in records])
        assert np.max(np.abs(expected-actual))<.501


def verify(inputs,root,grade):
    panels,_ = audit(root)
    stream = matrices(root,panels)
    if grade:
        assert load(root/'public-lock.json')==load(OUT/'lock.json')
        from grade import read_scores
        answers = iter(read_scores())
    for name in NAMES:
        rows = [r for f,_,group in panels if f==name for r in group]
        ids = {r[0] for r in rows}
        training = source(inputs,name,'Train',ids)
        truth = source(inputs,name,'Test',ids) if grade else None
        for i in range(0,len(rows),256):
            verify_chunk(rows[i:i+256],training,*FREQ[name],stream,truth,answers if grade else None)
        print(name,len(rows),'training anchor paths checked. Outcome check:',grade,flush=True)
    assert next(stream,None) is None
    if grade:
        assert next(answers,None) is None


if __name__=='__main__':
    verify(Path(sys.argv[1]),Path(sys.argv[2]),'--scores' in sys.argv)
