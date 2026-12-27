"""Post hoc paired diagnostics. Record the observable chain, never infer private reasoning."""
from pathlib import Path
import csv
import json
import sys
from collections import Counter
from analyse import index, rows, read, ledger

def inspect(root):
    f=read(root/'frozen.json')
    pkt={x['digest']:x for x in f['lineage']}
    training={(x['repo'],x['branch'],x['task']):x for x in f['training']}
    calls={x['id']:x for x in ledger(root/'calls.jsonl')}
    views={(x['repo'],x['task'],x['node'],x['arm']):x['inputs'] for x in f['assignments']}
    first=index(rows(root,'scores.csv','audit.json'))
    extras=rows(root,'repeats.csv','repeat-audit.json')
    grids=[first]+[index([x for x in extras if x['draw']==str(i)]) for i in [1,2]]
    def slot(x):
        record=pkt[x['digest']]
        j=x['index']
        assert record['tasks'][j]==x['task']
        return record['tip'].split(' | ')[j]
    def tags(entries):
        return {slot(c).split()[-1] for c in entries}
    def diff(k,a,b):
        return [int(g[a][k]['ok'])-int(g[b][k]['ok']) for g in grids]
    def encoded(values):
        return '|'.join(str(v) for v in values)
    cost={}
    for arm in ['local','mesh','pool','direct']:
        branch='local' if arm in ('local','pool') else 'ring3'
        # Equate logical usage, charging common subexpressions to each counterfactual.
        train=[calls[x['request']] for x in f['training'] if x['branch'] in ('seed',branch) and x['owner']<3]
        test=[calls[x['request']] for x in first[arm].values() if x['node']!='3']
        assert len(train)==144 and len(test)==648
        cost[arm]=dict(learning=len(train),evaluation=len(test),
            input=sum(x['input'] for x in train+test),output=sum(x['output'] for x in train+test))
    details=[]
    for k,a in sorted(first['mesh'].items()):
        b=first['direct'][k]
        c=first['pool'][k]
        local=first['local'][k]
        selected=views[(*k,'mesh')]
        direct=views[(*k,'direct')]
        assert all(len(s['path'])<3 for s in direct)
        relayed=[s for s in selected if len(s['path'])==3]
        two={s['task'] for s in relayed}
        assert not two.intersection(x['task'] for x in direct)
        mutated=[]
        for x in selected:
            packet=pkt[x['digest']]
            if packet['r']!=1 or packet['owner']==k[2]:continue
            prior=training[(k[0],'local',x['task'])]
            previous=next(r for r in f['lineage'] if r['id']==prior['packet'])
            if slot(x)!=previous['tip'].split(' | ')[x['index']]:
                mutated.append(x)
        details.append(dict(repo=k[0],task=k[1],node=k[2],target=a['target'],mesh=a['pred'],
            local=local['pred'],pool=c['pred'],direct=b['pred'],token_delta=int(a['input'])-int(local['input']),
            relay_sources=encoded(x['task'] for x in relayed),two_hop=bool(relayed),
            edited_foreign=encoded(x['task'] for x in mutated),changed_prompt=a['request']!=c['request'],
            new_support=a['target'] in tags(relayed)-tags(direct),
            vs_direct=encoded(diff(k,'mesh','direct')),vs_pool=encoded(diff(k,'mesh','pool')),
            vs_local=encoded(diff(k,'mesh','local'))))
    with (root/'chains.csv').open('w',encoding='utf8',newline='') as fh:
        out=csv.DictWriter(fh,fieldnames=list(details[0]))
        out.writeheader()
        out.writerows(details)
    def summarize(criterion,comparison):
        chosen=[r for r in details if criterion(r)]
        d=[list(map(int,r[comparison].split('|'))) for r in chosen]
        return dict(n=len(d),win_all=sum(min(v)>0 for v in d),loss_all=sum(max(v)<0 for v in d),
                    deltas=[sum(v[j] for v in d) for j in range(3)])
    diagnostics=dict(cost=cost,
        two_hop=summarize(lambda r:r['two_hop'],'vs_direct'),
        new_support=summarize(lambda r:r['new_support'],'vs_direct'),
        altered=summarize(lambda r:bool(r['edited_foreign']),'vs_pool'),
        close_tokens=summarize(lambda r:abs(r['token_delta'])<=2,'vs_local'),
        pooled_input_changed=summarize(lambda r:r['changed_prompt'],'vs_pool'))
    # Exploratory equal weight for observed classes within each repository.
    def balanced(g,constant=False):
        hits,counts=Counter(),Counter()
        for (repo,task,node),x in g.items():
            if node==3:continue
            key=(repo,x['target'])
            hits[key]+=int(x['target']=='Z') if constant else int(x['ok'])
            counts[key]+=1
        scores=[]
        for repo in sorted({r for r,_ in counts}):
            recalls=[hits[k]/n for k,n in counts.items() if k[0]==repo]
            scores.append(sum(recalls)/len(recalls))
        return round(100*sum(scores)/len(scores),2)
    diagnostics['balanced']={a:balanced(g) for a,g in first.items()}
    diagnostics['balanced']['always-Z']=balanced(first['mesh'],True)
    (root/'diagnostics.json').write_text(json.dumps(diagnostics,indent=2)+'\n',encoding='utf8',newline='\n')
    return diagnostics

if __name__=='__main__':
    print(inspect(Path(sys.argv[1] if len(sys.argv)>1 else '.work/study06')))
