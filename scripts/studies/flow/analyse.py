"""Pair on the original issue. Receivers, conditions and draws are never independent items."""
import csv
import hashlib
import itertools
import json
import random
import sys
from collections import Counter,defaultdict
from pathlib import Path

ARMS=['local','direct','mesh','pool','random','four']

def read(path):
    return json.loads(path.read_text(encoding='utf8'))

def ledger(path):
    return [json.loads(x) for x in path.read_text(encoding='utf8').splitlines() if x]

def rows(root,name,audit):
    raw=(root/name).read_text(encoding='utf8')
    assert hashlib.sha256(raw.encode()).hexdigest()==read(root/audit)['scores']
    return list(csv.DictReader(raw.splitlines()))

def index(xs):
    results=defaultdict(dict)
    for row in xs:
        k=(row['repo'],row['task'],int(row['node']))
        a=row['arm']
        if k in results[a]:raise ValueError('Duplicate cell')
        results[a][k]=row
    return results

def parts(table,subset):
    return {a:{k:x for k,x in rows.items() if subset(k)} for a,rows in table.items()}

def summarize(xs):
    xs=list(xs.values())
    n=len(xs)
    ok=sum(int(x['ok']) for x in xs)
    stat=dict(n=n,correct=ok,pct=round(100*ok/n,2),invalid=sum(x['valid']=='0' for x in xs),
              foreign=sum(int(x['foreign']) for x in xs),exposed=sum(x['foreign']!='0' for x in xs),
              relay=sum(int(x['maxhop'])>=2 for x in xs),inputs=sum(int(x['input']) for x in xs),
              outputs=sum(int(x['output']) for x in xs),other=sum(x['target']=='Z' for x in xs),
              other_ok=sum(x['target']=='Z' and x['ok']=='1' for x in xs))
    stat['avg_input']=round(stat['inputs']/n,2)
    return stat

def quantile(values,p):
    j=(len(values)-1)*p
    i=int(j)
    return round(values[i]+(values[i+1]-values[i])*(j-i),2)

def compare(draws,a,b):
    keys=set(draws[0][a])
    assert all(set(grid[a])==set(grid[b])==keys for grid in draws)
    group=defaultdict(Counter)
    wins=losses=changed=prompt_changed=0
    for grid in draws:
        for k in sorted(keys):
            x,y=grid[a][k],grid[b][k]
            assert x['target']==y['target']
            if x['request']==y['request']:assert x['pred']==y['pred']
            prompt_changed+=x['request']!=y['request']
            changed+=x['pred']!=y['pred']
            delta=int(x['ok'])-int(y['ok'])
            wins+=delta>0
            losses+=delta<0
            group[k[0]][k[1]]+=delta
    strata=[[v[i] for i in sorted(v)] for _,v in sorted(group.items())]
    assert all(len(s)==len(strata[0]) for s in strata)
    n=len(keys)*len(draws)
    repo=[sum(s) for s in strata]
    rng=random.Random(6106)
    pct=100/n
    boot=sorted(pct*sum(sum(rng.choices(s,k=len(s))) for s in strata) for _ in range(10000))
    cluster=sorted(pct*sum(rng.choices(repo,k=len(repo))) for _ in range(10000))
    flips=[sum(v*s for v,s in zip(repo,sign)) for sign in itertools.product([-1,1],repeat=len(repo))]
    return dict(pp=round((wins-losses)*pct,2),wins=wins,losses=losses,changed=changed,
                prompt_changed=prompt_changed,n=n,issues=sum(map(len,strata)),
                low=quantile(boot,.025),high=quantile(boot,.975),
                repo_low=quantile(cluster,.025),repo_high=quantile(cluster,.975),
                repo_sign_diagnostic=sum(abs(z)>=abs(wins-losses) for z in flips)/len(flips),
                by_repo=dict(zip(sorted(group),repo)))

