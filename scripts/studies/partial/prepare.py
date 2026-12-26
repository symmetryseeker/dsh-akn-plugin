"""Generate only the private held-out training split, without reading any model answers."""
from pathlib import Path
import hashlib, json, re
import pyarrow.parquet as pq
HERE = Path(__file__).resolve().parent
WORK = HERE.parents[2]/'.work'
sha = lambda b: hashlib.sha256(b).hexdigest()
def norm(s):
    return re.sub('[^a-z0-9]+','',s.lower())

def main():
    panel = (WORK/'study16/bank.json').read_bytes()
    assert sha(panel)=='3e1d0af9858852cff74242399c847868bbe3e777ca20e6356f5cd80618a5700d'
    data = json.loads(panel)
    raw = WORK/'study12/train.parquet'
    assert sha(raw.read_bytes())=='8dc89b87a188509c42cce5a086e8f7c1ff4a225bdd9ae3f23e6cdfa5806e363a'
    train = pq.read_table(raw).to_pylist()
    used = {r['id'] for r in json.loads((HERE.parent/'intent/evidence/support.json').read_bytes())}
    used.update(i for i,_,_ in data['train'])
    assert len(used)==4354 and len(data['test'])==3080
    seen = {norm(train[i]['text']) for i in used}
    seen.update(norm(x) for _,x,_ in data['test'])
    order = lambda i:sha(f'aen17/v1/target/{i}'.encode())
    new = []
    for i in sorted(range(len(train)),key=order):
        x=train[i]['text']
        key=norm(x)
        if key in seen:continue
        assert i not in used
        seen.add(key)
        new.append([i,x,train[i]['label']])
        if len(new)==3072:break
    assert len(new)==3072
    target=WORK/'study17/targets.json'
    target.parent.mkdir(parents=True,exist_ok=True)
    items=json.dumps(new,ensure_ascii=False,separators=(',',':')).encode()
    if not target.exists():target.write_bytes(items)
    assert target.read_bytes()==items
    print('Disjoint training holdout:',len(new),sha(items))

if __name__=='__main__':
    main()
