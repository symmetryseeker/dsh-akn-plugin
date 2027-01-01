"""Source-paired analysis. Reconstruct every routing decision without using its grade."""
from collections import Counter, defaultdict
from hashlib import sha256
import json
from pathlib import Path
from statistics import mean, stdev
from math import atan, cos, fsum, pi, sqrt
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from vote_replay import require, compare

MODELS = ['Opus','Sonnet','Flash','GPT-3.5','GPT-4o','Llama']
REVIEWERS = [[2,4,5],[2,4,5],[0,4,5],[0,2,5],[0,2,5],[0,2,4]]
DOMAINS = ['locations','names','news','records','years']
CONTROLS = 'PCE'


def file(name):
    return (HERE/name).read_text(encoding='utf8')


def select(p,c,j):
    x,y = p[j],c[j]
    if not x or not y or x==y:
        return ('C' if y else 'P' if x else '-')*4
    peers = REVIEWERS[j]

    def pick(ballots):
        return 'P' if sum((ballots[k]==x)-(ballots[k]==y) for k in peers)>0 else 'C'

    candidates = [('C',y), ('P',x)]+[(str(k),p[k]) for k in peers if p[k]]
    counts = Counter(k for _,k in candidates)
    winner = max(candidates,key=lambda z:counts[z[1]])[0]
    return pick(p)+pick(c)+winner+('P' if p[peers[0]]==x else 'C')


def records():
    decisions = file('choices.txt').splitlines()
    left,right = [list(map(json.loads,file(f+'.jsonl').splitlines())) for f in ('signals','grades')]
    require(len(decisions)==8519 and len(left)==1029, 'incorrect panel size')
    seen = set()
    for n,(a,b) in enumerate(zip(left,right,strict=True)):
        item,group,domain,p,vs = a
        _,_,_,gp,gs = b
        require(a[:3]==b[:3] and item==n and domain in DOMAINS, 'item mismatch')
        require(len(vs)==(4 if domain in ('names','locations') else 11)
                and sum(g[-1] for g in gs)==1, 'bad variant distribution')
        for (i,c,token),(k,gc,original) in zip(vs,gs,strict=True):
            require(k==i and i not in seen and 0<=i<8519 and original in (0,1), 'bad row identity')
            seen.add(i)
            require(len(p)==len(c)==len(gp)==len(gc)==len(token)==6 and not set(gp+gc)-set('01'),
                    'invalid panel')
            require(decisions[i]==''.join(select(p,c,j) for j in range(6)), 'routing mismatch')
            for j,model in enumerate(MODELS):
                require((p[j] or gp[j]=='0') and (c[j] or gc[j]=='0'),'missing correct')
                require(token[j] in ('PC' if j>=3 else '-'),'calibration mismatch')
                score = {'P':int(gp[j]), 'C':int(gc[j]), '-':0}
                score.update({str(q):int(gp[q]) for q in REVIEWERS[j]})
                arms = {'P':'P','C':'C',**dict(zip('DEOF',decisions[i][4*j:4*j+4],strict=True))}
                if j>=3:
                    arms['T']=token[j]
                values = {arm:score[key] for arm,key in arms.items()}
                for control in CONTROLS:
                    values['gain'+control] = int(values['D']>values[control])
                    values['loss'+control] = int(values['D']<values[control])
                values['request'] = int(bool(p[j] and c[j] and p[j]!=c[j]))
                values['missingP'] = int(not p[j])
                values['missingC'] = int(not c[j])
                values['missingD'] = int(arms['D']=='-')
                values['keepP'] = int(arms['D']=='P')
                yield model,group,item,domain,original,30 if original else 30//(len(vs)-1),values
    require(len(seen)==8519,'lost rows')


def tail(effect):
    """Integrate directly for small upper tails at 797 degrees of freedom."""
    df = len(effect)-1
    t = (mean(effect)-1)*sqrt(len(effect))/stdev(effect)

    def integrate(lo):
        n = 65536
        step = (pi/2-lo)/n
        inner = fsum((4 if i%2 else 2)*cos(lo+i*step)**(df-1) for i in range(1,n))
        return (cos(lo)**(df-1)+inner)*step/3

    return integrate(atan(t/sqrt(df)))/(2*integrate(0))


def analyse():
    bins = {m:defaultdict(Counter) for m in MODELS}
    counts = {m:Counter() for m in MODELS}
    for m,g,i,domain,orig,weight,v in records():
        counts[m].update(v)
        for key in (('all',g),('original' if orig else 'altered',g),('item',i),(domain,g)):
            acc = bins[m][key]
            acc['total']+=weight
            for arm,value in v.items():
                acc[arm]+=weight*value
    out = {}
    for m,table in bins.items():
        summaries = {}
        for cut in ['all','original','altered','item']+DOMAINS:
            cells = [r for (group,_),r in table.items() if group==cut]
            require(len(cells)==({'item':1029,'records':9,'news':238}.get(cut,
                    200 if cut in DOMAINS else 798)), 'wrong cluster count')
            require(all(r['total']>0 for r in cells), 'zero weight')
            summaries[cut] = {key:round(mean(100*r[key]/r['total'] for r in cells),7)
                              for key in cells[0] if key!='total'}
        summaries['tenPercentAltered'] = {k:round((9*v+summaries['altered'][k])/10,6)
                                          for k,v in summaries['original'].items()}
        tests = {}
        for control in CONTROLS:
            effect = [100*(row['D']-row[control])/row['total']
                      for (cut,_),row in table.items() if cut=='all']
            t = compare(effect,1)
            if t['p'] is not None and t['p']<1e-8:
                t['p'] = float(f'{tail(effect):.8g}')
            t['adjusted'] = None if t['p'] is None else float(f"{min(1,18*t['p']):.8g}")
            t['passed'] = t['p'] is not None and t['p']<.05/18
            tests[control]=t
        out[m] = {'accuracyAndRates':summaries,'rawCounts':dict(counts[m]),'tests':tests}
    passed = sum(t['passed'] for r in out.values() for t in r['tests'].values())
    return {'models':out, 'passed':passed, 'joint':passed==18, 'sources':798, 'items':1029,
            'rows':8519, 'digests':{k:sha256(file(k).encode()).hexdigest()
                                     for k in ('choices.txt','signals.jsonl','grades.jsonl')}}


if __name__ == '__main__':
    data=analyse()
    raw=json.dumps(data,sort_keys=True,indent=2,allow_nan=False)+'\n'
    if '--check' in sys.argv:
        require(file('summary.json')==raw,'different results')
    else:
        (HERE/'summary.json').write_text(raw,encoding='utf8',newline='\n')
    print(data['passed'],'of 18 prespecified comparisons passed')
    for name,v in data['models'].items():
        t=v['accuracyAndRates']['all']
        print(name, ' '.join(k+'='+str(round(t[k],2)) for k in 'PCDEOFT' if k in t),
              {k:a['adjusted'] for k,a in v['tests'].items()})
