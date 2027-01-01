"""Paired batch contrasts for the fixed review budget. No raw targets needed."""
import csv
from hashlib import sha256
import json
from pathlib import Path
import sys

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from vote_replay import compare,require

NAMES=['DenseNet','r_low_acc','PreResNet','ResNet']
ARMS='CGLQFUAD'
PRIMARY='CGLQ'


def score(rows):
    for r in rows:
        require(0<=r['eligible']<=100,'eligibility')
        for arm in 'DQLA':
            n=r[arm+'Reads']
            require(n==(min(5,r['eligible']) if arm in 'DQ' else 5),'read cap')
            require(47*n<=r[arm+'Votes']<=63*n,'panel size')
        common=r['sharedRequests']
        require(0<=common<=r['DReads'] and 2*r['DReads']-common<=r['eligible'],'request overlap')
        require(r['gainQ']+r['lossQ']<=2*(r['DReads']-common),'mismatched review positions')
        for arm in ARMS:
            h=r[arm+'Held']
            require(0<=h<=(r[arm+'Reads'] if arm in 'DQ' else 0),'hold')
            require(0<=r[arm+'OK']<=100-h,'outcome')
        for arm in PRIMARY:
            win,loss=r['gain'+arm],r['loss'+arm]
            require(0<=win<=min(100-r[arm+'OK'],r['DOK']) and 0<=loss<=min(100-r['DOK'],r[arm+'OK']),
                    'transition count')
            require(win-loss==r['DOK']-r[arm+'OK'],'mismatched transitions')
            require(win+loss<=r['DReads']+(0 if arm in 'CG' else r[arm+'Reads']),'outside scheduled positions')
        require(0<=r['UOK']-r['DOK']<=r['DHeld'],'third answer')
    def total(k):
        return sum(r[k] for r in rows)
    result={}
    for arm in ARMS:
        ok,held=total(arm+'OK'),total(arm+'Held')
        wrong=10000-ok-held
        source='D' if arm=='U' else arm
        result[arm]={'correct':ok,'wrong':wrong,'held':held,'accuracyPct':ok/100,
                     'unpricedPer1000':(ok-2*wrong)/10,
                     'panels':total(source+'Reads') if source in 'DQLA' else 0,
                     'panelVotes':total(source+'Votes') if source in 'DQLA' else 0,
                     'peerPositions':0 if arm in 'CL' else 30000}
    tests={}
    for arm in PRIMARY:
        # Each 100-item batch count difference is already a percentage point difference.
        t=compare([r['DOK']-r[arm+'OK'] for r in rows],.2)
        t['adjusted']=float(f"{min(1,16*t['p']):.9g}") if t['p'] is not None else None
        t['passed']=t['p'] is not None and t['p']<.05/16
        t['gain'],t['loss']=total('gain'+arm),total('loss'+arm)
        tests[arm]=t
    return {'eligible':total('eligible'),'arms':result,'tests':tests,
            'commonRequests':total('sharedRequests'),
            'requestBoundPctPoints':2*(total('DReads')-total('sharedRequests'))/100,
            'sameRequestBatches':sum(r['DReads']==r['sharedRequests'] for r in rows)}


def report():
    raw=(HERE/'batches.csv').read_text(encoding='utf8')
    all_rows=[{k:int(v) for k,v in row.items()} for row in csv.DictReader(raw.splitlines())]
    require([(r['model'],r['batch']) for r in all_rows]==[divmod(i,100) for i in range(400)],'roster')
    groups={m:score(all_rows[100*j:100*j+100]) for j,m in enumerate(NAMES)}
    passed={k:sum(g['tests'][k]['passed'] for g in groups.values()) for k in PRIMARY}
    return {'receivers':groups,'passed':passed,'joint':sum(passed.values())==16,
            'batchDigest':sha256(raw.encode()).hexdigest(),'frozen':json.loads((HERE/'lock.json').read_bytes())}


if __name__=='__main__':
    outcome=report()
    s=json.dumps(outcome,indent=2,sort_keys=True,allow_nan=False)+'\n'
    if '--check' in sys.argv:
        require((HERE/'summary.json').read_text(encoding='utf8')==s,'report mismatch')
    else:
        (HERE/'summary.json').write_text(s,encoding='utf8',newline='\n')
    for model,group in outcome['receivers'].items():
        print(model,group['eligible'], ' '.join(k+'='+str(v['accuracyPct']) for k,v in group['arms'].items()))
        for arm,t in group['tests'].items():
            print(arm,t['delta'],[round(x,3) for x in t['ci95']] if t['ci95'] else None,t['adjusted'],
                  t['gain'],t['loss'],t['positive'],t['equal'],t['negative'])
    print(outcome['passed'])
