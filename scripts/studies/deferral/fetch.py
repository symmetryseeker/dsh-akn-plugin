"""Fetch only the three prespecified public Monash M3 archives."""
import hashlib
import json
import sys
from pathlib import Path
from urllib.request import urlopen
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
FILES = {'Yearly':4656222,'Quarterly':4656262,'Monthly':4656298}


def fetch(root):
    root.mkdir(exist_ok=True,parents=True)
    hashes = {}
    for name,record in FILES.items():
        path = root/f'm3_{name.lower()}_dataset.zip'
        if not path.exists():
            for url in (f'https://zenodo.org/records/{record}/files/{path.name}?download=1',
                        f'https://zenodo.org/api/records/{record}/files/{path.name}/content'):
                try:
                    with urlopen(url,timeout=45) as r:
                        data = r.read(2_000_000)
                    assert data.startswith(b'PK') and len(data)<2_000_000
                    with path.open('xb') as f:
                        f.write(data)
                    break
                except Exception as error:
                    print(name,type(error).__name__,flush=True)
        with ZipFile(path) as archive:
            assert archive.namelist()==[path.stem+'.tsf']
        hashes[path.name] = hashlib.sha256(path.read_bytes()).hexdigest()
        print(name,path.stat().st_size,flush=True)
    dest = HERE/'inputs.json'
    if '--pin' in sys.argv:
        with dest.open('x',newline='\n') as file:
            file.write(json.dumps(hashes,indent=2)+'\n')
    assert json.loads(dest.read_bytes())==hashes


if __name__=='__main__':
    fetch(Path(sys.argv[1]))
