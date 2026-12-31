"""Post-registration descriptive decomposition only. No new decision or test."""
from collections import Counter, defaultdict
import csv
from itertools import combinations
import json
from pathlib import Path
from statistics import mean
import sys

HERE=Path(__file__).resolve().parent
def read(name):
    return json.loads((HERE/name).read_bytes())

r=read('summary.json')
models=read('inputs.json')['models']
with (HERE/'choices.csv').open(newline='') as f:
    rows=list(csv.DictReader(f))
totals=defaultdict(Counter)
grouped=defaultdict(lambda:defaultdict(list))
for (t,g,_,cells,gold),line in zip(read('panels.json')['test'],rows,strict=True):
    k,n=int(line['K']),int(line['support'])
    assert all((c in (1,2) if t not in ('buy','rest') else c>0) for c,_,_ in cells)
    for i in range(10):
        cohort='first' if i<5 else 'second'
        others=[j for j in range(10) if i!=j and j//5==i//5]
        for pos,(x,y) in enumerate(combinations(others,2)):
            panel=[cells[j][0] for j in [i,x,y]]
            a=panel[int(line['A'][6*i+pos])]
            direct=k if n>=5 else panel[0]
            missing=n>=5 and k not in panel
            assert a==(panel[0] if missing else direct)
            saved=int(missing and a==gold)
            missed=int(missing and k==gold)
            for task in ['all',t,cohort]:
                totals[task].update(panels=1,strong=int(n>=5),missing=int(missing),
                                    saved=saved,missed=missed)
                grouped[task][g].append((1500*saved,1000*missed))

out={}
for t,groups in grouped.items():
    avoid,miss=[mean(mean(v[i] for v in rows) for rows in groups.values()) for i in (0,1)]
    net=avoid-miss-2.25
    if t in r:
        assert abs(net-r[t]['paired']['A-T'][0])<.0001
    out[t]=dict(totals[t],saved_value=round(avoid,4),missed_value=round(miss,4),net=round(net,4))

# Removing a recipient retains that model as a possible source.
for pair,eligible in [('A-O',models),('mixed-private',models[5:])]:
    values={m:r[m]['paired'][pair][0] for m in eligible}
    assert abs(mean(values.values())-r['all']['paired'][pair][0])<.00011
    out['omit_recipient_'+pair]={m:round(mean(v for k,v in values.items() if k!=m),3) for m in eligible}
text=json.dumps(out,sort_keys=True,indent=2)+'\n'
dest=HERE/'accounting.json'
if sys.argv[1:]==['--write']:
    with dest.open('x',encoding='utf8',newline='\n') as f:
        f.write(text)
else:
    assert __debug__ and not sys.argv[1:] and dest.read_text(encoding='utf8')==text
print('Verified decomposition of panel constraint versus direct retrieval')
