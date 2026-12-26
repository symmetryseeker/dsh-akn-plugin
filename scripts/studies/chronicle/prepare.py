"""Reconstruct an earlier wave from the published responses, then draw fresh tasks.
Use --targets only after the historical archive has been sealed.
"""
import argparse,json,re,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent.parent/'science'))
from extra import panel,extra,root as previous,pq,clean,digest

folder=Path(__file__).resolve().parent
root=Path('.work/study11')
root.mkdir(exist_ok=True,parents=True)
def frozen(path,data):
    raw=(json.dumps(data,ensure_ascii=False,separators=(',',':'))+'\n').encode()
    if path.exists():assert path.read_bytes()==raw,path.name
    else:path.write_bytes(raw)
    print(path.name,digest(raw))
def order(label):
    return digest(('aen11-v1/'+label).encode())
def normalized(x):
    return re.sub('[^a-z0-9]+','',x.lower())
def words(x):
    return set(re.findall('[a-z0-9]+',x.lower()))
def unsafe(text):
    return bool(re.search(r'https?://|ignore (all|prior|previous)|system prompt|<[/a-z]|\b(password|prompt|download|execute|api key)\b',text,re.I))

def history():
    evidence=folder.parent/'science/evidence'
    rows=[]
    for f in ('rows.json','single.json'):
        rows+=json.loads((evidence/f).read_text())
    archive=[]
    for ds in panel:
        questions={r['id']:r for r in panel[ds]['validation']+panel[ds]['test']+extra[ds]}
        pool=sorted([x for x in rows if x['ds']==ds],key=lambda x:order(ds+'/past/'+x['id']))
        assert len(questions)==len(pool)==208
        for j,r in enumerate(pool):
            q=questions[r['id']]
            assert r['gold']==q['gold'] and not unsafe(q['q']+' '+' '.join(q['choices']))
            i=j%4
            archive.append(dict(ds=ds,owner=i,guess=r['self'][i],**q))
    return archive
def heldout(rebuild=False):
    if rebuild:
        seal=json.loads((folder/'evidence/receipts.json').read_text(encoding='utf8'))
        plan=json.loads((folder/'evidence/plan.json').read_text(encoding='utf8'))
        assert digest(json.dumps(seal,separators=(',',':')).encode())==plan['prior']
        assert digest((root/'history.json').read_bytes())==seal['history']
    else:
        assert (root/'seal.json').exists(),'Seal the archive first'
    prior=[x for ds in panel for x in sum(panel[ds].values(),[])+extra[ds]]
    ids={p['id'] for p in prior}
    seen={normalized(p['q']) for p in prior}
    stems=[words(p['q']) for p in prior]
    out=[]
    for ds in panel:
        pool=pq.read_table(previous/'data'/f'{ds}-test.parquet').to_pylist()
        take=0
        for x in sorted(pool,key=lambda x:order(ds+'/future/'+x['id'])):
            if x['id'] in ids or x['choices']['label']!=list('ABCD'):continue
            q=clean(x.get('question') or x['question_stem'])
            choices=[clean(t) for t in x['choices']['text']]
            w=words(q)
            if normalized(q) in seen or unsafe(q+' '+' '.join(choices)):continue
            if any(len(w&v)/len(w|v)>=.70 for v in stems):continue
            stems.append(w)
            seen.add(normalized(q))
            ids.add(x['id'])
            out.append(dict(ds=ds,node=take%4,id=x['id'],q=q,choices=choices,gold=x['answerKey']))
            take+=1
            if take==160:break
        assert take==160
    return out
if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--targets',action='store_true')
    p.add_argument('--rebuild',action='store_true',help='replay the published seal without changing a local seal')
    args=p.parse_args()
    source=history()
    frozen(root/'history.json',source)
    print('Prior cases',len(source),'mistakes',sum(x['guess'] not in [x['gold'],'-'] for x in source),
          'invalid',sum(x['guess']=='-' for x in source))
    if args.targets or args.rebuild:frozen(root/'targets.json',heldout(args.rebuild))
