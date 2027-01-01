"""Join a locked set of actions to test targets. Emit only batch by level counts."""
import csv
import io
import json
import sys
from pathlib import Path
from archive import HERE, STATES, LEVELS, NDEV, digest, order, targets

ARMS = dict(C='current', V='plurality', U='majority', R='limited', F='fixed', K='pooled', D='reopened')
PRIMARY = 'RUFK'


def grade(root):
    lock = json.loads((HERE / 'lock.json').read_bytes())
    for part in ('requests','decisions'):
        assert digest(root / (part+'.json')) == lock[part]
    assert (HERE / 'lock.json').read_text() == (root / 'public-lock.json').read_text()
    actions = json.loads((root / 'decisions.json').read_bytes())
    assert len(actions) == 200
    truth = targets(root, order(root)[NDEV:])
    assert len(truth) == 4000
    output = io.StringIO()
    writer = csv.writer(output, lineterminator='\n')
    writer.writerow(['state','batch','level','reads','votes',*ARMS,
                     *(a+x for a in PRIMARY for x in ('Diff','Gain','Loss'))])
    for k,(state, batch, rows) in enumerate(actions):
        assert (state,batch) == (STATES[k//100], k%100)
        assert len(rows) == 40 and sum(r['votes']>0 for r in rows) == 10
        for j,level in enumerate(LEVELS):
            group = rows[j::4]
            assert [r['item'] for r in group] == list(range(40*batch+j,40*(batch+1),4))
            assert all(r['context']==level for r in group)
            ok = {a:{r['item'] for r in group if r[key]==truth[r['item']]} for a,key in ARMS.items()}
            line = [state,batch,level,sum(r['votes']>0 for r in group),sum(r['votes'] for r in group)]
            line.extend(len(ok[a]) for a in ARMS)
            for a in PRIMARY:
                line.extend([sum(r['reopened']!=r[ARMS[a]] for r in group),
                             len(ok['D']-ok[a]),len(ok[a]-ok['D'])])
            writer.writerow(line)
    return output.getvalue()


if __name__ == '__main__':
    data = grade(Path(sys.argv[1]))
    path = HERE / 'batches.csv'
    if '--check' in sys.argv:
        assert data == path.read_text()
    else:
        with path.open('x', newline='') as f:
            f.write(data)
