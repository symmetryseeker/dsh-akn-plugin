"""Simulate each candidate exactly, then check with the independent client graph."""
import subprocess
import sys
from pathlib import Path
from dataset import HERE, cases, project, read, locked, save
from rebuild import swap
from verify import makespan, check_generation


def grade(old,root):
    assert read(root/'public-lock.json')==read(HERE/'lock.json')
    for k in ['calibration','forest','choices']:
        assert locked(HERE,k)==locked(root,k)
    data = cases(old)
    projected,_ = project(data)
    assert projected==locked(root,'shops')
    assert [s['times'] for s in data[:82]]==locked(root,'history')
    forest = locked(root,'forest')
    initial = read(root/'originals.json')[82:]
    actual = []
    for shop,visible,plans,item in zip(data[82:],projected[82:],initial,forest,strict=True):
        assert shop['name']==item['name']
        scores = []
        for r,tree in enumerate(item['trees']):
            check_generation(visible,plans[4*r],r,0)
            costs = [None]*128
            def visit(i,order):
                costs[i] = makespan(shop['routes'],shop['times'],order)
                for k in range(2,len(tree[i]),8):
                    visit(2*i+(k-2)//8,swap(order,*tree[i][k:k+2]))
            visit(1,plans[4*r])
            assert list(map(bool,tree))==list(map(bool,costs))
            scores.append(costs)
        actual.append(scores)
    save(root/'exact.json',data[82:])
    save(root/'actual.json',actual)
    subprocess.run(['node',str(HERE/'exact.mjs'),str(root)],check=True)
    path = HERE/'actual.json'
    if '--publish' in sys.argv:
        with path.open('xb') as f:
            f.write((root/'actual.json').read_bytes())
    assert read(path)==actual
    print('Matched all true costs')


if __name__=='__main__':
    grade(*map(Path,sys.argv[1:3]))
