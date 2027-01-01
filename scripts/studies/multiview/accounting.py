"""Reconcile only the preregistered choices. No refitting or extra tests."""
from collections import Counter
import json
from pathlib import Path
from statistics import mean
import sys

HERE=Path(__file__).resolve().parent
read=lambda f:json.loads((HERE/f).read_bytes())
lock=read('inputs.json')
pred=read('blind.json')['result']
y=read('targets.json')
stats=read('summary.json')
tasks={}
for t in lock['datasets']:
    name=t['name']
    row=pred[name]
    frozen=row['choices'][t['counts'][2]:]
    views=len(row['plans'])
    size=len(frozen)*views
    counts=Counter()
    for panel,label in zip(frozen,y[name],strict=True):
        for o,p,a,f,s,k,z,c in panel:
            counts.update(extra_fix=int(a==label!=f and o!=label),
                          lost_fix=int(f==label!=a and o!=label),
                          rescued_first=int(a==label!=f and o==label),
                          displaced_first=int(f==label!=a and o==label),
                          changed=int(a!=f),corrected=int(o!=label==a),damaged=int(o==label!=a))
    base=stats['levels'][name]
    def diff(l,r):
        return base[l]['utility']-base[r]['utility']
    terms={'more_corrections':1000*(counts['extra_fix']-counts['lost_fix'])/size,
           'more_damage':1500*(counts['displaced_first']-counts['rescued_first'])/size,
           'weight':diff('A','F'),'sources':diff('F','S'),'static_vs_private':diff('S','P'),
           'total':diff('A','P')}
    assert abs(terms['more_corrections']-terms['more_damage']-terms['weight'])<1e-6
    assert abs(terms['weight']+terms['sources']+terms['static_vs_private']-terms['total'])<1e-6
    assert abs((counts['corrected']*1000-counts['damaged']*1500)/size-2.25-diff('A','O'))<1e-6
    tasks[name]=dict(terms=terms,decisions=size,counts=counts,weights=[p['A']['w'] for p in row['plans']])
out={'tasks':tasks,'means':{k:mean(v['terms'][k] for v in tasks.values()) for k in terms}}
assert sum(r['decisions'] for r in tasks.values())==12500
payload=json.dumps(out,indent=2,sort_keys=True)+'\n'
dest=HERE/'accounting.json'
if sys.argv[1:]==['--write']:
    with dest.open('x',encoding='utf8',newline='\n') as f:
        f.write(payload)
else:
    assert __debug__ and not sys.argv[1:] and dest.read_text(encoding='utf8')==payload
print('Verified 12,500 paired actions and contribution identities',out['means'])
