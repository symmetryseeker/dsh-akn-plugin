"""Select the next 32 held-out, four-option items per dataset. Prepare.py pins and verifies all data first."""
from prepare import root, panel, seen, digest, clean, sources, pq, re, json
extra={}
for ds in sources:
    data=pq.read_table(root/'data'/f'{ds}-test.parquet').to_pylist()
    def order(r):
        return digest(('aen10:v1/'+ds+'/test/'+r['id']).encode())
    skip={r['id'] for s in panel[ds].values() for r in s}
    chosen=[]
    for row in sorted(data,key=order):
        if row['id'] in skip or row['choices']['label']!=list('ABCD'):continue
        text=clean(row.get('question') or row['question_stem'])
        normalized=re.sub('[^a-z0-9]','',text.lower())
        if normalized in seen:continue
        seen.add(normalized)
        chosen.append(dict(id=row['id'],q=text,choices=list(map(clean,row['choices']['text'])),gold=row['answerKey']))
        if len(chosen)==32:break
    assert len(chosen)==32
    extra[ds]=chosen
raw=(json.dumps(extra,ensure_ascii=False,separators=(',',':'))+'\n').encode()
path=root/'extra.json'
if path.exists():assert path.read_bytes()==raw
else:path.write_bytes(raw)
print(digest(raw))
