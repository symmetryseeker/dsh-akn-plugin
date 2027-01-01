"""Optional source check without panel.py, synthetic ballots or policy.csv."""
import csv
from collections import Counter
from hashlib import sha256
import json
import mmap
from pathlib import Path
import re
import sys

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'adjudication'))
from sources import SOURCES,verified,require

GEMMA=('MATH_Gemma-7B.json',696003538,'a302091f22ce9faf99dcd191d6f441901931116d3adf8c1ac377ac926bb62c46')


def extract(folder,model):
    name,size,digest=GEMMA if model=='7B' else SOURCES[model]
    path=folder/name
    verified(path,size,digest)
    result={}
    with path.open('rb') as f,mmap.mmap(f.fileno(),0,access=mmap.ACCESS_READ) as buf:
        for match in re.finditer(rb'\n  \{\n',buf):
            start=match.start()+3
            row=json.loads(buf[start:buf.find(b'\n  }',start)+4])
            i=row['orig_dset_idx']
            version='89' if model=='7B' else '88'
            prefix=sha256(f'AEN{version}/{i}/{model}/'.encode())
            def priority(j):
                h=prefix.copy()
                h.update(str(j).encode())
                return h.digest()
            records=[]
            for j in sorted(range(10000),key=priority):
                raw=row['samples'][j]+'I hope it is correct.'
                m=re.search(r'Final Answer: The final answer is(.*?). I hope it is correct.',raw)
                records.append((m[1].strip() if m else '',row['is_corrects'][j]))
            result[i]=records
    return result


def verify(llama,gemma):
    archive={m:extract(gemma if m=='7B' else llama,m) for m in ['7B','8B','70B']}
    actual=Counter()
    def contribute(i,model,j,prior):
        x=archive[model][i]
        y=archive['7B' if model=='8B' else '8B'][i]
        start=4*j if prior else 5000+8*j
        answers=x[start:start+4]
        freqs=Counter(a for a,_ in answers if a)
        index=next((n for n,(a,_) in enumerate(answers) if a and freqs[a]==max(freqs.values())),None)
        selected=answers[index][0] if index is not None else None
        grade=int(answers[index][1]) if index is not None else -1
        count=lambda values:sum(a==selected for a,_ in values)
        private=-1 if prior else count(x[start+4:start+8])
        extra=count(archive['70B'][i][8*j+4:8*j+8]) if prior else -1
        cross=count(y[start:start+4] if prior else y[start+4:start+8])
        key=('prior' if prior else 'balanced',i,model,count(answers),private,cross,extra,grade)
        actual[key]+=1
    for i in archive['70B']:
        for j in range(1250):
            if all(not a for a,_ in archive['70B'][i][8*j:8*j+4]):
                contribute(i,'8B',j,True)
        for j in range(625):
            for m in ['7B','8B']:
                contribute(i,m,j,False)
    with (HERE/'grades.csv').open(encoding='utf8') as f:
        rows=csv.reader(f)
        next(rows)
        expected={(r[0],int(r[1]),r[2],*map(int,r[3:8])):int(r[8]) for r in rows}
    require(actual==expected,'raw candidate partitions changed')
    print('Independent raw replay matched all',sum(actual.values()),'opportunities')


if __name__=='__main__':
    verify(Path(sys.argv[1]),Path(sys.argv[2]))
