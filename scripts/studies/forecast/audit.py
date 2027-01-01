"""Centralized reconstruction without the client library, file order or score labels."""
from hashlib import sha256
from common import CAP, HERE, FREQ, encode, load, fingerprint


def mirrored(panel):
    cards = [card for *_,history in panel for card in history]
    assert len(cards)==32
    assert all(len(x)==6 and len(g)==4 and all(type(v)==int and abs(v)<=10_000 for v in x)
               and all(type(v)==int and abs(v)<=200_000_000 for v in g) for x,g in cards)

    def allocation(me,features):
        assert len(features)==6 and all(type(v)==int and abs(v)<=10_000 for v in features)
        distances = [sum(abs(x-y) for x,y in zip(f,features,strict=True)) for f,_ in cards]
        def ranked(slots):
            return sorted(slots,key=lambda i:(distances[i],i))
        personal = [ranked(range(4*i,4*i+4)) for i in range(8)]
        few = [personal[me][0]]+ranked(row[0] for i,row in enumerate(personal) if i!=me)[:3]
        fixed = ranked(4*((me+i)%8) for i in range(4))
        def vote(slots):
            sums = [sum(cards[i][1][j] for i in slots) for j in range(4)]
            best = max(sums)
            action = (1+sums.index(best)) if best>400_000 else 0
            return [action]+slots
        return list(map(vote,[few,personal[me],ranked(range(32))[:4],fixed]))
    return [allocation(r,h[2]) for r,h in enumerate(panel)]


def audit(root=None):
    lock = load(HERE/'lock.json')
    assert set(lock)=={'panels.json','choices.json','counts.json','predictions.ndjson'}
    for key,value in lock.items():
        if key!='predictions.ndjson':
            assert fingerprint(HERE/key)==value
        if root and key!='choices.json':
            assert fingerprint(root/key)==value
    counts, = load(HERE/'counts.json')
    panels,choices = load(HERE/'panels.json'),load(HERE/'choices.json')
    assert list(counts)==list(FREQ)
    ids = {k:[] for k in FREQ}
    assert [r[0] for r in panels]==[k for k in FREQ for _ in range(counts[k]['selected']//8)]
    for (name,token,panel),decisions in zip(panels,choices,strict=True):
        assert len(panel)==8 and sha256(('aen102/v1/'+encode(panel)).encode()).hexdigest()==token
        h,m = FREQ[name]
        for key,n,features,history in panel:
            assert key.startswith(name[0]) and n>=h+3+max(4,2*m) and len(history)==4
            ids[name].append(key)
        assert mirrored(panel)==decisions
    for name,keys in ids.items():
        pool = counts[name]
        assert pool['selected']==len(keys)==len(set(keys))
        available = pool['total']-pool['short']-pool['duplicates']
        assert available-pool['unused']==len(keys)==8*min(available//8,CAP)
        assert keys==sorted(keys,key=lambda k:(sha256(('aen102/'+k).encode()).digest(),k))
    return panels,choices


if __name__=='__main__':
    import sys
    from pathlib import Path
    p,c = audit(Path(sys.argv[1]) if len(sys.argv)>1 else None)
    print('Mirrored all',len(c)*32,'decisions on',len(p),'networks')
