"""Obtain pinned public CSVs. Never download evaluation inputs on the train path."""
import hashlib
import json
from pathlib import Path
import sys
from urllib.request import urlopen
from common import HERE,load

PUBLISHED = 'a3af4c3bae0e16e949f070367d62ea9509903c9d'


def fetch(root,part):
    assert part in ('Train','Test')
    if part=='Test':
        path = root/'public-lock.json'
        if not path.is_file():
            url = ('https://raw.githubusercontent.com/symmetryseeker/dsh-akn-plugin/'
                   +PUBLISHED+'/scripts/studies/forecast/lock.json')
            with urlopen(url,timeout=60) as response:
                raw = response.read()
            assert json.loads(raw)==load(HERE/'lock.json')
            path.write_bytes(raw)
        assert load(path)==load(HERE/'lock.json')
        from audit import audit
        audit(root)
    source = load(HERE/'inputs.json')
    for key,(size,blob) in source['blobs'].items():
        if not key.startswith(part+'/'):
            continue
        dest = root/key
        dest.parent.mkdir(exist_ok=True,parents=True)
        if dest.is_file():
            data = dest.read_bytes()
        else:
            url = 'https://raw.githubusercontent.com/Mcompetitions/M4-methods/'+source['commit']+'/Dataset/'+key
            with urlopen(url,timeout=180) as response:
                data = response.read(size+1)
        assert len(data)==size
        check = hashlib.sha1(f'blob {size}\0'.encode())
        check.update(data)
        assert check.hexdigest()==blob,key
        if not dest.exists():
            with dest.open('xb') as out:
                out.write(data)
        print('Checked',key)
        del data


if __name__=='__main__':
    fetch(Path(sys.argv[1]),sys.argv[2])
