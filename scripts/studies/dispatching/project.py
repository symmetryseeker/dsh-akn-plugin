"""Validate the upstream archive. Keep exact test times out of planner files."""
import hashlib
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
HISTORY = ['abz','ft','la','orb','swv','yn']
TEST = ['dmu','ta']
MODELS = ['MWKR','MOPNR','SPT','ECT']
ARMS = 'DPNFMB'
COMMIT = '729a14c47a1cbe6aacbd2d75bdee069e566cbd95'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def save(path,obj):
    path.write_text(json.dumps(obj,separators=(',',':'))+'\n',newline='\n')


def load(root):
    base = root/'files'
    cases,unique = [],set()
    commitment = hashlib.sha256()
    for group,size in zip(HISTORY+TEST,[5,3,40,10,20,4,80,80],strict=True):
        paths = sorted((base/group).glob('*.txt'))
        assert len(paths)==size
        for file in paths:
            name = file.relative_to(base).as_posix()
            body = file.read_bytes().replace(b'\r\n',b'\n')
            commitment.update((name+' '+digest(body)+'\n').encode())
            n,m,*numbers = map(int,body.split())
            assert len(numbers)==2*n*m and (n,m,*numbers) not in unique
            unique.add((n,m,*numbers))
            routes = [numbers[i:i+2*m:2] for i in range(0,len(numbers),2*m)]
            times = [numbers[i+1:i+2*m:2] for i in range(0,len(numbers),2*m)]
            assert all(sorted(row)==list(range(m)) for row in routes)
            for i,row in enumerate(times):
                for j,d in enumerate(row):
                    if (name,i,j)==('orb/orb07.txt',9,9):
                        assert routes[i][j]==0 and d==0
                    else:
                        assert d>0
            cases.append(dict(name=name,routes=routes,times=times))
    return cases,commitment.hexdigest()


def project(root):
    cases,h = load(root)
    source = json.loads((HERE/'source.json').read_bytes())
    assert source==dict(commit=COMMIT,manifest=h)
    history = []
    for i,c in enumerate(cases):
        if i<82:
            history.append(c['times'])
        c['times'] = [[10*((max(1,d)-1)//10)+5 for d in row] for row in c['times']]
    save(root/'shops.json',cases)
    save(root/'history.json',history)
    print('Verified 82 historical and 160 held-out instances:',h)


if __name__=='__main__':
    project(Path(sys.argv[1]))
