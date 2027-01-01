"""Independent NumPy replay. Uses no official targets or TypeScript policy code."""
from hashlib import sha256
import json
from pathlib import Path
import sys
import numpy as np
from archive import check, check_lock, inputs


def verify(root):
    check_lock(root)
    models = []
    for is_low, table in inputs(root):
        off = 0 if is_low else 1
        x = np.array([r[off+10:off+20] for r in table],dtype=np.longdouble)
        models.append(np.floor(.5+1e6*x/x.sum(axis=1,keepdims=True)).astype('int64'))
    probs = np.stack(models)
    check(np.array_equal(probs,json.loads((root/'reports.json').read_bytes())), 'quantization')
    truth_free = np.load(root/'cifar10h-counts.npy',allow_pickle=False)
    check(np.array_equal(truth_free,json.loads((root/'panels.json').read_bytes())), 'panel conversion')
    order = sorted(range(10000),key=lambda i:sha256(f'aen92/position/{i}'.encode()).digest())
    requests = json.loads((root/'requests.json').read_bytes())
    outputs = json.loads((root/'decisions.json').read_bytes())
    check(len(requests)==len(outputs)==400,'block count')
    for pos,(req,out) in enumerate(zip(requests,outputs)):
        m,b = divmod(pos,100)
        ids = order[100*b:100*b+100]
        check(req[:3]==[m,b,ids] and out[:2]==[m,b],'identity')
        all_scores = probs[:,ids,:]
        local,full = all_scores[m],all_scores.sum(axis=0)
        peer = full-local
        c,p,f = [np.argmax(v,axis=1) for v in (local,peer,full)]
        peer_picks = np.delete(all_scores,m,axis=0).argmax(axis=2)
        eligible = ((peer_picks==p).sum(axis=0)>(peer_picks==c).sum(axis=0))
        idx = np.arange(100)
        net = peer+3*local
        priority = net[idx,p]-net[idx,c]
        def narrow(v):
            a = np.sort(v,axis=1)
            return a[:,-2]-a[:,-1]
        def top(score,limit):
            return [int(i) for i in np.argsort(-score,kind='stable') if limit[i]][:5]
        any_row = np.ones(100,dtype=bool)
        d,q,l,a = top(priority,eligible),top(narrow(local),eligible),top(narrow(local),any_row),top(narrow(full),any_row)
        check(req[3]==[[ids[i] for i in col] for col in (d,q,l,a)],'schedule')
        rows = []
        for i,t in enumerate(ids):
            def take(review,initial,restricted=False):
                if i not in review:
                    return initial
                votes=truth_free[t]
                majority=int(votes.argmax())
                if votes[majority] <= votes.sum()//2:
                    return initial
                if restricted and majority not in (c[i],p[i]):
                    return None
                return majority
            rows.append([t,int(eligible[i]),p[i],c[i],p[i] if i in d else c[i],take(l,c[i]),
                         take(q,c[i],True),f[i],take(d,c[i]),take(a,f[i]),take(d,c[i],True)])
        check(rows==out[2],f'candidate or verdict mismatch at {m}/{b}')
    print('Independent replay matches all schedules and 320000 decisions')


if __name__=='__main__':
    verify(Path(sys.argv[1]))
