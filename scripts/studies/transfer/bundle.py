"""Write only the files needed for local replay. No service config, user store, or session traces."""
import hashlib
from pathlib import Path
import re
import zipfile

def make():
    root=Path('.work/study07')
    folder=Path('scripts/studies/transfer')
    files=[p for p in folder.rglob('*') if p.is_file() and p.suffix in {'.md','.mjs','.py','.csv','.json'}]
    files += [Path('scripts/studies/coevolution')/f for f in ['transport.mjs','policy.mjs','benchmark.mjs']]
    files += [Path('scripts/studies/flow/prepare.py'),Path('test/consensus.test.mjs'),Path('NOTICE'),Path('LICENSE')]
    files += [Path('packages/client/src')/f for f in ['relay.ts','consensus.ts','utility.ts','route.ts']]
    files += [Path('docs')/f for f in ['study-07-plan.md','transfer-study-07.md','selective-exchange.md','flow-study-06.md']]
    files += [Path('assets')/f for f in ['transfer-07.svg','transfer-07-dark.svg','flow-06.svg','flow-06-dark.svg']]
    files += [root/f for f in ('panel.json','plan.json','network.json','audit.json','calls.jsonl','receipts.jsonl','scores.csv',
        'diagnostic-plan.json','diagnostic.jsonl','diagnostic.csv','diagnostic-audit.json',
        'single-plan.json','single.jsonl','single.csv','single-audit.json')]
    content={p.as_posix():p.read_bytes() for p in files}
    content['README.md']=('# AEN 07\n\n[报告](docs/transfer-study-07.md) · [离线复算](scripts/studies/transfer/README.md) · '
        '[网络方案](docs/selective-exchange.md)\n\n仅供本地复核。材料包括公开问题的节选、处理后的响应与隔离试验记录。'
        '重新推理需要完整源码。').encode()
    content['package.json']=b'{"type":"module","private":true}\n'
    for name,b in content.items():
        # A public issue excerpt contains a Windows path. Accept only the exact preregistered panel.
        public_panel = name == '.work/study07/panel.json' and hashlib.sha256(b).hexdigest() == (
            'e01272662986a22ee02a60e7f5916925b348660971f2a946b93853f211e11ff7')
        if (re.search(rb'gpustack_[0-9a-f]{12}|BEGIN [A-Z ]*PRIVATE KEY|Bearer [A-Za-z0-9_.-]{18,}',b,re.I)
                or (not public_panel and re.search(rb'[A-Z]:\\+Users\\+',b,re.I))):
            raise ValueError('Unexpected private content in '+name)
    content['SHA256SUMS']=''.join(f'{hashlib.sha256(v).hexdigest()}  {k}\n' for k,v in sorted(content.items())).encode()
    out=Path('.work/AEN-07-local-replay.zip')
    with zipfile.ZipFile(out,'w',compression=zipfile.ZIP_DEFLATED) as z:
        for k,v in content.items():z.writestr(k,v)
    with zipfile.ZipFile(out) as z:assert not z.testzip()
    print(out,len(content),'files',hashlib.sha256(out.read_bytes()).hexdigest())
if __name__=='__main__':make()
