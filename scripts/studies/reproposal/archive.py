"""Project public archives. Test targets are only joined in the final scoring step."""
import csv
import hashlib
import json
import sys
from collections import defaultdict
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

FILES = {
    'baseline': ('up8dj', '4f197144e299fbe24efb43c68eb65f9f45b082bc651f78ab2b1cd8678f07ad2e'),
    'epoch01': ('6hb3y', '4753345afd4403f2038c4e05cf34b357720af7b39fceaa65a15d87efc37e4d7f'),
    'panel': ('k2syr', 'cb8321e05a99b1df8956ce3a7c2c88074898a23e028d928cfa7d118a7f560ec8'),
}
CLASSES = 'knife keyboard elephant bicycle airplane clock oven chair bear boat cat bottle truck car bird dog'.split()
LEVELS = [80, 95, 110, 125]
STATES = ['baseline', 'epoch01']
HERE = Path(__file__).resolve().parent
NDEV = 800


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def save(root, name, obj):
    (root / name).write_text(json.dumps(obj, separators=(',', ':')) + '\n', encoding='utf8', newline='\n')


def records(root, state, fields, wanted=None):
    code, expected = FILES[state]
    path = root / (code + '.csv')
    if digest(path) != expected:
        raise ValueError(f'Unexpected public file {code}')
    with path.open(encoding='utf-8-sig', newline='') as stream:
        rows = csv.reader(stream)
        header = next(rows)
        assert len(set(header)) == len(header)
        if state != 'panel':
            assert header[-16:] == CLASSES
        image, kind, level = map(header.index, ('image_name', 'noise_type', 'noise_level'))
        indices = list(map(header.index, fields))
        for row in rows:
            assert len(row) == len(header)
            if row[kind] == 'phase' and int(row[level]) in LEVELS:
                key = (row[image], int(row[level]))
                if wanted is None or key in wanted:
                    yield key, tuple(row[i] for i in indices)


def order(root):
    names = {name for (name, _), _ in records(root, 'baseline', [])}
    assert len(names) == 1200
    names = sorted(names, key=lambda s: (hashlib.sha256(('aen94/v1/' + s).encode()).digest(), s))
    return [(name, level) for name in names for level in LEVELS]


def targets(root, keys):
    # Restrict label projection to the requested partition. Check every model and panel copy.
    wanted = set(keys)
    truth = defaultdict(set)
    for state in FILES:
        field = 'image_category' if state == 'panel' else 'category'
        seen = set()
        for key, (label,) in records(root, state, [field], wanted):
            truth[key[0]].add(CLASSES.index(label))
            seen.add(key)
        assert seen == wanted
    assert all(len(y) == 1 for y in truth.values())
    return [next(iter(truth[name])) for name, _ in keys]


def project(root):
    keys = order(root)
    panels = defaultdict(lambda: [0] * len(CLASSES))
    for key, (vote,) in records(root, 'panel', ['participant_classification']):
        panels[key][CLASSES.index(vote)] += 1
    assert set(panels) == set(keys)
    reports = {}
    sources = None
    for state in STATES:
        table = defaultdict(dict)
        for key, (model, *values) in records(root, state, ['model_name', *CLASSES]):
            assert model not in table[key]
            v = list(map(Decimal, values))
            total = sum(v)
            assert min(v) >= 0 and abs(total - 1) < Decimal('.00001')
            table[key][model] = [int((p * 1000000 / total).to_integral_value(rounding=ROUND_HALF_UP)) for p in v]
        assert set(table) == set(keys)
        if sources is None:
            sources = sorted(table[keys[0]])
        assert len(sources) == 5 and all(sorted(r) == sources for r in table.values())
        reports[state] = [[table[key][s] for s in sources] for key in keys]
    save(root, 'calibration.json', dict(y=targets(root, keys[:NDEV]),
         votes=[panels[k] for k in keys[:NDEV]], reports={s:r[:NDEV] for s,r in reports.items()}))
    save(root, 'inputs.json', {s:r[NDEV:] for s,r in reports.items()})
    save(root, 'panels.json', [panels[k] for k in keys[NDEV:]])
    print('Sources', sources, 'panel sizes', sorted(set(map(sum, panels.values()))))


if __name__ == '__main__':
    project(Path(sys.argv[1]))
