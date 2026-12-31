"""Reproduce choices independently, then grade paired decisions by connected group."""
import csv
from collections import Counter, defaultdict
from itertools import combinations, permutations
import json
from math import sqrt
from pathlib import Path
from statistics import mean, stdev
import sys

HERE=Path(__file__).resolve().parent
NAMES='OMDRFUA'
ARMS=[*NAMES,'K','T','private','mixed']
PAIRS=['A-D','A-M','A-O','mixed-private','A-F','A-T','A-U','A-R','A-K','D-O','U-D','F-O']
records=json.loads((HERE/'panels.json').read_bytes())
manifest=json.loads((HERE/'inputs.json').read_bytes())
with (HERE/'choices.csv').open(newline='') as f:
    lines=list(csv.DictReader(f))
assert __debug__ and len(lines)==len(records['test'])==844
valid=records['valid']
common=[(i,x,y) for i in range(10) for x,y in combinations([k for k in range(i//5*5,i//5*5+5) if i!=k],2)]
mixed=[(i,x+5,y+10) for i in range(5,10) for x,y in permutations([k for k in range(5,10) if i!=k],2)]
private=[(i,i+5,i+10) for i in range(5,10)]


def choose(row,t,nn,codes):
    line=lines[row]
    assert int(line['row'])==row
    counts=Counter(x for _,x in nn)
    advice,n=counts.most_common(1)[0]
    assert (advice,n)==(int(line['K']),int(line['support']))
    assert len(nn)==len({valid[i][1] for i,_ in nn})==7
    assert all(valid[i][0]==t for i,_ in nn)
    ok=lambda x:x>0 if t in ('buy','rest') else x in (1,2)
    assert ok(advice)
    rank=[sum(h[i] for u,_,h in valid if t==u) for i in range(10)]
    choices={a:[] for a in ARMS}
    for kind,panels in [('common',common),('private',private),('mixed',mixed)]:
        for idx,ids in enumerate(panels):
            answers=[codes[j] for j in ids]
            survivors=[i for i,x in enumerate(answers) if ok(x)]
            majority=int(answers[1]==answers[2]!=answers[0])
            hard=survivors[0] if survivors and 0 not in survivors and len({answers[i] for i in survivors})==1 else 0
            loose=answers.index(advice) if advice in answers else hard
            selected=loose if n>=5 else hard
            if kind=='common':
                order=lambda k:(-rank[ids[k]],ids[k])
                ranked=min(range(3),key=order)
                filt=min(survivors,key=order,default=0)
                for arm,pick in zip(NAMES,[0,majority,hard,ranked,filt,loose,selected],strict=True):
                    assert pick==int(line[arm][idx])
                    choices[arm].append(ids[pick])
            else:
                assert selected==int(line[kind][idx])
                choices[kind].append(ids[selected])
    return choices,advice,n


# No test reference or test score is passed into choice reconstruction.
decoded=[choose(i,t,nn,[x[0] for x in cells]) for i,(t,_,nn,cells,_) in enumerate(records['test'])]
buckets=defaultdict(lambda:defaultdict(lambda:defaultdict(list)))
flow=Counter()
f1=defaultdict(lambda:defaultdict(Counter))
for (t,g,nn,cells,gold),(p,k,n) in zip(records['test'],decoded,strict=True):
    assert all((code==gold)==hit for code,hit,_ in cells)
    for j,(i,x,y) in enumerate(common):
        first=cells[i][1]
        hard=p['D'][j]
        actual=p['A'][j]
        flow['panels']+=1
        if n>=5:
            flow['strong']+=1
            flow['strong_reject_correct']+=int(first and cells[i][0]!=k)
            flow['strong_missing']+=int(all(cells[h][0]!=k for h in [i,x,y]))
        invalid=cells[i][0]==0 or (t not in ('buy','rest') and cells[i][0]>2)
        if invalid:
            flow['invalid']+=1
            flow['invalid_correct']+=first
        if actual!=hard:
            flow['changed_vs_D']+=1
            flow['rescued_vs_D']+=int(cells[actual][1]>cells[hard][1])
            flow['damaged_vs_D']+=int(cells[actual][1]<cells[hard][1])
        if not first and (cells[x][1] or cells[y][1]):
            flow['recoverable']+=1
            flow['missed']+=1-cells[actual][1]
    for a in ARMS:
        panels=private if a=='private' else mixed if a=='mixed' else common
        for j,ids in enumerate(panels):
            i=ids[0]
            first=cells[i][1]
            if a in ('K','T'):
                code=k if a=='K' or n>=5 else cells[i][0]
                hit=int(code==gold)
                tokens=0 if a=='K' else cells[i][2]
            else:
                code,hit,_=cells[p[a][j]]
                tokens=sum(cells[q][2] for q in (ids[:1] if a=='O' else ids))
            gain,loss=int(hit>first),int(hit<first)
            cost=0 if a in ('O','K','T') else 2.25
            values=(1000*gain-1500*loss-cost,hit,gain,loss,tokens)
            for key in ('all',t,manifest['models'][i]):
                buckets[key][a][g].append(values)
            if t in ('abt','beer','itunes'):
                cm=f1[t][a]
                cm['TP']+=int(code==gold==1)
                cm['FP']+=int(code==1 and gold!=1)
                cm['FN']+=int(code!=1 and gold==1)


def avg(v):
    return sum(v)/len(v)


def contrast(a,b,z=1.96):
    assert a.keys()==b.keys()
    delta=[a[g]-b[g] for g in a]
    m=mean(delta)
    width=z*stdev(delta)/sqrt(len(a))
    return [round(v,4) for v in (m,m-width,m+width)]


def report(key,arms):
    result={'groups':len(arms['O']),'metrics':{},'paired':{}}
    by={}
    for a,groups in arms.items():
        grouped={g:[avg(x) for x in zip(*rows)] for g,rows in groups.items()}
        by[a]={g:x[0] for g,x in grouped.items()}
        macro=[round(avg(x),6) for x in zip(*grouped.values())]
        micro=round(avg([x[0] for rows in groups.values() for x in rows]),6)
        result['metrics'][a]=dict(zip(['utility','accuracy','gain','loss','tokens','micro'],[*macro,micro]))
        if key in f1:
            cm=f1[key][a]
            tp=2*cm['TP']
            result['metrics'][a]['micro_f1']=round(tp/max(1,tp+cm['FP']+cm['FN']),6)
    for pair in PAIRS:
        a,b=pair.split('-')
        if a in by and b in by:
            result['paired'][pair]=contrast(by[a],by[b])
    if key in manifest['models']:
        result['safety']=contrast(by['A'],by['O'],2.8071)
    return result


result={key:report(key,groups) for key,groups in buckets.items()}
assert result['all']['groups']==405
result['flow']=flow
effects=result['all']['paired']
result['primary']=all(effects[k][1]>10 for k in PAIRS[:3])
result['safety']=all(result[m]['safety'][1]>=-10 for m in manifest['models'])
result['secondary']=[]
if result['primary']:
    for key in PAIRS[3:7]:
        if effects[key][1]<=10:
            break
        result['secondary'].append(key)
payload=json.dumps(result,indent=2,sort_keys=True)+'\n'
dest=HERE/'summary.json'
if sys.argv[1:]==['--write']:
    with dest.open('x',encoding='utf8',newline='\n') as f:
        f.write(payload)
else:
    assert not sys.argv[1:] and dest.read_text(encoding='utf8')==payload
print('All choices agreed. Cluster-weighted paired differences',effects)
print('Primary, safety, sequential passes',result['primary'],result['safety'],result['secondary'])
