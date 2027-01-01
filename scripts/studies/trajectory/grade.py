"""Join test rewards only after verifying the externally published decision lock."""
import csv
import io
import json
import sys
from collections import Counter
from pathlib import Path
from archive import HERE, DOMAINS, FIELDS, SIZES, matrix, success
from verify import locked

BASE = 'PRFB'
COLUMNS = ['runsOK','D','P','R','F','B','peer','novel','novelGain','novelLoss']
COLUMNS += [arm+suffix for arm in BASE for suffix in ('Gain','Loss')]


def grade(root):
    lock = locked(root)
    assert (root/'public-lock.json').read_text()==(HERE/'lock.json').read_text()
    decisions = json.loads((root/'choices.json').read_bytes())
    budget = json.loads((root/'usage.json').read_bytes())
    pos = 0
    output = io.StringIO()
    writer = csv.writer(output,lineterminator='\n')
    writer.writerow(['domain','block','receiver',*COLUMNS])
    cost = {}
    for domain,size in enumerate(SIZES):
        totals = [[0]*len(FIELDS) for _ in range(3)]
        groups = []
        for j,runs in enumerate(matrix(root,domain)):
            if j<size//4:
                continue
            y = [success(r) for r in runs]
            d,delegate,private,panels = decisions[pos]
            assert d==domain
            for k,usage in enumerate(budget[pos]):
                for field,value in enumerate(usage):
                    assert type(value)==int and value>=0
                    totals[k//4][field] += value
            group = []
            for m,choices in enumerate(panels):
                counts = Counter(runsOK=sum(y[4*m:4*m+4]))
                assert len(choices)==96
                for a,r,f,novel in choices:
                    peer = int(a//4!=m)
                    assert novel<=peer and r//4==m and (peer or a==r)
                    counts.update(D=y[a],peer=peer,novel=novel,
                                  novelGain=novel*int(y[a]>y[r]),novelLoss=novel*int(y[a]<y[r]))
                    for arm,i in zip(BASE,[private[m],r,f,private[delegate]]):
                        counts[arm] += y[i]
                        counts[arm+'Gain'] += y[a]>y[i]
                        counts[arm+'Loss'] += y[a]<y[i]
                group.append([counts[k] for k in COLUMNS])
            groups.append(group)
            pos += 1
        # Keep the three directions paired, with no filename, task ID or original trial order.
        for i,group in enumerate(sorted(groups)):
            for m,row in enumerate(group):
                writer.writerow([DOMAINS[domain],i,m,*row])
        cost[DOMAINS[domain]] = [dict(zip(FIELDS,x)) for x in totals]
    assert pos==len(decisions)==len(budget)==sum(lock['totals'])
    return {'tasks.csv':output.getvalue(),'resources.json':json.dumps(cost,indent=2)+'\n'}


if __name__=='__main__':
    for name,text in grade(Path(sys.argv[1])).items():
        if '--check' in sys.argv:
            assert text==(HERE/name).read_text()
        else:
            with (HERE/name).open('x',newline='\n') as f:
                f.write(text)
