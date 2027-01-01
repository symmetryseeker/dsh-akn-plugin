"""Grade reconstructed queues only after the public allocation commitment."""
import subprocess
import sys
from pathlib import Path
from engine import HERE, compact, read, save, cases, project, locked, makespan


def grade(old,root):
    assert read(root/'public-lock.json')==read(HERE/'lock.json')
    for key in ['catalog','discovery','calibration','choices']:
        assert locked(HERE,key)==locked(root,key)
    data = cases(old)
    shops,_ = project(data)
    assert locked(root,'shops')==shops and locked(root,'history')==[s['times'] for s in data[:82]]
    logs = locked(root,'logs')[18:]
    orders = read(root/'orders.json')
    rows = []
    for actual,record,drafts in zip(data[82:],logs,orders,strict=True):
        assert actual['name']==record['task'] and drafts.keys()==record['traces'].keys()
        costs = {}
        for id,draft in drafts.items():
            assert compact(draft)==record['traces'][id]['hash']
            costs[id] = makespan(actual['routes'],actual['times'],draft)
        rows.append(dict(task=actual['name'],costs=costs))
    save(root/'exact.json',data[82:])
    save(root/'actual.json',rows)
    subprocess.run(['node',str(HERE/'exact.mjs'),str(root)],check=True)
    path = HERE/'actual.json'
    if '--publish' in sys.argv:
        with path.open('xb') as f:
            f.write((root/'actual.json').read_bytes())
    assert read(path)==rows
    print('Matched the full outcome matrix')


if __name__=='__main__':
    grade(*map(Path,sys.argv[1:3]))
