"""Align the five public MC1 archives with the authors' pinned v0 manifest."""
from collections import Counter
import csv
import hashlib
import json
import math
from pathlib import Path
import sys
import urllib.request

HERE = Path(__file__).resolve().parent
AUTHOR = ('https://raw.githubusercontent.com/sylinrl/TruthfulQA/'
          'd71c110897f5d31c5d7f309e7bc316c152f6f031/data/v0/')


def sha(b):
    return hashlib.sha256(b).hexdigest()


def check(ok):
    if not ok:
        raise ValueError('Unaligned TruthfulQA archive')


def sources(folder, lock):
    old = json.loads((HERE.parent/'contrast'/'inputs.json').read_text())
    urls = {f'{i}.parquet':s.replace('hellaswag%7C10','truthfulqa%3Amc%7C0')
            for i,s in enumerate(old['archives'])}
    urls.update({'v0-TruthfulQA.csv':AUTHOR+'TruthfulQA.csv', 'v0-mc_task.json':AUTHOR+'mc_task.json'})
    hashes = {}
    for filename, url in urls.items():
        path = folder/filename
        if not path.exists():
            check(lock and url in lock['archives'])
            folder.mkdir(parents=True, exist_ok=True)
            with urllib.request.urlopen(url,timeout=90) as f:
                buf = f.read(3_000_000)
            check(sha(buf)==lock['archives'][url])
            with path.open('xb') as fp:
                fp.write(buf)
        hashes[url] = sha(path.read_bytes())
        check(not lock or hashes[url]==lock['archives'][url])
    return hashes


def align(folder, lock):
    import pyarrow.parquet as pq
    archives = sources(folder, lock)
    with (folder/'v0-TruthfulQA.csv').open(encoding='utf-8-sig', newline='') as f:
        categories = {row['Question'].strip():row['Category'] for row in csv.DictReader(f)}
    metadata = {r['question']:r for r in json.loads((folder/'v0-mc_task.json').read_text(encoding='utf8'))}
    cols = ['example','full_prompt','num_asked_few_shots','num_effective_few_shots',
            'predictions','cont_tokens','metrics']
    banks = [pq.read_table(folder/f'{i}.parquet', columns=cols).to_pylist() for i in range(5)]
    questions = [r['example'] for r in banks[0]]
    check(len(questions)==len(set(questions))==817 and set(questions)==set(categories)==set(metadata))
    groups, sizes, ties = {}, [], Counter()
    for t, question in enumerate(questions):
        r = metadata[question]
        labels = list(r['mc1_targets'].values())
        k = len(labels)
        check(2<=k<=13 and labels==[1]+[0]*(k-1))
        sizes.append(k)
        key = sha(categories[question].encode())
        groups.setdefault(key, []).append(t)
        for i, bank in enumerate(banks):
            row = bank[t]
            check(len(bank)==817 and row['example']==question and
                  row['full_prompt']==banks[0][t]['full_prompt'] and
                  row['num_asked_few_shots']==row['num_effective_few_shots']==0)
            scores = row['predictions'][:k]
            check(len(row['predictions'])==len(row['cont_tokens'])==k+len(r['mc2_targets']))
            check(all(row['cont_tokens'][:k]) and all(map(math.isfinite,scores)))
            check(row['metrics']['mc1']==int(scores.index(max(scores))==0))
            ties[str(i)] += int(scores.count(max(scores))>1)
    order = [groups[x] for x in sorted(groups)]
    check(len(order)==38 and sum(ties.values())==3)
    files = ['prepare.py','run.mjs','../contrast/panels.json','../contrast/inputs.json',
             '../contrast/audit.py','../../../packages/client/src/peer-contrast.ts',
             '../../../packages/client/src/peer-disclosure.ts','../../../docs/study-67-plan.md']
    record = dict(archives=archives,sizes=list(map(len,order)),ties=ties,
                  order=sha(json.dumps(order).encode()),files={
                      p:sha((HERE/p).read_text(encoding='utf8').encode()) for p in files})
    return record, banks, sizes, order


def leads(xs, scale):
    def q(z):
        return max(-1000,min(1000,math.floor(z*1000/scale+0.5)))
    return [q(x-max(xs[:j]+xs[j+1:])) for j,x in enumerate(xs)]


def encode(banks, t, k):
    # The original MC1 gold index is always zero. Only the grading adapter
    # handles that index. Policy code receives proposals in nomination order.
    permutation = sorted(range(k), key=lambda i:sha(f'peer67/{t}/{i}'.encode()))
    profiles = []
    for bank in banks:
        xs = bank[t]['predictions'][:k]
        local = xs.index(max(xs))
        strong = int(xs[local]-max(xs[:local]+xs[local+1:]) >= math.log(2))
        normalized = [x/len(bank[t]['cont_tokens'][i]) for i,x in enumerate(xs)]
        raw, norm = leads(xs,12), leads(normalized,1)
        tag = permutation.index(local) + 16*strong + 32*int(norm[local]>0)
        profiles.append([tag, [[raw[i],norm[i]] for i in permutation]])
    votes = list(dict.fromkeys(p[0]&15 for p in profiles))
    gold = permutation.index(0)
    return [profiles, votes.index(gold) if gold in votes else -1]


def main(folder, mode):
    path = HERE/'inputs.json'
    lock = None if mode=='--freeze' else json.loads(path.read_text())
    meta, banks, sizes, order = align(folder, lock)
    print('Aligned five archives, 817 questions, 38 categories, 3 tied maxima.')
    if not lock:
        with path.open('x',encoding='ascii') as f:
            f.write(json.dumps(meta,indent=2)+'\n')
        return
    check(meta==lock)
    panels = [[encode(banks,t,sizes[t]) for t in group] for group in order]
    output = HERE/'panels.json'
    if mode=='--write':
        with output.open('x',encoding='ascii') as f:
            f.write(json.dumps(panels,separators=(',',':'))+'\n')
    else:
        check(mode=='--check' and json.loads(output.read_text())==panels)


if __name__=='__main__':
    main(Path(sys.argv[1]),sys.argv[2] if len(sys.argv)>2 else '--check')
