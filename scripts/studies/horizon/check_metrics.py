"""Optional independent SacreBLEU check on concatenated public translations."""
from collections import defaultdict
import json
from pathlib import Path
import sys
import tarfile
import sacrebleu
from audit import corpus, graded
from prepare import LANGS, group, match, sha, WMT
from reconstruct import ARMS, IDS, load, verify

if __name__ == '__main__':
    assert sacrebleu.__version__ == '2.5.1'
    cache = Path(sys.argv[1])
    manifest = load('inputs.json')
    clock, data, actions, logs = verify()
    _, counts = graded(clock, data, actions)
    docs, predictions, matches = {}, {}, []
    bundle = cache/'test-full.tgz'
    assert sha(bundle.read_bytes()) == manifest['archives'][WMT]
    with tarfile.open(bundle) as src:
        for lang in LANGS:
            for i in IDS:
                values = []
                for name in ['instances', 'display_predictions']:
                    raw = (cache/f'{lang}-{i}-{name}.json').read_bytes()
                    end = f"wmt_14:language_pair={lang}-en,model={manifest['models'][i]}/{name}.json"
                    assert [sha(raw)] == [v for k,v in manifest['archives'].items() if k.endswith(end)]
                    values.append(json.loads(raw))
                questions, responses = values
                assert docs.setdefault(lang, questions) == questions
                predictions[lang,i] = [p['predicted_text'] for p in responses]
            matches.extend(match(src, lang, docs[lang])[0])
    parts = group(matches)
    assert sha(json.dumps(parts).encode()) == manifest['order']
    chrf, bleu = sacrebleu.CHRF(), sacrebleu.BLEU()
    cache_scores = {}
    for lang, choices in actions.items():
        index = dict(parts[lang]['stream'])
        references = []
        selected = defaultdict(list)
        for t, receivers in choices.items():
            for row in index[clock[t]]:
                references.append(docs[lang][row]['references'][0]['output']['text'])
                for i, decision in enumerate(receivers):
                    for a,j in decision.items():
                        selected[i,a].append(predictions[lang,j][row])
        for (i,a), hypotheses in selected.items():
            key = (lang, tuple(hypotheses))
            if key not in cache_scores:
                cache_scores[key] = [metric.corpus_score(hypotheses,[references]).score
                                     for metric in (chrf, bleu)]
            for x,y in zip(corpus(counts[lang,i,a]), cache_scores[key], strict=True):
                assert abs(x-y)<1e-8, (lang, i, a, x, y)
    assert len(counts) == len(LANGS)*len(IDS)*len(ARMS)
    print('Verified 250 pairs of corpus scores against original concatenated public responses.')
    print(chrf.get_signature(), bleu.get_signature())
