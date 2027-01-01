"""Create M3 header data and local alternatives. Future fields stay unparsed."""
import json
import re
import gzip
from decimal import Decimal,InvalidOperation
from collections import defaultdict
from pathlib import Path
import sys
from zipfile import ZipFile
from learn import HERE,NAMES,FREQ,OLD,load,generate,integers,encode,sha256
from common import rows,write_rows


def series(root,name):
    path = root/f'm3_{name.lower()}_dataset.zip'
    assert sha256(path.read_bytes()).hexdigest()==load(HERE/'inputs.json')[path.name]
    with ZipFile(path) as archive,archive.open(path.stem+'.tsf') as stream:
        seen,meta = set(),{}
        for line in stream:
            line = line.decode('cp1252').strip()
            if line=='@data':
                break
            if line.startswith('@'):
                k,v = line.split(' ',1)
                meta[k] = v
        assert meta['@frequency']==name.lower() and int(meta['@horizon'])==FREQ[name][0]
        for raw in stream:
            text = raw.decode('cp1252').strip()
            if not text or text.startswith('#'):
                continue
            key,_,fields = text.split(':',2)
            assert re.fullmatch('T[0-9]+',key) and key not in seen
            seen.add(key)
            yield name+'/'+key,fields


def signature(z):
    lo,hi = min(z),max(z)
    d = hi-lo
    if not d:
        return None
    return tuple(((x-lo)*200_000+d)//(2*d) for x in z)


def old_ids():
    path = OLD.parent/'forecast'/'panels.json'
    source = load(path)
    assert sha256(path.read_bytes().replace(b'\r\n',b'\n')).hexdigest()==load(path.parent/'lock.json')['panels.json']
    payload = gzip.decompress((OLD/'panels.json.gz').read_bytes())
    assert sha256(payload).hexdigest()==load(OLD/'lock.json')['panels.json']
    old = {row[0] for n,_,panel in source+json.loads(payload) if n in NAMES for row in panel}
    assert len(old)==36_864
    return old


def overlaps(oldroot,name,ids,targets):
    found = set()
    starts = {t[0] for t in targets}
    used = 0
    for key,raw in rows(oldroot,name,'Train'):
        if key not in ids:
            continue
        used += 1
        x,_ = integers(raw)
        for cut in range(len(x)-11):
            z = x[cut:cut+12]
            lo = min(z)
            d = max(z)-lo
            if not d or ((z[0]-lo)*200_000+d)//(2*d) not in starts:
                continue
            sig = signature(z)
            if sig in targets:
                found.add(sig)
    assert used==12_288
    return found


def rank(key):
    return sha256(('aen105/'+key).encode()).digest(),key


def eligible(oldroot,root,name,old):
    h,m = FREQ[name]
    counts = dict(total=0,missing=0,short=0,constant=0,overlap=0,duplicate=0,remainder=0,selected=0)
    by_shape = defaultdict(list)
    for key,fields in series(root,name):
        counts['total']+=1
        # No numeric conversion of the h future fields.
        prefix = fields.rsplit(',',h)[0]
        try:
            values = tuple(Decimal(s) for s in prefix.split(','))
        except InvalidOperation:
            counts['missing']+=1
            continue
        if any(not x.is_finite() for x in values):
            counts['missing']+=1
            continue
        if len(values)<2*h+6+max(4,2*m):
            counts['short']+=1
            continue
        sig = signature(integers(values[-12:])[0])
        if sig is None:
            counts['constant']+=1
        else:
            by_shape[sig].append((key,values))
    leak = overlaps(oldroot,name,old,by_shape)
    pool = []
    for sig,items in by_shape.items():
        if sig in leak:
            counts['overlap']+=len(items)
        else:
            counts['duplicate']+=len(items)-1
            pool.append(min(items,key=lambda row:row[0]))
    pool.sort(key=lambda entry:rank(entry[0]))
    counts['remainder'] = len(pool)%8
    counts['selected'] = len(pool)-counts['remainder']
    assert sum(counts.values())==counts['total']*2 and counts['selected']>=8
    return pool[:counts['selected']],counts


def build(oldroot,root):
    old = old_ids()
    counts,panels = {},[]
    with (root/'plans.ndjson').open('w',encoding='ascii',newline='\n') as output:
        for name in NAMES:
            selected,counts[name] = eligible(oldroot,root,name,old)
            print(name,counts[name],flush=True)
            for i in range(0,len(selected),8):
                group = []
                for key,values in selected[i:i+8]:
                    row,plan = generate(key,values,*FREQ[name])
                    group.append(row)
                    output.write(encode(plan)+'\n')
                token = sha256(('aen105/v1/'+encode(group)).encode()).hexdigest()
                panels.append([name,token,group])
    write_rows(root/'panels.json',panels)
    write_rows(root/'counts.json',[counts])


if __name__=='__main__':
    build(*map(Path,sys.argv[1:3]))
