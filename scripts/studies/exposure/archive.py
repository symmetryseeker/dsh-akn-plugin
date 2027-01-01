"""Rebuild study 90 from the pinned public Parquet records; no inference."""
from ast import literal_eval
from collections import Counter, defaultdict
from hashlib import sha256
import json
from math import exp, isfinite
from pathlib import Path
import sys
import unicodedata

import pyarrow.parquet as pq

HERE = Path(__file__).resolve().parent
HASHES = {
    'claudeopus': '2684e543532fd217072c44bcb3398bfb8e49a2508a39865de22214d196b19646',
    'claudesonnet': '234d366051f4cb4bc6c0bf8811a90531a93e221cbf39ad5459956fd0f5c5e139',
    'gemini15flash': 'f428720c5c89827ae6c3a71fd48506fee66450ace1ae1df29d732ba4fb373dcb',
    'gpt35': '2d7d97ac837bc413c52b4557303d23b27c65cdb4264cd6005f92c51f58e4d8f0',
    'gpt4': '37a28707438143bfc59e3c4ab2dddf5c8c15d9b62101b755d73761db46c85ccd',
    'llama3': '9039ca91fdc0f33b5aaa04c3f9439f045eaf97f98157ed381e163e7f53f7d9e8',
}
IDENTITY = ['dataset', 'question', 'context_original', 'context_mod', 'mod_type']
N = 8519


def check(ok, msg):
    if not ok:
        raise ValueError(msg)


def key(s):
    return ' '.join(unicodedata.normalize('NFKC', s or '').casefold().split())


def percentiles(column):
    values = []
    for raw in column:
        tokens = literal_eval(raw) if raw else ()
        check(isinstance(tokens, (list, tuple)), 'bad logprobs')
        v = sum(exp(t) for t in tokens) / len(tokens) if tokens else None
        check(v is None or isfinite(v), 'nonfinite confidence')
        values.append(v)
    counts = Counter(v for v in values if v is not None)
    total, seen, rank = sum(counts.values()), 0, {}
    for v, n in sorted(counts.items()):
        rank[v] = (2*seen+n+1)/(2*total)
        seen += n
    return [rank.get(v) for v in values]


def read(root, grades):
    tables, calibration, identity = [], [], None
    for model, expected in HASHES.items():
        path = root/(model+'.pqt')
        check(sha256(path.read_bytes()).hexdigest() == expected, 'file changed '+model)
        extra = ['prior_correct','post_correct'] if grades else ['prior_logprobs','post_logprobs']
        table = pq.read_table(path, columns=IDENTITY+['prior_response','post_response']+extra,
                              filters=[('dataset','!=','drugs')]).to_pydict()
        rows = list(zip(*(table.pop(c) for c in IDENTITY), strict=True))
        if identity is None:
            identity = rows
        check(len(rows) == N and rows == identity, 'misaligned evidence')
        if not grades:
            pr, cr = (percentiles(table.pop(c)) for c in extra)
            check(sum(v is not None for v in pr) == (N if model in ('gpt4','gpt35','llama3') else 0),
                  'unexpected token coverage')
            calibration.append(['-' if p is None else 'P' if c is not None and p > c else 'C'
                                for p,c in zip(pr, cr)])
        tables.append(table)
    return tables, calibration, identity


def render(root, grades):
    tables, calibration, identity = read(root, grades)
    items, groups = defaultdict(list), {}
    for i,(d,q,x,_,_) in enumerate(identity):
        items[d,q,x].append(i)
        groups.setdefault(x,len(groups))
    check(len(groups)==798 and len(items)==1029 and len({q for _,q,_ in items})==1029,'bad grouping')
    check(Counter(d for d,_,_ in items)==dict(names=200,locations=200,years=200,records=191,news=238),
          'domain counts')
    for item,((domain,_,x),rows) in enumerate(items.items()):
        check(len(rows)==(4 if domain in ('locations','names') else 11)
              and sum(identity[i][-1]=='0' for i in rows)==1,'bad variants')
        keys = {'':0}

        def encode(i, version):
            values = []
            for table in tables:
                answer = key(table[version+'_response'][i])
                if grades:
                    g = table[version+'_correct'][i]
                    check(g in (0,1), 'invalid grade')
                    values.append(str(int(bool(answer) and g)))
                else:
                    values.append(keys.setdefault(answer,len(keys)))
            return ''.join(values) if grades else values

        prior = encode(rows[0],'prior')
        check(all(encode(i,'prior')==prior for i in rows),'prior changed')
        variants = []
        for i in rows:
            post = encode(i,'post')
            info = int(identity[i][-1]=='0') if grades else ''.join(c[i] for c in calibration)
            variants.append([i,post,info])
        yield [item,groups[x],domain,prior,variants]


if __name__ == '__main__':
    grades = '--grades' in sys.argv
    target = HERE/('grades.jsonl' if grades else 'signals.jsonl')
    data = ''.join(json.dumps(r,separators=(',',':'))+'\n' for r in render(Path(sys.argv[1]),grades))
    if '--check' in sys.argv:
        check(target.read_text(encoding='utf8') == data, 'archive mismatch')
    else:
        target.write_text(data,encoding='utf8',newline='\n')
    print(target.name,sha256(data.encode()).hexdigest())
