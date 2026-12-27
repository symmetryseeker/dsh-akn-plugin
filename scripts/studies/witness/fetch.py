"""Read public archived patch headers as data. No patch execution or model calls."""
import concurrent.futures as cf
import json
from pathlib import Path
import re

HERE=Path(__file__).resolve().parent
# A separate module name avoids a collision with this entry point.
import importlib.util
spec=importlib.util.spec_from_file_location('archive25',HERE.parent/'receiver'/'fetch.py')
archive=importlib.util.module_from_spec(spec)
spec.loader.exec_module(archive)
ROOT=archive.ROOT.parent/'study27'
sha=archive.sha
NODES=tuple(archive.SOURCES)
PIN='030cfd7f2a704c4c0226e7f104c725a3b41230b1d3517f9c915ad7ea5be3fa25'
def digest(s):
    return sha(s.encode())
def allowed(path):
    bits=path.split('/')
    return (all(re.fullmatch(r'[a-zA-Z0-9_.-]+',x) and x not in ('.','..') for x in bits)
            and not set(bits[:-1]).intersection({'test','tests','testing','docs','examples','migrations'})
            and bits[-1].endswith('.py') and not bits[-1].startswith('test_') and not bits[-1].endswith('_test.py'))
def paths(text):
    # Each accepted old-side header must be followed by a new-side header and a hunk.
    lines=text.splitlines()
    found=set()
    for i in range(len(lines)-2):
        if not lines[i].startswith('--- a/') or not lines[i+1].startswith('+++ '):continue
        if not re.match(r'^@@ -\d+(,\d+)? \+\d+(,\d+)? @@',lines[i+2]):continue
        path=lines[i][6:].split('\t')[0]
        if allowed(path):found.add(path)
    return sorted(found)
def fetch_header(pair):
    n,task=pair
    file=ROOT/n/(task+'.json')
    if file.exists():return
    assert re.fullmatch(r'[\w.-]+',task)
    raw=archive.get(archive.S3+archive.SOURCES[n]+'/logs/'+task+'/patch.diff')
    row={'sha256':sha(raw),'paths':paths(raw.decode('utf8',errors='replace'))}
    file.write_bytes(json.dumps(row,sort_keys=True).encode())
def download():
    ROOT.mkdir(exist_ok=True,parents=True)
    archive.ROOT.mkdir(exist_ok=True,parents=True)
    if not (archive.ROOT/'verified.parquet').is_file():
        archive.dataset()
    jobs=[]
    for n in NODES:
        (ROOT/n).mkdir(exist_ok=True)
        for task in archive.index(n):jobs.append((n,task))
    assert len(jobs)==1996
    with cf.ThreadPoolExecutor(10) as pool:
        for i,_ in enumerate(pool.map(fetch_header,jobs),1):
            if i%250==0:print('Parsed headers',i,flush=True)
    print('Done',len(jobs))
if __name__=='__main__':download()
