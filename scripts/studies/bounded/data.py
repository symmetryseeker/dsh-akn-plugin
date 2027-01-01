"""Study 104 common contracts. No test outcomes are imported at module load."""
from hashlib import sha256
from pathlib import Path
import sys

OUT = Path(__file__).resolve().parent
sys.path.insert(1,str(OUT.parent/'forecast'))
from common import FREQ, UNIT, fingerprint, rows, integers, smape, predict, load, encode, write_rows

NAMES = ['Yearly','Quarterly','Monthly']
ARMS = 'DPHFBU'
Q = 39*41


def excluded():
    panel = OUT.parent/'forecast'/'panels.json'
    assert fingerprint(panel)==load(panel.parent/'lock.json')['panels.json']
    ids = {r[0] for _,_,group in load(panel) for r in group}
    assert len(ids)==17080
    return ids


def rank(key):
    return sha256(('aen104/'+key).encode()).digest(),key


def anchored(base,plans):
    # Endpoints are exact multiples of 39^2 or 41^2 after rescaling by Q.
    def cap(b,x):
        lo,hi = sorted((b*39**2,b*41**2))
        return max(lo,min(hi,x*Q))
    return [[cap(b,x) for b,x in zip(base,p,strict=True)] for p in plans]
