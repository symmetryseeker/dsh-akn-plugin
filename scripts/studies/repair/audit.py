"""Reconstruct all policy paths from public projected states and paired cards."""
from dataset import HERE, locked, SCOPE

NODES = range(4)


def features(row):
    return row[4:10]+row[12:18]


def memory(history,r,private):
    steps = [[] for _ in range(6)]
    for rank,h in enumerate(history):
        seen = set()
        for group in h['cards']:
            assert len(group)==4
            step, = {entry['step'] for entry in group}
            assert step not in seen and 0<=step<6
            seen.add(step)
            for i,c in enumerate(group):
                assert c['source']==i and c['rank']==rank and c['task']==h['name'] and c['scope']==SCOPE
                assert len(c['features'])==12 and min(c['actual'])>0
            c = group[r if private else (rank+r)%4]
            base,x,y = c['actual']
            steps[step].append((rank,c['source'],c['features'],(2_000_000*(x-y)+base)//(2*base)))
    return steps


def choose(arm, tree, evidence, receiver):
    i = 1
    checks = reads = peers = 0
    path = ''
    visited = [1]
    for step in range(3 if arm=='G' else 6):
        count = (len(tree[i])-2)//8
        if not count:
            break
        k = 0
        if count==2 and arm=='G':
            k = int(tree[2*i+1][0]<tree[2*i][0])
            checks += 1
        elif count==2 and arm in 'DPF':
            cards = evidence[step]
            if arm!='F':
                state = features(tree[i])
                def order(c):
                    return sum(abs(v-w) for v,w in zip(c[2],state,strict=True)),c[0]
                cards = sorted(cards,key=order)[:12]
            reads += len(cards)
            peers += sum(c[1]!=receiver for c in cards)
            k = int(sum(c[3] for c in cards)>0)
        i = 2*i+k
        visited.append(i)
        path += str(k)
        checks += 1
    assert checks<=6
    return dict(path=path,best=min(visited,key=lambda j:tree[j][0]),checks=checks,reads=reads,peers=peers)


def audit():
    history,forest,choices = [locked(HERE,k) for k in ['calibration','forest','choices']]
    assert len(history)==82 and len(forest)==len(choices)==160
    assert len(set(h['name'] for h in history+forest))==242
    assert {h['name'] for h in forest}=={f'{s}/{s}{i:02}.txt' for s in ['dmu','ta'] for i in range(1,81)}
    for r in NODES:
        private,mixed = memory(history,r,True),memory(history,r,False)
        assert [len(t) for t in private]==[len(t) for t in mixed]
        for h,paths in zip(forest,choices):
            assert len(h['trees'])==len(paths)==4
            tree = h['trees'][r]
            assert len(tree)==128 and tree[0] is None and tree[1][1]==0
            for i,v in enumerate(tree[1:],1):
                if v is None:
                    continue
                assert len(v) in (2,10,18) and v[0]>0 and v[1] in (0,1)
                if i>1:
                    assert tree[i//2] and len(tree[i//2])>=10+8*(i%2)
                if i<64:
                    assert (tree[2*i] is not None)==(len(v)>=10)
                    assert (tree[2*i+1] is not None)==(len(v)==18)
                else:
                    assert len(v)==2
            assert paths[r]==[choose(a,tree,private if a=='P' else mixed,r) for a in 'DPFAG']
    return history,forest,choices


if __name__=='__main__':
    audit()
    print('Verified matched intake, provenance and 3,200 repair paths')
