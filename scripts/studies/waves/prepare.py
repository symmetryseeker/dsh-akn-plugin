"""Pin and align the open V1 WinoGrande caches. No scoring during registration."""
import hashlib
import itertools
import json
import math
import re
import sys
import unicodedata
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
# Earliest five-shot snapshot in each public cache at these pinned revisions.
FILES = [
    ('meta-llama__Meta-Llama-3-8B-Instruct','0bb67ddda727931a9e7428fdab9f3654a737b1a8','2024-04-19T09-19-13.454877'),
    ('Qwen__Qwen1.5-7B-Chat','9382a46839be4b341a5289938f4d697511fc442c','2024-02-12T18-09-38.337578'),
    ('mistralai__Mistral-7B-Instruct-v0.2','854bfd2152288daa47fdc595514b6184ab557f40','2023-12-12T03-37-50.599841'),
    ('google__gemma-7b-it','00518c3583e3bb0931967b18542260fc2d79c0c7','2024-02-22T15-34-10.620055'),
    ('microsoft__Phi-3-mini-4k-instruct','1ab1a9435c2db6363526943e372bfac24a36ce34','2024-04-25T13-30-16.480959'),
]


def check(ok, msg):
    if not ok:
        raise ValueError(msg)


def sha(b):
    return hashlib.sha256(b).hexdigest()


def digest(x):
    return sha(json.dumps(x, separators=(',', ':'), sort_keys=True).encode())


def dump(path, data):
    with path.open('x', encoding='ascii') as f:
        f.write(json.dumps(data, sort_keys=True, indent=2)+'\n')


def archives(folder, pinned):
    paths, hashes = [], {}
    for i, (model, rev, stamp) in enumerate(FILES):
        url = (f'https://huggingface.co/datasets/open-llm-leaderboard-old/details_{model}/resolve/'
               f'{rev}/{stamp}/details_harness%7Cwinogrande%7C5_{stamp}.parquet')
        dst = folder/f'{i}.parquet'
        if not dst.exists():
            check(pinned and url in pinned, 'register only previously inspected public files')
            folder.mkdir(parents=True, exist_ok=True)
            with urllib.request.urlopen(url, timeout=90) as response:
                raw = response.read(2_000_000)
            check(sha(raw) == pinned[url], 'upstream changed')
            with dst.open('xb') as f:
                f.write(raw)
        hashes[url] = sha(dst.read_bytes())
        check(not pinned or pinned[url] == hashes[url], 'file mismatch')
        paths.append(dst)
    return paths, hashes


def split(examples):
    # Group likely twins by identical pre-blank context OR a common token
    # subsequence after deleting at most two tokens from each sentence.
    parent = list(range(len(examples)))
    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    index = {}
    def add(key, i):
        other = index.setdefault(key, i)
        parent[root(i)] = root(other)
    normalized = [' '.join(unicodedata.normalize('NFKC', s).casefold().split()) for s in examples]
    check(len(set(normalized)) == 1267, 'duplicate rows')
    for i,s in enumerate(normalized):
        prefix, sep, _ = s.partition('_')
        check(sep and prefix.strip(), 'unexpected format')
        add(('prefix',prefix), i)
        words = re.findall(r'\w+', s)
        for k in (0,1,2):
            for skip in itertools.combinations(range(len(words)), k):
                add(('tokens', tuple(w for j,w in enumerate(words) if j not in skip)), i)
    groups = {}
    for i in range(len(examples)):
        groups.setdefault(root(i), []).append(i)
    train, test = [], []
    for g in groups.values():
        key = digest(['aen64',sorted(normalized[i] for i in g)])
        (train if int(key,16)%3 == 0 else test).append(g)
    for group in (train,test):
        group.sort(key=lambda g:digest(['waves',g]))
    return train, test


def encode(rows, groups):
    # Recover anonymous agreement using stored evaluation correctness; for a
    # binary task the selected option and binary grade uniquely determine gold.
    encoded = []
    for group in groups:
        entries = []
        for i in group:
            votes, strong, gold = 0, 0, set()
            for m, bank in enumerate(rows):
                a,b = bank[i]['predictions']
                ok = bank[i]['metrics']['acc']
                check(math.isfinite(a) and math.isfinite(b) and type(ok) is bool, 'ill-formed result')
                answer = int(b>a)
                votes |= answer << m
                strong |= int(abs(a-b) >= math.log(2)) << m
                gold.add(answer if ok else 1-answer)
            check(len(gold) == 1, 'inconsistent inferred labels')
            # Orient bits relative to slot zero, never publish the answer string.
            flip = votes & 1
            entries.append([votes ^ (31 if flip else 0),strong,gold.pop() ^ flip])
        encoded.append(entries)
    return encoded


def main(folder, mode):
    import pyarrow.parquet as pq
    lock = None if mode == '--freeze' else json.loads((HERE/'inputs.json').read_text())
    paths, hashes = archives(folder, None if lock is None else lock['archives'])
    fields = ['example','full_prompt','num_asked_few_shots','num_effective_few_shots']
    columns = fields if lock is None else fields+['predictions','metrics']
    tables = [pq.read_table(p,columns=columns).to_pylist() for p in paths]
    for table in tables:
        check(len(table)==1267, 'missing rows')
        for a,b in zip(tables[0],table):
            check(all(a[k]==b[k] for k in fields) and b[fields[2]]==b[fields[3]]==5, 'alignment')
    train, test = split([r['example'] for r in tables[0]])
    group_info = {key:dict(order=digest(groups),sizes=[len(g) for g in groups])
                  for key,groups in [('train',train),('test',test)]}
    files = ['prepare.py','run.mjs','../../../packages/client/src/weighted-review.ts',
             '../../../packages/client/src/review-waves.ts']
    meta = dict(archives=hashes, groups=group_info, names=[x[0] for x in FILES],
                files={f:sha((HERE/f).read_text(encoding='utf8').encode()) for f in files})
    if lock is None:
        dump(HERE/'inputs.json', meta)
        print('Fitting/held-out groups, rows, largest:',
              [(len(t),sum(map(len,t)),max(map(len,t))) for t in (train,test)])
        return
    check(meta == lock, 'roster drift')
    data = dict(train=encode(tables,train), test=encode(tables,test))
    path = HERE/'panels.json'
    if mode == '--write':
        with path.open('x',encoding='ascii') as f:
            f.write(json.dumps(data,separators=(',', ':'))+'\n')
    else:
        check(mode=='--check' and json.loads(path.read_text())==data, 'record mismatch')
    print('Verified aligned binary panels',digest(data))


if __name__ == '__main__':
    main(Path(sys.argv[1]), sys.argv[2] if len(sys.argv)>2 else '--check')
