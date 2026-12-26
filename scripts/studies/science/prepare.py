"""Pin official AI2 splits, sample by id before inference, keep the original correct option."""
import hashlib, json, re, urllib.request
from pathlib import Path
import pyarrow.parquet as pq

sources = {
    'ai2_arc': ('210d026faf9955653af8916fad021475a3f00453','ARC-Challenge',[
        'e488c1587ffdcfc8443f916c53488a95cd471c5790e0746c6bfe4cecf20962cb',
        '395a5c88d1580d69855fbaee9450270578df1ad5af6259771cd0a42c20e99f05',
        '62f03257e737aed263f55c6abf87c7bb0028a44a6bdd2a26eb1279eb42c1d1e9']),
    'openbookqa': ('388097ea7776314e93a529163e0fea805b8a6454','main',[
        '98148f8a54e62eb862346a75192d5fb824d6cbb68f2f59aecd793d39ecb5cd8b',
        '35370b9cfee8c1ff325ccc74adc434d12c47ca0ac3244aa87f3fa77069285206',
        'cd5483e366daa230c1c87bbdc512d8b7229f14f6dd04d19fc8b1a3855aaaa8a3'])
}

root=Path('.work/study10')
(root/'data').mkdir(exist_ok=True,parents=True)
digest=lambda b: hashlib.sha256(b).hexdigest()
def clean(s):
    return ' '.join(s.split())
panel={}
seen=set()
for repo,(rev,folder,checks) in sources.items():
    panel[repo]={}
    for split,n,sha in zip(['train','validation','test'],[64,48,128],checks):
        path=root/'data'/f'{repo}-{split}.parquet'
        if not path.exists():
            url=f'https://huggingface.co/datasets/allenai/{repo}/resolve/{rev}/{folder}/{split}-00000-of-00001.parquet'
            path.write_bytes(urllib.request.urlopen(url,timeout=60).read())
        assert digest(path.read_bytes())==sha
        def order(r):
            return digest(('aen10:v1/'+repo+'/'+split+'/'+r['id']).encode())
        samples=[]
        for row in sorted(pq.read_table(path).to_pylist(),key=order):
            if row['choices']['label']!=list('ABCD'):continue
            question=clean(row.get('question') or row['question_stem'])
            normalized=re.sub('[^a-z0-9]','',question.lower())
            if normalized in seen:continue
            seen.add(normalized)
            choices=[clean(x) for x in row['choices']['text']]
            assert row['answerKey'] in list('ABCD') and len(choices)==4
            samples.append(dict(id=row['id'],q=question,choices=choices,gold=row['answerKey']))
            if len(samples)==n:break
        assert len(samples)==n==len({r['id'] for r in samples})
        panel[repo][split]=samples
        print(repo,split,n)
raw=(json.dumps(panel,ensure_ascii=False,separators=(',',':'))+'\n').encode()
p=root/'panel.json'
if p.exists():assert p.read_bytes()==raw
else:p.write_bytes(raw)
print(digest(raw))