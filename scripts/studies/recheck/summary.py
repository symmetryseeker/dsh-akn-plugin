"""Human-readable denominators for the predeclared outcomes and diagnostics."""
import csv
import json
from pathlib import Path
from io import StringIO

HERE=Path(__file__).resolve().parent
results=json.loads((HERE/'results.json').read_bytes())['panels']
limits=json.loads((HERE/'limits.json').read_bytes())
out=StringIO()
csvout=csv.writer(out,lineterminator='\n')
csvout.writerow(['dataset','arm','accuracy_pct','fixes_per_1000','harms_per_1000',
                 'changes_per_1000','peer_pct','utility_per_1000','fixes_per_six_checks',
                 'D_minus_arm','lower95','upper95','positive','negative','above10',
                 'p','holm','min_leave_one','holm_and_effect_pass',
                 'D_minus_arm_euclidean','D_minus_arm_5nn','D_minus_arm_weighted7',
                 'D_minus_arm_manhattan','D_minus_arm_stay','D_minus_arm_switch'])
unit=64*6144
for name,panel in results.items():
    for k in 'DRBHKTF':
        row=[name,k]
        row.extend(panel['counts'][field][k]*scale/unit for field,scale in
                   zip(('correct','fixes','harms','changes','peers','value'),(100,1000,1000,1000,100,1)))
        row.append(sum(l['fixed'][k] for l in limits[name])/(64*96) if k in 'DRBH' else '')
        if k in panel['tests']:
            t=panel['tests'][k]
            row.extend([t['mean'],*t['interval'],t['positive'],t['negative'],t['above10'],
                        t['p'],t['holm'],t['minLeaveOne'],t['met']])
            row.extend((v['D']-v[k])/scale for v,scale in
                       zip([*panel['algorithms'],panel['stay'],panel['switch']],
                           [unit//4]*4+[3*unit//4,unit//4]))
        else:
            row.extend(['']*16)
        assert len(row)==25
        csvout.writerow(row)
(HERE/'summary.csv').write_text(out.getvalue(),encoding='utf8',newline='\n')
