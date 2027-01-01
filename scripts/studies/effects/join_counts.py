"""Join a previously published choice table to the archival reward column."""
import csv
import io
import sys
from collections import Counter
from pathlib import Path
from check_routes import frozen
from project import HERE, DOMAINS, SIZES, matrix
from archive import success

GROUPS = ('local','unknown','same','unmatched','matched')
ARMS = 'DSNTBPR'
COLUMNS = ['rOK',*GROUPS]+[k+s for k in (*GROUPS,*ARMS) for s in ('Gain','Loss')]


def grade(old,root):
    choices,_,routes,_ = frozen(old,root)
    assert (root/'public-lock.json').read_text()==(HERE/'lock.json').read_text()
    stream = io.StringIO()
    writer = csv.writer(stream,lineterminator='\n')
    writer.writerow(['domain','block','receiver',*COLUMNS])
    task = 0
    for d,size in enumerate(SIZES):
        cells = []
        for j,runs in enumerate(matrix(old,d)):
            if j<size//4:
                continue
            y = list(map(success,runs))
            domain,delegate,private,panels = choices[task]
            assert d==domain
            group = []
            for m,windows in enumerate(panels):
                counts = Counter()
                for (a,r,_,_),(n,s,t,reason) in zip(windows,routes[task][m],strict=True):
                    counts['rOK'] += y[r]
                    counts[GROUPS[reason]] += 1
                    arms = dict(D=a,S=s,N=n,T=t,B=private[delegate],P=private[m],R=r)
                    arms[GROUPS[reason]] = a
                    for name,i in arms.items():
                        counts[name+'Gain'] += int(y[i]>y[r])
                        counts[name+'Loss'] += int(y[i]<y[r])
                group.append([counts[c] for c in COLUMNS])
            task += 1
            cells.append(group)
        for i,group in enumerate(sorted(cells)):
            for m,counts in enumerate(group):
                writer.writerow([DOMAINS[d],i,m,*counts])
    assert task==len(choices)
    return stream.getvalue()


if __name__=='__main__':
    data = grade(Path(sys.argv[1]),Path(sys.argv[2]))
    path = HERE/'tasks.csv'
    if '--check' in sys.argv:
        assert data==path.read_text()
    else:
        with path.open('x',newline='\n') as f:
            f.write(data)
