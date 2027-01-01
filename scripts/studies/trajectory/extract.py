"""Extract just the nine pinned Git objects, preserving exact bytes."""
import json
import subprocess
import sys
from pathlib import Path
from archive import HERE, sha

source, dest = map(Path,sys.argv[1:3])
manifest = json.loads((HERE/'sources.json').read_bytes())
dest.mkdir(exist_ok=True,parents=True)
for name,expected in manifest['sha256'].items():
    path = dest/name
    if path.exists():
        if sha(path.read_bytes())!=expected:
            raise ValueError('Existing file differs: '+name)
        continue
    ref = manifest['commit']+':data/tau2/results/final/'+name
    raw = subprocess.check_output(['git','-C',str(source),'cat-file','blob',ref])
    if sha(raw)!=expected:
        raise ValueError('Unexpected object: '+name)
    with path.open('xb') as out:
        out.write(raw)
print('All nine public archives match the pinned SHA-256 digests')
