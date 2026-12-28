"""Prepare a writer-disjoint Federated EMNIST panel. No inference, scores, or external calls."""
import argparse
from hashlib import sha256
import json
import lzma
from pathlib import Path
import shutil
import sqlite3
import struct

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2] / '.work' / 'study48'
URL = 'https://storage.googleapis.com/tff-datasets-public/emnist_all.sqlite.lzma?generation=1613692745195443'
ARCHIVE = 'c3aaf91b4cf4e69d53d81627ad119eccdc878ff906f68e66063ff10f67faad48'
BLOCKS, WIDTH, NODES, START = 160, 20, 4, 32


def key(s):
    return sha256(('aen48/' + s).encode('utf8')).digest()


def write(path, x):
    path.write_text(json.dumps(x, indent=2)+'\n', encoding='utf8', newline='\n')


def fingerprint(path):
    with path.open('rb') as stream:
        from hashlib import file_digest
        return file_digest(stream, 'sha256').hexdigest()


def unpack(blob):
    # Strict wire layout for the pinned release, accepting either map-field order.
    label = bytes.fromhex('0a0e0a056c6162656c12051a030a01')
    pixels = bytes.fromhex('0ad1180a06706978656c7312c61812c3180ac018')
    assert len(blob) == 3175 and blob[:3] == b'\n\xe4\x18'
    if blob[3:].startswith(label):
        y, body = blob[3:19], blob[19:]
    else:
        y, body = blob[-16:], blob[3:-16]
    assert y.startswith(label) and y[-1] < 62 and body.startswith(pixels)
    x = struct.unpack('<784f',body[len(pixels):])
    return bytes(round(255*(1-v)) for v in x), y[-1]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--freeze', action='store_true')
    parser.add_argument('--unpack', action='store_true')
    opt = parser.parse_args()
    packed, database = ROOT/'public.lzma', ROOT/'emnist.sqlite'
    assert fingerprint(packed) == ARCHIVE
    if opt.unpack:
        with lzma.open(packed) as src, database.open('xb') as dst:
            shutil.copyfileobj(src,dst,2**20)
    db = sqlite3.connect(database.resolve().as_uri()+'?mode=ro&immutable=1',uri=True)
    db.execute('PRAGMA trusted_schema=OFF')
    writers = dict(db.execute("SELECT client_id,num_examples FROM client_metadata WHERE split_name='all_train'"))
    query_ids = set(r[0] for r in db.execute("SELECT client_id FROM client_metadata WHERE split_name='all_test'"))
    assert set(writers)==query_ids and len(writers)==3400
    order = sorted(writers,key=lambda w:key('writer/'+w))
    senders = [w for w in order if writers[w]>=2*START][:BLOCKS*NODES]
    excluded = set(senders)
    other = [w for w in order if w not in excluded][:BLOCKS*(WIDTH-NODES)]
    assert len(set(senders+other))==BLOCKS*WIDTH
    groups = [senders[i*NODES:(i+1)*NODES]+other[i*(WIDTH-NODES):(i+1)*(WIDTH-NODES)] for i in range(BLOCKS)]
    def records(w,split):
        rows=db.execute("SELECT rowid,serialized_example_proto FROM examples WHERE split_name=? AND client_id=? ORDER BY rowid",
                        ('all_'+split,w)).fetchall()
        return sorted(rows,key=lambda r:key(split+'/'+str(r[0])))

    owners={}
    train=bytearray()
    skipped=0
    for index,w in enumerate(senders):
        n=0
        for _,blob in records(w,'train'):
            x,y=unpack(blob)
            h=sha256(x).digest()
            if h in owners:
                assert owners[h]==index//NODES
                skipped+=1
                continue
            train.extend(x)
            train.append(y)
            owners[h]=index//NODES
            n+=1
            if n==2*START:
                break
        assert n==2*START
    (ROOT/'train.bin').write_bytes(train)
    counts=[]
    tests,answers=bytearray(),bytearray()
    dropped=0
    for pool,group in enumerate(groups):
        sizes=[]
        for w in group:
            n=0
            for _,blob in records(w,'test'):
                x,y=unpack(blob)
                h=sha256(x).digest()
                if h in owners:
                    assert owners[h]==pool
                    dropped+=1
                    continue
                owners[h]=pool
                tests.extend(x)
                answers.append(y)
                n+=1
            assert n>0
            sizes.append(n)
        counts.append(sizes)
    (ROOT/'query.bin').write_bytes(tests)
    (ROOT/'target.bin').write_bytes(answers)
    db.close()
    assert len(train)==BLOCKS*NODES*START*2*785 and len(tests)==len(answers)*784
    specs=dict(source=URL,sourceSHA256=ARCHIVE,groups=BLOCKS,
               trainRows=len(train)//785,trainSkipped=skipped,testDropped=dropped,
               familiar=sum(sum(g[:NODES]) for g in counts),novel=sum(sum(g[NODES:]) for g in counts),
               trainSHA256=sha256(train).hexdigest(),querySHA256=sha256(tests).hexdigest(),
               targetSHA256=sha256(answers).hexdigest(),counts=counts)
    dest=HERE/'inputs.json'
    if opt.freeze:
        assert not dest.exists()
        write(dest,specs)
    else:
        assert json.loads(dest.read_bytes())==specs
    print({k:v for k,v in specs.items() if k!='counts'})


if __name__=='__main__':
    main()
