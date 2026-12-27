"""Build a local replay archive with public issue excerpts and fixed output records only."""
import hashlib
import re
import sys
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

def pack(dest):
    scripts=Path('scripts/studies')
    root=Path('.work/study05')
    files=[p for p in (scripts/'routing').iterdir() if p.suffix in ('.mjs','.py','.md')]
    files+=[scripts/'coevolution'/name for name in ['benchmark.mjs','policy.mjs','transport.mjs']]
    files+=[root/name for name in ['plan.json','questions.json','answers.json','splits.json','calls.jsonl',
        'tips.json','routes.json','scores.csv','audit.json','stability.json','results.json',
        'alternative.json','retrieval.json']]
    files+=list(root.glob('receipt-*.json'))
    files+=[root/'review'/name for name in ['plan.json','calls.jsonl','tips.json','routes.json','scores.csv','audit.json']]
    if (root/'review/receipt.json').exists():
        files.append(root/'review/receipt.json')
    files+=[Path(name) for name in ['LICENSE','NOTICE','packages/client/src/route.ts','test/route.test.mjs',
        'docs/routing-study-05.md','assets/routing-05.svg','assets/routing-05-dark.svg']]
    content={p.as_posix():p.read_bytes() for p in files}
    content['README.md']=('# AEN 05\n\n[研究结果](docs/routing-study-05.md) · '
        '[离线复算](scripts/studies/routing/README.md)\n\n'
        '此包供本地复核，包含公开 GitHub 问题描述的节选及实验结果。原始数据和来源见报告。'
        '独立执行模型实验需要 AEN 完整源码仓库。\n').encode()
    content['package.json']=b'{"type":"module","private":true}\n'
    for k,b in content.items():
        if re.search(rb'gpustack_[0-9a-f]{12}|BEGIN [A-Z ]*PRIVATE KEY|Bearer [A-Za-z0-9_.-]{18,}|[A-Z]:\\+Users\\+',b,re.I):
            raise ValueError('Unexpected private content in '+k)
    content['SHA256SUMS']=''.join(f'{hashlib.sha256(v).hexdigest()}  {k}\n' for k,v in sorted(content.items())).encode()
    with ZipFile(dest,'w',compression=ZIP_DEFLATED) as z:
        for k,v in content.items():
            z.writestr(k,v)
    with ZipFile(dest) as z:
        if z.testzip() or len(z.namelist())!=len(content):
            raise ValueError('Archive validation failed')
    print(dest,len(content),'files',hashlib.sha256(Path(dest).read_bytes()).hexdigest())

if __name__=='__main__':
    pack(sys.argv[1] if len(sys.argv)>1 else '.work/AEN-05-local-replay.zip')
