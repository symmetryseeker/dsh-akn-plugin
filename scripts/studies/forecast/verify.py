"""Optional independent long-double check of every holdout, feature and forecast."""
import csv
import json
import sys
from pathlib import Path
import numpy as np
from audit import audit
from common import FREQ, HERE, load


def independent(prefix,h,m):
    series = prefix[-(3*h+2*m):]
    end = series[-1]
    delta = np.abs(np.diff(series)).mean()
    steps = np.arange(1,h+1,dtype=np.longdouble)
    look = min(2*h,len(prefix)-1)
    predictions = np.vstack((np.full(h,end),np.resize(prefix[-m:],h),
                             np.full(h,prefix[-6:].mean()),
                             end+(end-prefix[-1-look])*np.minimum(steps,h/2)/look))
    center = predictions.mean(axis=0)
    forecasts = np.vstack([center,(center+3*predictions)/4,predictions[0]])
    def q(value,size=delta):
        return 10_000*value/(abs(value)+size) if abs(value)+size else 0
    vector = [q(delta,np.abs(series).mean()),q(end-series[0],delta*(len(series)-1)),
              q(np.abs(series[m:]-series[:-m]).mean()),q(end-series.mean()),
              q(np.ptp(predictions,axis=0).mean()),q(predictions[1].mean()-end)]
    return forecasts,np.array(vector)


def score(y,predictions):
    scale = np.abs(y)+np.abs(predictions)
    return np.divide(np.abs(predictions-y),scale,out=np.zeros_like(scale),where=scale!=0).mean(axis=1)*200e6


def selected(root,name,part,ids):
    with (root/part/(name+'-'+part.lower()+'.csv')).open(encoding='utf-8-sig',newline='') as f:
        return {row[0]:np.array([v for v in row[1:] if v.strip()],dtype=np.longdouble)
                for row in csv.reader(f) if row[0] in ids}


def verify(root,grade):
    panels,_ = audit(root)
    count = 0
    if grade:
        assert load(root/'public-lock.json')==load(HERE/'lock.json')
        actual = iter(load(HERE/'losses.json'))
    with (root/'predictions.ndjson').open() as stored:
        for name,(h,m) in FREQ.items():
            rows = [r for freq,_,panel in panels if freq==name for r in panel]
            ids = {r[0] for r in rows}
            inputs = selected(root,name,'Train',ids)
            if grade:
                labels = selected(root,name,'Test',ids)
            for key,n,f,history in rows:
                y = inputs[key]
                assert len(y)==n
                for j,(x,g) in enumerate(history):
                    cut = n-h-int(min(h,(n-h-max(4,2*m))/3)*j+1e-9)
                    forecasts,features = independent(y[:cut],h,m)
                    costs = score(y[cut:cut+h],forecasts)
                    assert np.max(np.abs(features-x))<.5001,(key,j,x,features)
                    assert np.max(np.abs(costs[0]-costs[1:5]-g))<1.0001,(key,j,g,costs)
                idx,den,published = json.loads(next(stored))
                forecasts,features = independent(y,h,m)
                assert idx==key and np.max(np.abs(features-f))<.5001,key
                assert np.allclose(np.asarray(published,dtype=np.longdouble)/np.longdouble(den),
                                   forecasts,rtol=1e-13,atol=1e-10),key
                if grade:
                    costs = score(labels[key],forecasts)
                    assert np.max(np.abs(costs-next(actual)))<.5001,(key,costs)
                count+=1
            print(name,count,flush=True)
        assert not stored.read()
        if grade:
            assert next(actual,None) is None
    print('Recomputed all descriptors, historical gains and forecasts. Test scores checked:',grade)


if __name__=='__main__':
    verify(Path(sys.argv[1]),'--scores' in sys.argv)
