"""Post-score arithmetic, holding all chosen fragments and masks fixed."""
from collections import Counter
from hashlib import sha256
from audit import HERE,read,wire,WINDOW
import sys,json


def envelope_floor(high,low):
    # At most one prefix and one refinement group per peer packet.
    # The first prefix precedes all refinements on that link.
    assert high>=low>=0
    return max(high,low+int(low>0))


def reconcile(task,stats,trace):
    name=task['name']
    rows=read('panels/'+name+'.json')['messages']
    floor=ordered=groups=0
    channels=[]
    for i,r in enumerate(trace['receivers']):
        batches=Counter()
        last={}
        for start in range(0,len(rows),WINDOW):
            active=set()
            for row in rows[start:start+WINDOW]:
                path=wire(row[i],r['other'],row,sha256())[2][1]
                active.update(path)
            batches.update(active)
            for op in active:
                last[op]=start
        for peer in (0,1):
            high,low=batches[3*peer+1],batches[3*peer+2]
            floor+=envelope_floor(high,low)
            groups+=high+low
            # If prefix groups retain their original order, any refinement of
            # the final active prefix requires another packet on this link.
            final=bool(low and last[3*peer+2]==last[3*peer+1])
            ordered+=high+int(final)
            channels.append([high,low,final])
    a=stats['cost']['serial']
    b=stats['cost']['pipeline']
    assert groups==b['masks'] and floor<=ordered<=b['requests']
    recovered=a['payload']-b['payload']
    masks=b['mask_bytes']-a['mask_bytes']
    extra=b['requests']-a['requests']
    assert recovered-masks-84*extra==a['bytes']-b['bytes']
    fixed=b['payload']+b['mask_bytes']
    # Strict inequality. Equality at exactly 10% saved is a failure.
    budget=(9*a['bytes']-10*fixed-1)//840
    assert (b['requests']<=budget)==(10*b['bytes']<9*a['bytes'])
    return dict(channels=channels,request_floor=floor,ordered_floor=ordered,allowed=budget,observed=b['requests'],
                possible=floor<=budget,decision_savings=recovered,added_masks=masks,
                added_envelopes=84*extra,ceiling=1-(fixed+84*floor)/a['bytes'])


def main():
    stats=read('summary.json')
    frames=read('frames.json')
    d={t['name']:reconcile(t,stats['data'][t['name']],frames[t['name']]) for t in read('inputs.json')['tasks']}
    assert sum(x['observed']<=x['allowed'] for x in d.values())==stats['effects']['primary']['over']
    return dict(details=d,possible=sum(x['possible'] for x in d.values()),
                ordered_possible=sum(x['ordered_floor']<=x['allowed'] for x in d.values()),
                totals={k:sum(x[k] for x in d.values()) for k in ['decision_savings','added_masks','added_envelopes']})


if __name__=='__main__':
    assert __debug__ and sys.argv[1] in ('--check','--write')
    result=main()
    dest=HERE/'budget.json'
    blob=json.dumps(result,sort_keys=True,indent=2)+'\n'
    if sys.argv[1]=='--write':
        with dest.open('x',encoding='utf8',newline='\n') as f:
            f.write(blob)
    assert dest.read_text(encoding='utf8')==blob
    print(result['totals'],'max possible',result['possible'])
    print({k:[d['observed'],d['request_floor'],d['allowed']] for k,d in result['details'].items() if d['observed']>d['allowed']})
