"""Extract four historical tool declarations. Never execute or import benchmark tools."""
import subprocess
import sys
from pathlib import Path
from project import BLOBS, COMMIT, catalog

repo, dest = map(Path,sys.argv[1:3])
dest.mkdir(exist_ok=True,parents=True)
for name in BLOBS:
    filename = 'telecom/user_tools.py' if name=='user' else name+'/tools.py'
    ref = COMMIT+':src/tau2/domains/'+filename
    path = dest/(name+'.py')
    if not path.exists():
        raw = subprocess.check_output(['git','-C',str(repo),'cat-file','blob',ref])
        with path.open('xb') as f:
            f.write(raw)
catalog(dest)
print('Catalog sources verified')
