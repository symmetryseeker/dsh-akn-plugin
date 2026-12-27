"""Allowlisted local archive. Never include credentials, private stores or browser profiles."""
from pathlib import Path
import hashlib
import re
import sys
import zipfile

def make(out):
    scripts=Path('scripts/studies')
    root=Path('.work/study06')
    files=[p for p in (scripts/'flow').iterdir() if p.suffix in ('.py','.mjs','.md')]
    files+=[scripts/'coevolution'/name for name in ('benchmark.mjs','policy.mjs','transport.mjs')]
    files+=[root/f for f in ('panel.json','plan.json','calls.jsonl','receipts.jsonl','scores.csv',
       'frozen.json','audit.json','repeat-plan.json','repeats.jsonl','repeats.csv','repeat-audit.json',
       'results.json','chains.csv','diagnostics.json','ablate-plan.json','ablate.csv',
       'ablate.jsonl','ablate-audit.json')]
    files+=[Path(s) for s in ('packages/client/src/relay.ts','test/relay.test.mjs','docs/flow-study-06.md',
        'assets/flow-06.svg','assets/flow-06-dark.svg','LICENSE','NOTICE','.work/study05/answers.json')]
    content={p.as_posix():p.read_bytes() for p in files}
    content['package.json']=b'{"type":"module","private":true}\n'
    content['README.md']=('# AEN 06\n\n[实验结果](docs/flow-study-06.md) · '
        '[离线复核](scripts/studies/flow/README.md)\n\n本地复核包包含改编自公开 SWE-bench 的问题节选、'
        '实验记录与脚本。原始资料链接见报告。在线推理需要完整源码仓库和推理服务。\n').encode()
    for name,b in content.items():
        if re.search(rb'gpustack_[0-9a-f]{12}|BEGIN [A-Z ]*PRIVATE KEY|Bearer [A-Za-z0-9_.-]{18,}|[A-Z]:\\+Users\\+',b,re.I):
            raise ValueError('Unexpected private content in '+name)
    content['SHA256SUMS']=''.join(f'{hashlib.sha256(v).hexdigest()}  {k}\n' for k,v in sorted(content.items())).encode()
    with zipfile.ZipFile(out,'w',compression=zipfile.ZIP_DEFLATED) as z:
        for k,v in content.items():
            z.writestr(k,v)
    with zipfile.ZipFile(out) as z:
        assert z.testzip() is None and len(z.namelist())==len(content)
    print(out,len(content),'files',hashlib.sha256(Path(out).read_bytes()).hexdigest())

if __name__=='__main__':
    make(sys.argv[1] if len(sys.argv)>1 else '.work/AEN-06-local-replay.zip')
