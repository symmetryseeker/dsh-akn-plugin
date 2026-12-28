"""Score the precommitted panel. Standard library only. Keep assertions enabled."""
from collections import Counter
from fractions import Fraction as F
from hashlib import sha256
from math import comb
from random import Random
from statistics import mean
import gzip
import json
import sys
from prepare import HERE, WORK, write

TESTS = ('GS','GP','GR','SP')
NAMES = ['mean','five','median','weighted']


def cell(triples, labels, classes):
    assert len(triples) == len(labels) and labels
    counts = Counter()
    for (p,s,l),y in zip(triples,labels):
        assert all(0 <= x < classes for x in (p,s,l,y))
        g = p if p == l else s
        counts['P'] += p == y
        counts['protect'] += p == l
        for key,v in [('G',g), ('S',s)]:
            counts[key+'gain'] += p != y and v == y
            counts[key+'loss'] += p == y and v != y
            counts[key+'change'] += v != p
    return dict(n=len(labels),**counts)


def metrics(a):
    # R retains a uniform subset of P/S disagreements, fixing its conditional change count.
    rate = F(1000,a['n'])
    out = {'P_acc':rate*a['P']/10, 'protect':rate*a['protect']}
    for arm in ('G','S'):
        w,l,c = (rate*a[arm+k] for k in ('gain','loss','change'))
        out.update({arm+'gain':w,arm+'loss':l,arm+'change':c,
                    arm+'V':w-F(3,2)*l-c/100-1,
                    arm+'_acc':out['P_acc']+(w-l)/10})
    f = F(a['Gchange'],a['Schange']) if a['Schange'] else F(0)
    for k in ('gain','loss','change'):
        out['R'+k] = f*out['S'+k]
    out['RV'] = f*(out['SV']+1)-1
    out['R_acc'] = out['P_acc']+(out['Rgain']-out['Rloss'])/10
    out['saved'] = out['Sloss']-out['Gloss']
    out['forgone'] = out['Sgain']-out['Ggain']
    out['GS'] = out['GV']-out['SV']
    out['GP'] = out['GV']
    out['GR'] = out['GV']-out['RV']
    out['SP'] = out['SV']
    assert out['GS'] == F(3,2)*out['saved']-out['forgone']+(out['Schange']-out['Gchange'])/100
    assert out['Gchange']==out['Rchange'] and min(out['forgone'],out['saved'])>=0
    return out


def average(rows):
    return {k:mean(r[k] for r in rows) for k in rows[0]}


def tail(k):
    return F(sum(comb(18,i) for i in range(k,19)),2**18)


def inference(xs):
    assert len(xs)==18
    k = sum(x>10 for x in xs)
    rng = Random(4701)
    z = list(map(float,xs))
    boot = sorted(sum(z[rng.randrange(18)] for _ in range(18))/18 for _ in range(20000))
    left = [(sum(xs)-x)/17 for x in xs]
    return dict(mean=mean(xs),positive=sum(x>0 for x in xs),above10=k,p=tail(k),
                interval=[boot[499],boot[19499]],deletion=[min(left),max(left)])


def tests(tasks):
    results = {t:inference([v[t] for v in tasks.values()]) for t in TESTS}
    best = F(0)
    for i,k in enumerate(sorted(TESTS[1:],key=lambda k:results[k]['p'])):
        best = max(best,min(F(1),(3-i)*results[k]['p']))
        results[k]['holm'] = best
    for t,rep in results.items():
        rep['pass'] = (rep.get('holm',rep['p'])<F(1,20) and rep['mean']>10 and rep['deletion'][0]>0)
    return results


def tidy(value):
    if isinstance(value,dict):
        return {k:tidy(v) for k,v in value.items()}
    if isinstance(value,list):
        return [tidy(v) for v in value]
    if isinstance(value,(float,F)):
        return round(float(value),10)
    return value


def main():
    locked=json.loads((HERE/'lock.json').read_bytes())
    read=lambda name:(HERE/name).read_bytes()
    assert sha256(read('inputs.json')).hexdigest()==locked['inputsSHA256']
    assert sha256(read('exchange.json')).hexdigest()==locked['exchangeSHA256']
    predictions=gzip.decompress(read('predictions.gz'))
    assert sha256(predictions).hexdigest()==locked['predictionSHA256']
    refs=json.loads(read('inputs.json'))
    target=(WORK/'labels.json').read_bytes() if '--release' in sys.argv else gzip.decompress(read('labels.gz'))
    assert sha256(target).hexdigest()==refs['targetSHA256']
    labels=json.loads(target)
    assert list(labels)==list(refs['inputs']) and len(labels)==18
    cursor=0
    cells, tasks = {},{}
    by_node={key:[] for key in NAMES}
    for name,spec in refs['inputs'].items():
        y=labels[name]
        assert len(y)==spec['test']
        group=[]
        for r in range(4):
            for node in NAMES:
                end=cursor+3*len(y)
                triples=list(zip(*(iter(predictions[cursor:end]),)*3,strict=True))
                cursor=end
                scores=cell(triples,y,spec['classes'])
                cells[f'{name}/{r}/{node}']=scores
                row=metrics(scores)
                by_node[node].append(row)
                group.append(row)
        tasks[name]=average(group)
    assert cursor==len(predictions)==3*locked['positions'] and len(cells)==288
    result=tidy(dict(tests=tests(tasks),overall=average(list(tasks.values())),tasks=tasks,
                     nodes={k:average(v) for k,v in by_node.items()}))
    if '--release' in sys.argv:
        assert all(not (HERE/f).exists() for f in ('labels.gz','cells.json','results.json'))
        (HERE/'labels.gz').write_bytes(gzip.compress(target,mtime=0))
        write(HERE/'cells.json',cells)
        write(HERE/'results.json',result,2)
    else:
        assert result==json.loads(read('results.json'))
        assert cells==json.loads(read('cells.json'))
    for k,v in result['tests'].items():
        print(k,v)
    print(result['overall'])


if __name__=='__main__':
    main()
