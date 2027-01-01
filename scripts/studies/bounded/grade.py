"""Attach cached official labels after checking the public allocation digest."""
import sys
import json
import gzip
from pathlib import Path
from audit import audit,matrices
from data import OUT,NAMES,FREQ,load,rows,integers,UNIT,Q,smape,encode


def read_scores():
    return json.loads(gzip.decompress((OUT/'scores.json.gz').read_bytes()))


def grade(inputs,root):
    assert load(root/'public-lock.json')==load(OUT/'lock.json')
    panels,_ = audit(root)
    stream = matrices(root,panels)
    lines = []
    for name in NAMES:
        ids = {r[0] for f,_,group in panels if f==name for r in group}
        labels = {key:v for key,v in rows(inputs,name,'Test') if key in ids}
        assert ids==set(labels)
        for freq,_,group in panels:
            if freq!=name:
                continue
            for key,_,anchor,*_ in group:
                match,scale,raw,limited,flags = next(stream)
                assert match==key and len(labels[key])==FREQ[name][0]
                y,den = integers(labels[key])
                base = [smape([v*scale for v in y],[v*den for v in row]) for row in raw]
                revised = [smape([v*scale*Q for v in y],[v*den for v in row]) for row in limited]
                assert all(abs(base[anchor]-v)<=5*UNIT for v in revised)
                assert revised[anchor]==base[anchor]
                lines.append([*base,*revised,flags])
    assert next(stream,None) is None
    if '--publish' in sys.argv:
        with (OUT/'scores.json.gz').open('xb') as file:
            file.write(gzip.compress(encode(lines).encode(),mtime=0))
    assert read_scores()==lines
    print(len(lines)*10,'official-horizon scores verified. All candidate limits passed.')


if __name__=='__main__':
    grade(Path(sys.argv[1]),Path(sys.argv[2]))
