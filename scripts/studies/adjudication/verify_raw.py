"""Optional independent primary replay from the pinned JSON. Does not use anonymous votes."""
import csv
from collections import Counter
from hashlib import sha256
import json
import mmap
from pathlib import Path
import re
import sys

from sources import require,verified,SOURCES

HERE=Path(__file__).resolve().parent


def records(root,model):
    name,size,checksum=SOURCES[model]
    path=root/name
    verified(path,size,checksum)
    result={}
    # The pinned release has one top-level object per two-space indentation.
    with path.open('rb') as f, mmap.mmap(f.fileno(),0,access=mmap.ACCESS_READ) as buf:
        for match in re.finditer(rb'\n  \{\n',buf):
            start=match.start()+3
            raw=json.loads(buf[start:buf.find(b'\n  }',start)+4])
            i=raw['orig_dset_idx']
            require(i not in result,'duplicate')
            seed=sha256(('AEN88/%d/%s/'%(i,model)).encode())

            def order(j):
                h=seed.copy()
                h.update(str(j).encode())
                return h.digest()

            picks=sorted(range(len(raw['samples'])),key=order)[:10000 if model=='70B' else 5000]
            values=[]
            for j in picks:
                text=raw['samples'][j]+'I hope it is correct.'
                ans=re.search(r'Final Answer: The final answer is(.*?). I hope it is correct.',text)
                values.append((ans[1].strip() if ans else '',raw['is_corrects'][j]))
            result[i]=values
    return result


def choose(values,weights):
    counts=Counter()
    for (ans,_),w in zip(values,weights,strict=True):
        if ans:
            counts[ans]+=w
    if not counts:
        return 0
    winner=counts.most_common(1)[0][0]
    return next(mark for answer,mark in values if answer==winner)


def verify(root):
    strong=records(root,'70B')
    weak=records(root,'8B')
    with (HERE/'by-question.csv').open(encoding='utf8') as f:
        expected={int(r['item']):r for r in csv.DictReader(f)}
    require(strong.keys()==weak.keys()==expected.keys() and len(expected)==128,'subject coverage')
    for i,row in expected.items():
        counts=Counter()
        for j in range(1250):
            all_large=strong[i][8*j:8*j+8]
            a,b=all_large[:4],weak[i][4*j:4*j+4]
            counts['P0']+=choose(a,[1]*4)
            counts['P1']+=choose(b,[1]*4)
            counts['Q0']+=choose(a+b,[5]*4+[1]*4)
            counts['U0']+=choose(a+b,[1]*8)
            counts['G0']+=choose(all_large,[1]*8)
        require(all(n==int(row[k]) for k,n in counts.items()),'raw totals disagree')
        require(counts['P0']==int(row['H0'])==int(row['H1']),'delegation mismatch')
        require(counts['Q0']==int(row['Q1']),'final receipt mismatch')
    print('Independent raw text replay agrees on all 128 questions')


if __name__=='__main__':
    verify(Path(sys.argv[1]))
