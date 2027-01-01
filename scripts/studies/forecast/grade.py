"""Attach official M4 outcomes only to the already public forecast allocation."""
import json
import sys
from pathlib import Path
from common import FREQ, HERE, load, rows, integers, smape, write_rows
from audit import audit


def grade(root):
    assert load(root/'public-lock.json')==load(HERE/'lock.json')
    panels,_ = audit(root)
    losses = []
    with (root/'predictions.ndjson').open() as plans:
        for name,(h,_) in FREQ.items():
            truth = dict(rows(root,name,'Test'))
            assert len(truth)==load(HERE/'counts.json')[0][name]['total']
            for freq,_,panel in panels:
                if freq!=name:
                    continue
                for key,*_ in panel:
                    idx,den,forecasts = json.loads(next(plans))
                    assert key==idx and len(forecasts)==6 and den>0 and len(truth[key])==h
                    y,scale = integers(truth[key])
                    actual = [v*den for v in y]
                    losses.append([smape(actual,[u*scale for u in forecast]) for forecast in forecasts])
        assert not plans.read()
    path = HERE/'losses.json'
    if '--publish' in sys.argv:
        assert not path.exists()
        write_rows(path,losses)
    assert load(path)==losses
    print('Verified',len(losses)*6,'sequence scores against the public lock')


if __name__=='__main__':
    grade(Path(sys.argv[1]))
