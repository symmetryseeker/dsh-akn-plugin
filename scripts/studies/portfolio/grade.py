"""Grade only after the independent public decision commitment is present."""
import sys
import subprocess
from pathlib import Path
from inputs import HERE, cases, project, save, digest
from audit import read, locked
from verify import makespan


def grade(old,root):
    assert read(root/'public-lock.json') == read(HERE/'lock.json')
    data, source = cases(old,root)
    assert source == read(HERE/'source.json')
    shops,widths = project(data)
    assert shops == locked(root,'shops')
    assert locked(root,'history') == [s['times'] for s in data[:242]]
    for k in ['choices','calibration']:
        assert locked(HERE,k) == locked(root,k)
    orders = locked(root,'plans')[242:]
    exact = data[242:]
    scores = [[makespan(s['routes'],s['times'],o) for o in plans]
              for s,plans in zip(exact,orders,strict=True)]
    save(root/'exact.json',exact)
    save(root/'actual.json',scores)
    subprocess.run(['node',str(HERE/'exact.mjs'),str(root)],check=True)
    save(root/'verified.json',dict(actual=scores,width=widths[242:]))
    raw = (root/'verified.json').read_bytes()
    path = HERE/'verified.json'
    if '--publish' in sys.argv:
        with path.open('xb') as f:
            f.write(raw)
    assert raw == path.read_bytes().replace(b'\r\n',b'\n')
    print('Verified outcome file',digest(raw))


if __name__=='__main__':
    grade(*map(Path,sys.argv[1:3]))
