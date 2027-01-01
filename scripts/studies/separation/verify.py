"""Independent signed dynamic program. Does not read any targets or scored batches."""
from collections import defaultdict
import csv
from fractions import Fraction
import hashlib
import json
from math import sqrt
from pathlib import Path
import sys

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from vote_replay import require, student_p


def frontier(caps):
    # All signed outcomes are admitted. For fixed sum retain the two smallest
    # distinct sums of squares: at most one can have zero sample variance.
    states={0:[0]}
    for negative,positive in caps:
        nxt=defaultdict(set)
        for subtotal,qs in states.items():
            for gain in range(-negative,positive+1):
                for q in qs:
                    nxt[subtotal+gain].add(q+gain**2)
        states={s:sorted(vals)[:2] for s,vals in nxt.items()}
    return states


def verify(caps, r):
    n=len(caps)
    scores={}
    for total,qs in frontier(caps).items():
        if total<=20:
            continue
        for q in qs:
            if q*n<=total**2:
                continue
            scores[total]=(Fraction((n-1)*(total-20)**2,n*q-total**2),q)
            break
    size=sum(a for _,a in caps)
    require(r['opportunities']==10000 and r['gainCap']==size and
            r['activeBatches']==sum(a>0 for _,a in caps) and r['meanCapPP']==size/100,'capacities')
    for key,k in [('firstAboveLower',2794087),('firstAboveUpper',2794088)]:
        first=min((s for s,(ratio,_) in scores.items() if ratio>Fraction(k,10**6)**2),default=None)
        require(r[key]==first,'first possible sum')
    if not scores:
        require(r['peak'] is None and r['tUpper'] is None and r['status']=='mean-blocked','blocked')
        return
    best=max(scores,key=lambda x:(scores[x][0],-x))
    ratio,q=scores[best]
    p=r['peak']
    require(best==p['sum'] and q==int(p['squares']),'extremizer')
    require(ratio==Fraction(int(p['numerator']),int(p['denominator'])),'T squared')
    require(abs(sqrt(ratio)-r['tUpper'])<5.1e-8,'T')
    require(r['status']==('open' if student_p(sqrt(ratio),99)<.05/16 else 'test-blocked'),'decision')


def main():
    raw=(HERE/'capacities.csv').read_text(encoding='utf8')
    rows=[{k:int(v) for k,v in row.items()} for row in csv.DictReader(raw.splitlines())]
    report=json.loads((HERE/'summary.json').read_bytes())
    require(report['digest']==hashlib.sha256(raw.encode()).hexdigest(),'digest')
    require(report['design']==dict(batchSize=100,marginBps=20,
                                   criticalMicros=dict(lower=2794087,upper=2794088)),'design')
    require(student_p(2.794087,99)>.05/16>student_p(2.794088,99),'critical value')
    require([(r['model'],r['batch']) for r in rows]==[divmod(i,100) for i in range(400)],'roster')
    for j,name in enumerate(['DenseNet','r_low_acc','PreResNet','ResNet']):
        group=rows[100*j:100*j+100]
        schedules=[(2*(r['requests']-r['overlap']),)*2 for r in group]
        answers=[(r['different']-r['qHeld'],r['different']-r['dHeld']) for r in group]
        for stage,caps in [('schedule',schedules),('answers',answers)]:
            verify(caps,report['models'][name][stage])
    print('Independent signed dynamic program verified all eight envelopes and the critical bracket')


if __name__=='__main__':
    main()
