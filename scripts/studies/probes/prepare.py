"""Freeze disjoint TFF client pools and query positions. No predictors or scoring."""
import hashlib
import json
import lzma
import random
import sqlite3
import sys
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
ARCHIVE = 'd3d11fceb9e105439ac6f4d52af6efafed5a2a1e1eb24c5bd2dd54ced242f5c4'
URL = 'https://storage.googleapis.com/tff-datasets-public/shakespeare.sqlite.lzma'


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha(b):
    return hashlib.sha256(b).hexdigest()


def compact(x):
    return json.dumps(x, sort_keys=True, separators=(',', ':'))


def digest(x):
    return sha(compact(x).encode())


def field(buf, tag):
    # The pinned archive uses only length-delimited fields in its tf.Example.
    require(buf and buf[0] == tag, 'unexpected field')
    n = 0
    for i in range(1, 6):
        b = buf[i]
        n |= (b & 127) << (7 * (i - 1))
        if b < 128:
            end = i + 1 + n
            require(end <= len(buf), 'truncated field')
            return buf[i + 1:end], buf[end:]
    raise ValueError('invalid length')


def single(buf, tag=10):
    inner, tail = field(buf, tag)
    require(not tail, 'unexpected object')
    return inner


def snippet(blob):
    key, value = field(single(single(blob)), 10)
    require(key == b'snippets', 'unknown feature')
    return single(single(single(value, 18))).decode('utf8')


def prepare(path):
    raw = Path(path).read_bytes()
    require(sha(raw) == ARCHIVE, 'archive changed')
    db = sqlite3.connect(':memory:')
    try:
        db.deserialize(lzma.decompress(raw))
        db.execute('PRAGMA trusted_schema=OFF')
        db.execute('PRAGMA query_only=ON')
        rows = [(split, name, snippet(blob)) for split, name, blob in db.execute(
            'SELECT split_name, client_id, serialized_example_proto FROM examples ORDER BY rowid')]
    finally:
        db.close()
    require(Counter(r[0] for r in rows) == {'train': 16068, 'test': 2356}, 'unexpected split')
    clients = sorted({r[1] for r in rows}, key=lambda x: digest(['aen61', x]))
    seeds = json.loads((HERE / 'schedules.json').read_text())
    require(len(clients) == 715 and len(seeds) == len(set(seeds)) == 65, 'invalid roster')
    # Each client is assigned to one side of exactly one pool, for every split.
    index = {name: (i // 11, int(i % 11 >= 6)) for i, name in enumerate(clients)}
    train, cal, test = ([[[], []] for _ in seeds] for _ in range(3))
    counts = Counter()
    seen = set()
    work = []
    for split, name, text in sorted(rows, key=lambda r: (r[0] == 'test', digest(r))):
        if text in seen:
            counts[split + '_duplicate_snippets'] += 1
            continue
        seen.add(text)
        pool, side = index[name]
        kind = split if split == 'test' else ('cal' if int(digest(['cal', text]), 16) % 5 == 0 else 'fit')
        counts[kind + '_snippets'] += 1
        if kind == 'fit':
            train[pool][side].append(text)
            continue
        for j in range(0, len(text) - 12, 13):
            work.append((kind, pool, side, text[j:j + 13]))
    # Exclude exact twelve-character prompts previously present even inside a fitting snippet.
    prompts = {s[i:i + 12] for pair in train for bank in pair for s in bank for i in range(len(s) - 11)}
    for kind, pool, side, query in work:
        if query[:12] in prompts:
            counts[kind + '_seen_prompts'] += 1
            continue
        prompts.add(query[:12])
        (cal if kind == 'cal' else test)[pool][side].append(query)
    sizes = []
    for i, seed in enumerate(seeds):
        rng = random.Random(int(seed, 16))
        for side in (0, 1):
            require(sum(map(len, train[i][side])) > 0, 'empty bank')
            stream = test[i][side]
            rng.shuffle(stream)
            tail = len(stream) % 4
            counts['unused_tail'] += tail
            if tail:
                del stream[-tail:]
        sizes.append([len(s) for s in test[i]])
        require(sum(sizes[-1]) > 0, 'empty pool')
    counts['cal_queries'] = sum(len(s) for pair in cal for s in pair)
    counts['test_queries'] = sum(map(sum, sizes))
    summary = dict(url=URL, archive=ARCHIVE, roster=digest(clients), fit=digest(train),
                   calibration=digest(cal), scheduled=digest(test), counts=dict(counts), sizes=sizes)
    return summary, train, cal, test


def verify(path):
    lock = json.loads((HERE / 'inputs.json').read_text())
    for name, expected in lock['files'].items():
        require(sha((HERE / name).read_text(encoding='utf8').encode()) == expected, 'source changed ' + name)
    summary, train, cal, test = prepare(path)
    require(summary == lock['roster'], 'different grouping or schedule')
    return train, cal, test


if __name__ == '__main__':
    if sys.argv[1] == '--lock':
        summary = prepare(sys.argv[2])[0]
        files = {name: sha((HERE / name).read_text(encoding='utf8').encode())
                 for name in ['prepare.py', 'schedules.json', 'forecast.py', 'replay.mjs',
                              '../../../packages/client/src/probe-allocation.ts']}
        with (HERE / 'inputs.json').open('x', encoding='utf8') as out:
            out.write(json.dumps(dict(roster=summary, files=files), indent=2) + '\n')
        print(summary['counts'])
    else:
        verify(sys.argv[1])
        print('Verified 65 disjoint pools and query positions.')
