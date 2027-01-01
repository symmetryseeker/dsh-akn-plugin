"""Bind public choices to the original exact durations and independently verify."""
from pathlib import Path
import sys
import subprocess
from base import HERE, cases, project, read, locked, save, NODES
from reconstruct import revise
from verify import makespan, check_generation


def grade(old,root):
    assert read(root/'public-lock.json')==read(HERE/'lock.json')
    for k in ['cards','forest','choices']:
        assert locked(HERE,k)==locked(root,k)
    data = cases(old)
    shops,_ = project(data)
    assert shops==locked(root,'shops') and locked(root,'history')==[s['times'] for s in data[:82]]
    forest = locked(root,'forest')
    originals = read(root/'originals.json')
    edits = locked(root,'edits')
    counts = [s for entry in edits[:328] for s in entry['states'][1:]]
    history = dict(attempts=len(counts),checks=sum(s[3]!=0 for s in counts),
                   cycles=sum(s[3]<0 for s in counts),candidates=sum(s[4] for s in counts),
                   applied=sum(s[5] for s in counts if s[3]==1))
    actual = []
    for shop,visible,plans,tree,log in zip(data[82:],shops[82:],originals[82:],forest,edits[328:],strict=True):
        assert tree['task']==shop['name']==log['task'] and tree['states']==log['states']
        def score(order):
            return makespan(shop['routes'],shop['times'],order)
        for r in NODES:
            check_generation(visible,plans[4*r],r,0)
        drafts = [plans[0]]
        for state,changes in zip(log['states'][1:],log['changes'][1:],strict=True):
            current = drafts[state[0]]
            drafts.append(revise(current,changes) if state[3]==1 else current)
        actual.append(dict(initial=[score(plans[4*r]) for r in NODES],
                           costs=[score(drafts[j]) for j in tree['terminal']]))
    save(root/'exact.json',data[82:])
    save(root/'actual.json',dict(history=history,rows=actual))
    subprocess.run(['node',str(HERE/'exact.mjs'),str(root)],check=True)
    path = HERE/'actual.json'
    if '--publish' in sys.argv:
        with path.open('xb') as f:
            f.write((root/'actual.json').read_bytes())
    assert read(path)==read(root/'actual.json')
    print('All exact scores and historical accounting matched')


if __name__=='__main__':
    grade(*map(Path,sys.argv[1:3]))
