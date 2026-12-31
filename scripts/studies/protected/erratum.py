"""Verify the single-line audit fix and, on replay, the initial TS traces."""
from hashlib import sha256
from pathlib import Path
import json
import sys

HERE=Path(__file__).resolve().parent
def digest(text):
    return sha256(text.encode()).hexdigest()


before='24f9afa9d4ebf2f5bf7c9535b1d0acfaab627ad70226d18138660ed3be74737f'
manifest=(HERE/'inputs.json').read_text(encoding='utf8')
code=(HERE/'audit.py').read_text(encoding='utf8')
new='diffs.append(delta(anchors(z,r)[b],v,z[-1])/4-2.25*(n>0))'
old='diffs.append(delta(z[r+4],v,z[-1])/4-2.25*(n>0))'
assert __debug__ and code.count(new)==1 and digest(code.replace(new,old))==before
assert digest(manifest.replace(digest(code),before))=='505bb84896e6ab13326b64800171a5eeadf6a131087f9151d79875785bb2ba2f'
if sys.argv[1:]!=['--verify']:
    log=json.loads((HERE/'decisions.json').read_bytes())
    traces=[[r['id'],r['r'],r['trace']] for r in log['report']]
    assert digest(json.dumps(traces,separators=(',',':')))=='84b864112f089a5db70b5c8c482003c359295a86570a9e27c148c8e81299e127'
print('Verified correction against the original registration')
