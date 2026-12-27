"""Match public evaluation rows against pinned AI2 labels. Run after extra.py."""
from pathlib import Path
import json
import hashlib
root=Path('.work/study10')
out=Path(__file__).resolve().parent/'evidence'
panel,extra=[json.loads((root/p).read_text(encoding='utf8')) for p in ['panel.json','extra.json']]
assert hashlib.sha256((root/'panel.json').read_bytes()).hexdigest()=='39e46f185daa66f0c968303f2f98dba3afe7a83429469b8db5fbfd8f27d47efd'
assert hashlib.sha256((root/'extra.json').read_bytes()).hexdigest()=='5c323677b6890068c803a3b0729efd2e9d6ea5f70c91d3e7344b7967a2177d51'
rows=json.loads((out/'rows.json').read_text())
singles=json.loads((out/'single.json').read_text())
for ds in panel:
    for split in ['validation','test']:
        assert [(x['id'],x['gold']) for x in panel[ds][split]]==[(r['id'],r['gold']) for r in rows if r['ds']==ds and r['split']==split]
    assert [(x['id'],x['gold']) for x in extra[ds]]==[(r['id'],r['gold']) for r in singles if r['ds']==ds]
print('Checked all 416 validation and test labels against the pinned data.')
