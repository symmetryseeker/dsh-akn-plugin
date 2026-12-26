"""Freeze the CLINC150 design, without scoring or calling a model."""
import argparse, hashlib, json, re, unicodedata, urllib.request
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
WORK = HERE.parents[2]/'.work/study13'
REV = '828f8093932c8fe6ca7936c3d2e52903b1c523de'
PINS = {'data_full.json':'36923c3705a59e08fe9c3883d8bc2dd966ef93e22cb78ac41171782a698d56e0',
        'domains.json':'b947b579d3b8e74b06f93b01083d8efaff2888b43a3e362533bd88a6e1211b3a'}
POOLS = 28
NODES = 4

def digest(raw):
    return hashlib.sha256(raw).hexdigest()

def encode(value):
    return (json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',',':'))+'\n').encode()

def key(s):
    return digest(('aen13/design/v1/'+s).encode())

def fetch(name):
    path = WORK/name
    if not path.exists():
        url = f'https://raw.githubusercontent.com/clinc/oos-eval/{REV}/data/{name}'
        with urllib.request.urlopen(url, timeout=90) as response:
            raw = response.read()
        if digest(raw) != PINS[name]:
            raise ValueError('Upstream mismatch')
        path.write_bytes(raw)
    raw = path.read_bytes()
    if digest(raw) != PINS[name]:
        raise ValueError('Unexpected input '+name)
    return json.loads(raw)

def norm(s):
    return re.sub('[^a-z0-9]+','',unicodedata.normalize('NFKC',s).lower())

def usable(text):
    return bool(norm(text)) and not re.search(r'@|https?://|\d{5}|<|>|ignore all|system prompt|download|api key',text,re.I)

def freeze(path,raw):
    if not path.exists():
        with path.open('xb') as file:
            file.write(raw)
    if path.read_bytes()!=raw:
        raise ValueError('Changed frozen artifact '+path.name)

def generate():
    data, domains = (fetch(name) for name in PINS)
    labels = sorted(label for group in domains.values() for label in group)
    assert len(labels)==len(set(labels))==150 and 'oos' not in labels
    assert Counter(y for _,y in data['test'])==Counter({label:30 for label in labels})
    assert Counter(y for _,y in data['train'])==Counter({label:100 for label in labels})
    assert Counter(y for _,y in data['oos_test'])=={'oos':1000}
    # Row IDs and label names never travel with test prompts.
    seen={norm(x) for split in ('val','oos_val','oos_train') for x,_ in data[split]}
    pools=[dict(support=[],queries=[]) for _ in range(POOLS)]
    gold={}
    mapping=[]
    def take(split):
        available=[]
        for i in sorted(range(len(data[split])),key=lambda i:key(f'{split}/{i}')):
            text,y=data[split][i]
            normalized=norm(text)
            if normalized in seen or not usable(text):
                continue
            seen.add(normalized)
            available.append((key(f'opaque/{split}/{i}'),i,' '.join(text.split()),y))
        return available
    def add(item,split,pool,node):
        uid,i,text,y=item
        training=split=='train'
        pools[pool]['support' if training else 'queries'].append(dict(uid=uid,text=text,node=node))
        gold[uid]=150 if y=='oos' else labels.index(y)
        mapping.append([uid,split,i,pool,node])
    test=defaultdict(list)
    for r in take('test'):
        test[r[-1]].append(r)
    for j,label in enumerate(sorted(labels,key=lambda x:key('balance/'+x))):
        assert len(test[label])>=POOLS
        for pool,row in enumerate(test[label][:POOLS]):
            add(row,'test',pool,(pool+j)%NODES)
    # Mix OOS with in-scope queries. No test label in the routing interface.
    oos=take('oos_test')
    assert len(oos)>=POOLS*32
    for i,r in enumerate(oos[:POOLS*32]):
        add(r,'oos_test',i//32,i%NODES)
    seen.update(norm(x) for s in ('test','oos_test') for x,_ in data[s])
    train=take('train')
    assert len(train)>=POOLS*448
    for i,r in enumerate(train[:POOLS*448]):
        add(r,'train',i//448,i%NODES)
    for p in pools:
        for group in p.values():
            group.sort(key=lambda x:key('order/'+x['uid']))
        assert Counter(t['node'] for t in p['support'])==Counter({i:112 for i in range(4)})
        assert Counter(gold[t['uid']] for t in p['queries'])==Counter({**{i:1 for i in range(150)},150:32})
    assert len(set(norm(t['text']) for p in pools for g in p.values() for t in g))==len(gold)==POOLS*630
    for i in range(4):
        assert Counter(gold[q['uid']] for p in pools for q in p['queries'] if q['node']==i)==Counter({**{j:7 for j in range(150)},150:224})
    return {'blind':dict(labels=labels+['oos'],pools=pools),'keys':gold,'membership':mapping}

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--freeze',action='store_true',help='First creation only. Never replaces a previous commitment.')
    args=parser.parse_args()
    WORK.mkdir(exist_ok=True,parents=True)
    artifacts=generate()
    files={k:encode(v) for k,v in artifacts.items()}
    plan=dict(revision=REV,inputs=PINS,design='aen13/design/v1',pools=POOLS,
              perPool=dict(support=448,test=150,oos=32),
              commitments={k:digest(v) for k,v in files.items()})
    path=HERE/'panel.json'
    if args.freeze:
        freeze(path,encode(plan))
    if json.loads(path.read_bytes())!=plan:
        raise ValueError('Panel changed')
    for k,raw in files.items():
        freeze(WORK/(k+'.json'),raw)
    print('Verified 28 pools, 12544 histories, 4200 in-scope and 896 OOS queries. No inference.')

if __name__=='__main__':
    main()
