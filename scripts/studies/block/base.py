"""Offline I/O, script order and parent links for the 100th study."""
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(1,str(HERE.parent/'repair'))
from dataset import read, digest, cases, project, save, MODELS
# dataset imports the portfolio projection, which has a different rebuild.py.
sys.path.remove(str(HERE.parent/'repair'))
sys.path.insert(1,str(HERE.parent/'repair'))

SCOPE = 'aen100/block/v1'
ARMS = 'DPFCAIRG'
NODES = range(4)


def locked(folder,key):
    raw = (folder/(key+'.json')).read_bytes().replace(b'\r\n',b'\n')
    assert digest(raw)==read(HERE/'lock.json')[key]
    return read(folder/(key+'.json'))


def paths(states):
    assert len(states) in (235,253)
    assert states[0]==[0,-1,states[0][2],0,0,0] and states[0][2]>0
    children = {}
    for i,(prev,mode,cost,status,count,edits) in enumerate(states[1:],1):
        assert 0<=prev<i and mode in (0,1,2) and cost>0
        assert 0<=edits<=min(count,4 if mode==2 else 1)
        assert status in (-1,0,1) and (status==0)==(edits==0)
        if status!=1:
            assert cost==states[prev][2]
        if i<=234:
            assert (prev,mode) not in children
            children[prev,mode]=i
    def incumbent(sequence):
        return min([0,*sequence],key=lambda i:states[i][2])
    walked,results,early = [],[],[]
    for script in range(27):
        modes = [script//9,script//3%3,script%3]
        seq = []
        j = 0
        for mode in modes:
            for _ in range(6):
                j = children[j,mode]
                seq.append(j)
        if script%9==0:
            early.append(incumbent(seq[:6]))
        walked.append(seq)
        results.append(incumbent(seq))
    assert set(range(1,235))=={i for seq in walked for i in seq}
    if len(states)==253:
        selected,greedy = 0,[]
        for i in range(235,253,3):
            assert [states[k][:2] for k in range(i,i+3)]==[[selected,m] for m in range(3)]
            valid = [k for k in range(i,i+3) if states[k][3]==1]
            selected = min(valid,key=lambda k:states[k][2]) if valid else i
            greedy.append(selected)
        results.append(incumbent(greedy))
        walked.append(list(range(235,253)))
    return early,results,walked
