"""Project model reports and human panels separately. Only --labels exports targets."""
import csv
from decimal import Decimal, ROUND_HALF_UP
from hashlib import sha256
import json
from pathlib import Path
import sys

FILES = {
    'densenet-bc-L190-k40.csv':'0737e94f63a6eb266e018abbc1fc0b3fca2f539c9f3342fe934a7a8cceccdaf5',
    'human_model_truth_cifar10h.csv':'2c4f366f68ab2a6ace9ded4b4883dcf2371291fcdcd890dc0fe07e9fa13a38c6',
    'preresnet-110.csv':'f19cdc8562e28a5706d8b746fd64c1bb543c7f82ece71398d9f7de226224f65b',
    'resnet-110.csv':'bc832dc1ddf30b132d63b1ee778c715dad5a2561967bf35317e85f7f8946053b',
}
HERE = Path(__file__).resolve().parent


def check(ok, reason):
    if not ok:
        raise ValueError(reason)


def dump(file, obj):
    file.write_text(json.dumps(obj,separators=(',',':'))+'\n',encoding='utf8',newline='\n')


def inputs(root):
    for filename, expected in FILES.items():
        file = root/'arch'/'cifar10h'/filename
        data = file.read_bytes().replace(b'\r\n',b'\n')
        check(sha256(data).hexdigest()==expected, filename)
        rows = list(csv.reader(data.decode('ascii').splitlines()))
        check(len(rows)==10000 and all(len(r)==21 for r in rows), 'shape')
        yield filename.startswith('human'), rows


def project(root):
    import numpy as np
    panel_file = root/'cifar10h-counts.npy'
    check(sha256(panel_file.read_bytes()).hexdigest()=='9b36b4550349af56c79083356312eb4af856cc5fd3caf1f669d40b9d0bbb69ff',
          'CIFAR-10H source changed')
    human = np.load(panel_file,allow_pickle=False)
    check(human.shape==(10000,10) and human.dtype.kind in 'iu' and human.min()>=0, 'invalid counts')
    reports = []
    for low, table in inputs(root):
        start = 0 if low else 1
        check(np.array_equal(np.array([r[start:start+10] for r in table],dtype=float),human),
              'human count misalignment')
        model = []
        for row in table:
            probs = [Decimal(x) for x in row[start+10:start+20]]
            total = sum(probs)
            check(min(probs)>=0 and max(probs)<=1 and abs(total-1)<Decimal('.0001'),'probabilities')
            model.append([int((p*1000000/total).to_integral_value(rounding=ROUND_HALF_UP)) for p in probs])
        reports.append(model)
    dump(root/'reports.json',reports)
    dump(root/'panels.json',human.tolist())


def check_lock(root):
    lock = json.loads((HERE/'lock.json').read_bytes())
    for f in ['requests','decisions']:
        check(sha256((root/(f+'.json')).read_bytes()).hexdigest()==lock[f],f+' mismatch')


def labels(root):
    check_lock(root)
    ref = None
    for low,table in inputs(root):
        y = [Decimal(r[-1 if low else 0])-int(low) for r in table]
        check(all(x in range(10) for x in y) and all(y.count(i)==1000 for i in range(10)), 'class imbalance')
        if ref is None:
            ref=y
        check(y==ref,'inconsistent labels')
    return list(map(int,ref))


if __name__=='__main__':
    root = Path(sys.argv[1])
    if '--labels' in sys.argv:
        dump(root/'labels.json',labels(root))
        print('Four target columns agree')
    else:
        project(root)
        print('Projected four reports and verified independent count files')
