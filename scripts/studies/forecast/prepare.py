"""Rebuild the discovery records and forecasts without test files."""
import sys
from pathlib import Path
from common import FREQ, assign, encode, history, write_rows
from hashlib import sha256


def prepare(root):
    report = {}
    batches = []
    with (root/'predictions.ndjson').open('w',encoding='utf8',newline='\n') as out:
        for name,(h,m) in FREQ.items():
            records,stats = assign(root,name)
            assert len(records)>=8
            report[name] = stats
            print(name,stats,flush=True)
            for i in range(0,len(records),8):
                group = []
                for key,data in records[i:i+8]:
                    record,plan = history(key,data,h,m)
                    group.append(record)
                    out.write(encode(plan)+'\n')
                scope = sha256(('aen102/v1/'+encode(group)).encode()).hexdigest()
                batches.append([name,scope,group])
            del records
    write_rows(root/'panels.json',batches)
    write_rows(root/'counts.json',[report])


if __name__=='__main__':
    prepare(Path(sys.argv[1]))
