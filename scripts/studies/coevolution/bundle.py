"""Assemble only the files required for a local offline replay."""
from hashlib import sha256
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile
import re
import sys

HERE = Path('scripts/studies/coevolution')
DATA = Path('.work/study03')
DIR = Path('.work/study04')
def build(out):
    files = [p for p in HERE.iterdir() if p.suffix in {'.md','.py','.mjs'}]
    files += [DATA / (name+'.json') for name in (
        'navigate', 'tracking_shuffled_objects_five_objects', 'tracking_shuffled_objects_seven_objects')]
    files += [DIR / f for f in (
        'plan.json','frozen.json','calls.jsonl','receipts.jsonl','scores.csv','audit.json','results.json','changes.csv',
        'reverse/plan.json','reverse/events.jsonl','reverse/frozen.json','reverse/scores.json','reverse/audit.json',
        'seven/plan.json','seven/calls.jsonl','seven/scores.json','seven/audit.json')]
    files += [Path(x) for x in ('assets/coevolution-04.svg','assets/coevolution-04-dark.svg',
                               'docs/coevolution-study-04.md','LICENSE','NOTICE')]
    content = {p.as_posix():p.read_bytes() for p in sorted(files)}
    content['README.md'] = ('# AEN 04\n\n[中文研究报告](docs/coevolution-study-04.md) · '
                            '[离线核验步骤](scripts/studies/coevolution/README.md)\n\n'
                            '本地复核材料包含公开 BBH 原题、研究生成的格式化响应与逐题分数。'
                            '运行 live 模式需要完整的 AEN 源码仓库。数据来源与适用条件见研究报告。\n').encode()
    for name,b in content.items():
        if re.search(rb'gpustack_[0-9a-f]{12}|BEGIN [A-Z ]*PRIVATE KEY|Bearer [A-Za-z0-9_.-]{18,}|[A-Z]:\\Users\\',b,re.I):
            raise ValueError('Sensitive data in '+name)
    content['SHA256SUMS'] = ''.join(f'{sha256(v).hexdigest()}  {k}\n' for k,v in sorted(content.items())).encode()
    with ZipFile(out,'w',compression=ZIP_DEFLATED) as z:
        for name,b in content.items():
            z.writestr(name,b)
    with ZipFile(out) as z:
        assert z.testzip() is None
        assert len(z.namelist()) == len(content)
    print(out,len(content),'files',sha256(Path(out).read_bytes()).hexdigest())

if __name__=='__main__':
    build(sys.argv[1] if len(sys.argv)>1 else '.work/AEN-04-local-replay.zip')
