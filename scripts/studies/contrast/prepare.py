"""Build a text-free evaluation ledger from pinned public leaderboard records."""
import hashlib
import json
import math
import runpy
import sys
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
SOURCES = runpy.run_path(str(HERE.parent / 'waves' / 'prepare.py'))['FILES']


def check(ok):
    if not ok:
        raise ValueError('Record does not match study 66 registration')


def sha(buf):
    return hashlib.sha256(buf).hexdigest()


def digest(obj):
    return sha(json.dumps(obj, separators=(',', ':')).encode())


def metadata(folder, lock):
    import pyarrow.parquet as pq
    first, urls, paths = None, {}, []
    for i, (model, rev, stamp) in enumerate(SOURCES):
        url = (f'https://huggingface.co/datasets/open-llm-leaderboard-old/details_{model}/resolve/'
               f'{rev}/{stamp}/details_harness%7Chellaswag%7C10_{stamp}.parquet')
        path = folder/f'{i}.parquet'
        if not path.exists():
            check(lock and url in lock['archives'])
            folder.mkdir(parents=True, exist_ok=True)
            with urllib.request.urlopen(url, timeout=150) as resp:
                raw = resp.read(65_000_000)
            check(sha(raw) == lock['archives'][url])
            with path.open('xb') as fp:
                fp.write(raw)
        urls[url] = sha(path.read_bytes())
        check(not lock or lock['archives'][url] == urls[url])
        paths.append(path)
        docs = pq.read_table(path, columns=['example', 'full_prompt', 'num_asked_few_shots',
                                           'num_effective_few_shots']).to_pylist()
        check(len(docs) == 10042 and all(r['num_asked_few_shots'] ==
              r['num_effective_few_shots'] == 10 for r in docs))
        if first is None:
            first = docs
        check(docs == first)
    groups = {'train': {}, 'test': {}}
    for i, row in enumerate(first):
        label, sep, _ = row['example'].partition(': ')
        check(bool(label and sep))
        key = sha(('aen66:'+label).encode())
        split = 'test' if int(key, 16) % 3 else 'train'
        groups[split].setdefault(key, []).append(i)
    ids = {name: [g[k] for k in sorted(g)] for name, g in groups.items()}
    info = {name: dict(sizes=list(map(len, rows)), order=digest(rows)) for name, rows in ids.items()}
    files = ['prepare.py', 'run.mjs', '../waves/prepare.py', '../../../docs/study-66-plan.md',
             '../../../packages/client/src/peer-contrast.ts']
    meta = dict(archives=urls, models=[m for m, _, _ in SOURCES], groups=info,
                files={name: sha((HERE/name).read_text(encoding='utf8').encode()) for name in files})
    return paths, ids, meta


def load(path):
    import pyarrow.parquet as pq
    rows = []
    for batch in pq.ParquetFile(path).iter_batches(batch_size=256, columns=[
            'cont_tokens', 'predictions', 'metrics']):
        for item in batch.to_pylist():
            scores, tokens, grade = item['predictions'], item['cont_tokens'], item['metrics']['acc']
            check(len(scores) == len(tokens) == 4 and all(tokens) and grade in (0, 1))
            check(all(math.isfinite(x) for x in scores))
            adjusted = [x / len(t) for x, t in zip(scores, tokens)]
            rows.append((scores, adjusted, scores.index(max(scores)), int(grade)))
    return rows


def lead(scores, j):
    return scores[j] - max(x for i, x in enumerate(scores) if i != j)


def quant(x):
    return max(-1000, min(1000, math.floor(x*1000 + 0.5)))


def encode(panel):
    grades = {}
    for _, _, choice, grade in panel:
        check(grades.setdefault(choice, grade) == grade)
    check(sum(grades.values()) <= 1)
    answers = list(grades)
    outcome = next((i for i, ans in enumerate(answers) if grades[ans]), -1)
    peers = []
    for scores, adjusted, choice, _ in panel:
        margins = [[quant(lead(scores, j)/12), quant(lead(adjusted, j))] for j in answers]
        peers.append([answers.index(choice), int(lead(scores, choice) >= math.log(2)), margins])
    return [peers, outcome]


def main(folder, mode):
    frozen = HERE/'inputs.json'
    lock = None if mode == '--freeze' else json.loads(frozen.read_text())
    files, groups, meta = metadata(folder, lock)
    for split, rows in groups.items():
        print(split, len(rows), sum(map(len, rows)), max(map(len, rows)))
    if lock is None:
        with frozen.open('x', encoding='ascii') as out:
            out.write(json.dumps(meta, indent=2)+'\n')
        return
    check(meta == lock)
    data = [encode(panel) for panel in zip(*(load(path) for path in files), strict=True)]
    ledger = {name: [[data[i] for i in group] for group in rows] for name, rows in groups.items()}
    path = HERE/'panels.json'
    if mode == '--write':
        with path.open('x', encoding='ascii') as out:
            out.write(json.dumps(ledger, separators=(',', ':'))+'\n')
    else:
        check(mode == '--check' and json.loads(path.read_text()) == ledger)
    print('Verified anonymous ledger', digest(ledger))


if __name__ == '__main__':
    main(Path(sys.argv[1]), sys.argv[2] if len(sys.argv) > 2 else '--check')