def trace(root,grid):
    frozen=read(root/'frozen.json')
    records=ledger(root/'receipts.jsonl')
    packet={x['digest']:x for x in records}
    assert len(packet)==len(records)
    local,mesh={},{}
    for r in frozen['training']:
        if r['round']!=1 or r['owner']==3:continue
        key=(r['repo'],r['owner'],r['task'])
        if r['branch']=='local':local[key]=r
        if r['branch']=='ring3':mesh[key]=r
    assert len(local)==len(mesh)==72 and set(local)==set(mesh)
    outputs={x['id']:x['text'] for x in ledger(root/'calls.jsonl')}
    altered=set()
    for p in frozen['lineage']:
        if p['r']!=1 or p['branch']!='ring3':continue
        baseline=next(x for x in frozen['lineage'] if x['r']==1 and x['owner']==p['owner'] and x['repo']==p['repo'] and x['branch']=='local')
        for j,(a,b) in enumerate(zip(p['tip'].split(' | '),baseline['tip'].split(' | '))):
            if a!=b:altered.add((p['digest'],j))
    used_edits=received_edits=relay_slots=foreign_slots=0
    paths=Counter()
    for r in frozen['assignments']:
        if r['arm']!='mesh':continue
        edited=False
        for c in r['inputs']:
            path=c['path']
            assert path[-1]==r['node'] and 3 not in path and c['digest'] in packet
            paths['>'.join(str(x) for x in path)]+=1
            if len(path)>1:foreign_slots+=1
            if len(path)>2:relay_slots+=1
            if (c['digest'],c['index']) in altered and len(path)>1:
                received_edits+=1
                edited=True
        used_edits+=edited
    return dict(practice_local=sum(x['ok'] for x in local.values()),practice_mesh=sum(x['ok'] for x in mesh.values()),
       practice_different=sum(outputs[local[k]['request']]!=outputs[mesh[k]['request']] for k in local),
       altered_cards=len(altered),selected_foreign_altered_slots=received_edits,tests_with_foreign_altered=used_edits,
       foreign_slots=foreign_slots,relay_slots=relay_slots,paths=paths,transfer_events=len(frozen['events']),
       selected_four_from_sol=sum(c['path'][0]==3 for r in frozen['assignments'] if r['node']!=3 and r['arm']=='four' for c in r['inputs']),
       selected_sol_from_qwen=sum(c['path'][0]!=3 for r in frozen['assignments'] if r['node']==3 and r['arm']=='four' for c in r['inputs']))

def analyse(root):
    data=index(rows(root,'scores.csv','audit.json'))
    native=parts(data,lambda k:k[2]==3)
    primary=parts(data,lambda k:k[2]<3)
    assert all(len(primary[a])==648 for a in ARMS)
    assert len(native['four'])==len(native['local'])==24
    m={a:summarize(primary[a]) for a in ARMS}
    pairs=[('mesh','local'),('mesh','pool'),('mesh','direct'),('mesh','random'),('four','mesh'),('pool','local'),('direct','local')]
    contrasts={a+'-'+b:compare([primary],a,b) for a,b in pairs}
    by_node={i:{a:summarize(parts(primary,lambda k:k[2]==i)[a]) for a in ARMS} for i in range(3)}
    by_repo={r:{a:summarize(parts(primary,lambda k:k[0]==r)[a]) for a in ARMS} for r in sorted({k[0] for k in primary['mesh']})}
    extra=rows(root,'repeats.csv','repeat-audit.json')
    draws=[primary]+[index([x for x in extra if int(x['draw'])==d]) for d in (1,2)]
    repeats={a+'-'+b:compare(draws,a,b) for a,b in pairs[:3]}
    repeated_correct=[{a:sum(int(x['ok']) for x in g[a].values()) for a in ('mesh','local','pool','direct')} for g in draws]
    calls=ledger(root/'calls.jsonl')+ledger(root/'repeats.jsonl')
    usage={model:dict(responses=len(xs),inputs=sum(x['input'] for x in xs),outputs=sum(x['output'] for x in xs))
        for model in sorted({x['model'] for x in calls}) if (xs:=[r for r in calls if r['model']==model])}
    out=dict(totals=m,contrasts=contrasts,by_node=by_node,by_repo=by_repo,
      native={a:summarize(native[a]) for a in ('local','four')},repeated=repeats,
      correct_by_draw=repeated_correct,flow=trace(root,primary),usage=usage)
    if (root/'ablate-audit.json').exists():
        diagnostic=index(rows(root,'ablate.csv','ablate-audit.json'))
        full={**primary,**diagnostic}
        pairs=[('mesh-verified','local-verified'),('mesh-verified','mesh'),
               ('local-verified','local'),('mesh','none'),('local','none')]
        out['posthoc']={
            'correct':{a:sum(int(x['ok']) for x in g.values()) for a,g in diagnostic.items()},
            'inputs':{a:sum(int(x['input']) for x in g.values()) for a,g in diagnostic.items()},
            'contrasts':{a+' vs '+b:compare([full],a,b) for a,b in pairs},
            'count':read(root/'ablate-audit.json')['count']}
    (root/'results.json').write_text(json.dumps(out,indent=2)+'\n',encoding='utf8',newline='\n')
    return out

if __name__=='__main__':
    results=analyse(Path(sys.argv[1] if len(sys.argv)>1 else '.work/study06'))
    for label,values in results['totals'].items():print(label,values)
    for label,values in results['contrasts'].items():print(label,values['pp'],values['low'],values['high'])
    print('practice and network',results['flow'])
    print('draws',results['correct_by_draw'])
