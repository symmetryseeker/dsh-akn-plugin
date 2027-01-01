"""Build the old development split. Do not export any development outcomes."""
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(1,str(HERE.parent/'portfolio'))
sys.path.insert(2,str(HERE.parent/'dispatching'))
from inputs import project
from project import COMMIT, digest, load, save, MODELS

SCOPE = 'aen99/boundary/v1'
ARMS = 'DPFAGBI'


def read(path):
    return json.loads(path.read_bytes())


def cases(root):
    data, manifest = load(root)
    assert dict(commit=COMMIT,manifest=manifest)==read(HERE.parent/'dispatching/source.json')
    return data


def locked(base,k):
    raw = (base/(k+'.json')).read_bytes().replace(b'\r\n',b'\n')
    assert digest(raw)==read(HERE/'lock.json')[k]
    return json.loads(raw)


if __name__=='__main__':
    old,root = map(Path,sys.argv[1:])
    root.mkdir(exist_ok=True,parents=True)
    data = cases(old)
    visible,_ = project(data)
    save(root/'shops.json',visible)
    save(root/'history.json',[s['times'] for s in data[:82]])
    print('82 history and 160 previously used development instances')
