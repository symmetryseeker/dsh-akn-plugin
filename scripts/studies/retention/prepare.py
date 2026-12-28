"""UCI public archives only. No classifiers or scores. Run from the checkout root."""
import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import urllib.request
from zipfile import ZipFile
from math import isfinite

HERE = Path(__file__).resolve().parent
WORK = HERE.parents[2] / '.work' / 'study47'


def sources():
    for line in (HERE / 'sources.txt').read_text().splitlines():
        num, name, members, slug = line.split()
        yield int(num), name, members.split(','), slug


def write(path, data, indent=None):
    path.write_text(json.dumps(data, indent=indent, separators=(',', ':') if not indent else None)
                    + '\n', encoding='utf8', newline='\n')


def rows(num, member, raw):
    skip = {50: 5, 252: 1}.get(num, 0)
    for line in raw.decode('latin1').splitlines()[skip:]:
        if not line.strip():
            continue
        cols = [s.strip() for s in line.split(',')] if ',' in line else line.split()
        if num in (12, 50, 109):
            y = cols.pop(0)
        elif num == 198:
            assert sorted(cols[-7:]) == ['0'] * 6 + ['1']
            y = str(cols[-7:].index('1'))
            cols = cols[:-7]
        else:
            y = cols.pop()
        cols = cols[{42: 1, 252: 2}.get(num, 0):]
        assert y and cols and '?' not in cols
        if num not in (19, 22):
            cols = list(map(float, cols))
            assert all(map(isfinite, cols))
        yield tuple(cols), y, member == 'segmentation.test'


def key(name, i):
    return sha256(f'aen47/split/{name}/{i}'.encode()).digest()


def prepare(num, name, members, slug, download):
    path = WORK / f'{num}.zip'
    link = f'https://archive.ics.uci.edu/static/public/{num}/{slug}.zip'
    if download and not path.exists():
        with urllib.request.urlopen(link, timeout=60) as res:
            data = res.read(12_000_000)
        path.write_bytes(data)
    raw = {}
    records = []
    with ZipFile(path) as z:
        for member in members:
            assert z.getinfo(member).file_size < 20_000_000
            data = z.read(member)
            raw[member] = sha256(data).hexdigest()
            records.extend(rows(num, member, data))
    assert len({len(x) for x, y, tag in records}) == 1
    # The segmentation test file includes the training vectors. Exclude these from testing.
    unique = {}
    for j in range(len(records)):
        unique.setdefault(records[j][0], j)
    ids = sorted(unique.values())
    classes = sorted({records[i][1] for i in ids})
    if num == 50:
        test = {i for i in ids if records[i][2]}
    else:
        test = set()
        for c in classes:
            group = sorted((i for i in ids if records[i][1] == c), key=lambda i: key(name, i))
            test.update(group[:len(group)//2])
    train = [i for i in ids if i not in test]
    query = sorted(test)
    assert len(test) and len(ids) == len(train) + len(query)
    y = {i: classes.index(records[i][1]) for i in ids}
    counts = [Counter(y[j] for j in train)[i] for i in range(len(classes))]
    k = min(6, min(counts)//4)
    assert k > 0 and len(classes) > 1, (name, counts)
    def features(i):
        return records[i][0]
    if num in (19, 22):
        levels = [sorted({records[i][0][j] for i in train}) for j in range(len(records[0][0]))]
        def features(i):
            return [int(x == v) for x, values in zip(records[i][0], levels) for v in values]
    write(WORK / (name + '.json'), dict(train=[[j,features(j),y[j]] for j in train],
          query=[features(j) for j in query], classes=len(classes), k=k))
    info = dict(uci=num, url=link, members=raw, rows=len(records), duplicates=len(records)-len(ids),
                train=len(train), test=len(query), classes=len(classes), features=len(features(train[0])), k=k,
                visible=sha256((WORK / (name + '.json')).read_bytes()).hexdigest())
    return info, [y[i] for i in query]


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--download', action='store_true')
    p.add_argument('--freeze', action='store_true')
    args = p.parse_args()
    WORK.mkdir(exist_ok=True, parents=True)
    inputs, labels = {}, {}
    for num, name, members, slug in sources():
        inputs[name], labels[name] = prepare(num, name, members, slug, args.download)
        print(name, *(inputs[name][k] for k in ('train','test','classes','k')))
    write(WORK / 'labels.json', labels)
    commitment = sha256((WORK / 'labels.json').read_bytes()).hexdigest()
    frozen = dict(inputs=inputs, targetSHA256=commitment)
    if args.freeze:
        assert not (HERE/'inputs.json').exists()
        write(HERE/'inputs.json', frozen, 2)
    else:
        assert frozen == json.loads((HERE/'inputs.json').read_bytes())
    print('Test rows:', sum(len(v) for v in labels.values()))


if __name__ == '__main__':
    main()
