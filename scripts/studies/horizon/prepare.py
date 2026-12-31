"""Pin public HELM and WMT sources and derive anonymous document panels."""
from collections import Counter, defaultdict
import hashlib
import html
import json
import math
from pathlib import Path
import re
import sys
import tarfile
from urllib.request import urlopen

HERE = Path(__file__).resolve().parent
BASE = 'https://storage.googleapis.com/crfm-helm-public/lite/benchmark_output/'
INDEX = BASE + 'releases/v1.9.0/runs_to_run_suites.json'
MODELS = json.loads((HERE.parent / 'admission/inputs.json').read_text())['models']
LANGS = ['cs', 'de', 'fr', 'hi', 'ru']
WMT = 'https://statmt.org/wmt14/test-full.tgz'


def check(ok):
    if not ok:
        raise ValueError('Unverified source or grouping')


def sha(b):
    return hashlib.sha256(b).hexdigest()


def norm(s):
    return ''.join(re.findall(r'\w+', html.unescape(s).lower()))


def segments(bundle, lang, field):
    member = bundle.extractfile(f'test-full/newstest2014-{lang}en-{field}.sgm')
    text = member.read(4_000_000).decode('utf8')
    return [(doc, norm(seg)) for doc, data in re.findall(
        r'<doc [^>]*docid="([^"]+)"[^>]*>(.*?)</doc>', text, re.S)
        for seg in re.findall(r'<seg [^>]*>(.*?)</seg>', data)]


def match(bundle, lang, rows):
    src = segments(bundle, lang, 'src.' + lang)
    ref = segments(bundle, lang, 'ref.en')
    index = defaultdict(list)
    for (a, x), (b, y) in zip(src, ref, strict=True):
        check(a == b)
        index[x, y].append(a)
    counts = Counter()
    matched = []
    for i, row in enumerate(rows):
        check(len(row['references']) == 1 and row['split'] in ('test', 'valid'))
        x, y = norm(row['input']['text']), norm(row['references'][0]['output']['text'])
        docs = index[x, y] if x and y else []
        check(bool(docs) == (row['split'] == 'test'))
        counts[str(len(docs))] += 1
        if len(docs) == 1:
            matched.append((docs[0], y, lang, i))
    return matched, counts


def group(matches):
    parent = {doc: doc for doc, *_ in matches}
    seen = {}
    def root(doc):
        while parent[doc] != doc:
            doc = parent[doc]
        return doc
    for doc, ref, *_ in matches:
        parent[root(doc)] = root(seen.setdefault(ref, doc))
    parts = defaultdict(lambda: defaultdict(list))
    for doc, _, lang, i in matches:
        parts[root(doc)][lang].append(i)
    keys = {d: sha(('aen71/' + '|'.join(sorted(k for k in parent if root(k) == d))).encode())
            for d in parts}
    order = sorted(parts, key=keys.get)
    n = len(order)
    phases = dict(fit=order[:n//5], gate=order[n//5:3*n//10], stream=order[3*n//10:])
    return {lang: {phase: [[keys[d], parts[d][lang]] for d in docs if lang in parts[d]]
                   for phase, docs in phases.items()} for lang in LANGS}


def prepare(cache, lock):
    archives = {}
    def read(url, name):
        target = cache / name
        if not target.exists():
            check(lock and url in lock['archives'])
            cache.mkdir(parents=True, exist_ok=True)
            with urlopen(url, timeout=120) as response:
                data = response.read(5_000_000)
            check(sha(data) == lock['archives'][url])
            with target.open('xb') as f:
                f.write(data)
        data = target.read_bytes()
        archives[url] = sha(data)
        check(not lock or archives[url] == lock['archives'][url])
        return data

    index = json.loads(read(INDEX, 'runs_to_run_suites.json'))
    read(WMT, 'test-full.tgz')
    instances, predictions, counts, matched = {}, {}, {}, []
    with tarfile.open(cache / 'test-full.tgz') as bundle:
        for lang in LANGS:
            predictions[lang] = []
            for i, model in enumerate(MODELS):
                key = f'wmt_14:language_pair={lang}-en,model={model}'
                base = BASE + 'runs/' + index[key] + '/' + key + '/'
                docs, preds = [json.loads(read(base + filename, f'{lang}-{i}-' + filename))
                               for filename in ['instances.json', 'display_predictions.json']]
                check(len(docs) == len(preds) == 1000 and docs == instances.setdefault(lang, docs))
                check(len(set(d['id'] for d in docs)) == 1000)
                check(all(d['id'] == p['instance_id'] and p['train_trial_index'] == 0
                          and isinstance(p['predicted_text'], str) for d, p in zip(docs, preds)))
                predictions[lang].append([p['predicted_text'] for p in preds])
            ok, counts[lang] = match(bundle, lang, docs)
            matched.extend(ok)
    parts = group(matched)
    files = ['prepare.py', 'run.mjs', '../admission/inputs.json', '../../../docs/study-71-plan.md',
             '../../../packages/client/src/probe-horizon.ts', '../../../packages/client/src/probe-frontier.ts']
    meta = dict(models=MODELS, archives=archives, matches=counts,
                order=sha(json.dumps(parts).encode()),
                files={p: sha((HERE/p).read_text(encoding='utf8').encode()) for p in files},
                groups={lang: {k: [[d, len(rows)] for d, rows in v] for k, v in blocks.items()}
                        for lang, blocks in parts.items()})
    if not lock:
        return meta, None
    check(meta == lock)
    import sacrebleu
    check(sacrebleu.__version__ == '2.5.1')
    chrf, bleu = sacrebleu.CHRF(), sacrebleu.BLEU()
    def panel(lang, key, rows):
        refs = [instances[lang][i]['references'][0]['output']['text'] for i in rows]
        columns = []
        for model in predictions[lang]:
            hyps = [model[i] for i in rows]
            scores = [math.floor(chrf.sentence_score(h, [r]).score * 10000 + 0.5)
                      for h, r in zip(hyps, refs)]
            stats = []
            for metric in (chrf, bleu):
                counts = list(map(sum, zip(*metric._extract_corpus_statistics(hyps, [refs]))))
                check(abs(metric._compute_score_from_stats(counts).score -
                          metric.corpus_score(hyps, [refs]).score) < 1e-8)
                stats.extend(counts)
            columns.append([scores, stats, sum(not h.strip() for h in hyps)])
        return [key, columns]
    data = {lang: {k: [panel(lang, *t) for t in v] for k, v in blocks.items()}
            for lang, blocks in parts.items()}
    print(chrf.get_signature(), bleu.get_signature())
    return meta, data


if __name__ == '__main__':
    mode = sys.argv[2]
    target = HERE/'inputs.json'
    old = None if mode == '--freeze' else json.loads(target.read_text())
    manifest, panels = prepare(Path(sys.argv[1]), old)
    if old is None:
        with target.open('x', encoding='ascii') as out:
            out.write(json.dumps(manifest, indent=2)+'\n')
    else:
        dest = HERE/'panels.json'
        if mode == '--write':
            with dest.open('x', encoding='ascii') as out:
                out.write(json.dumps(panels, separators=(',', ':'))+'\n')
        else:
            check(mode == '--check' and json.loads(dest.read_text()) == panels)
    print('Verified source alignment and document partition.')
