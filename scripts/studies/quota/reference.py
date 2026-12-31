"""Cross-check the HELM file join from the raw prediction and reference texts."""
from collections import Counter
import json
import sys
from pathlib import Path

from prepare import HOME, RUNS, grades, read

lock = json.loads((HOME/'inputs.json').read_bytes())
cache = Path(sys.argv[1])
counts = {}
for t in RUNS:
    count = Counter()
    for i in range(5):
        raw = read(cache, t, i, False, {}, lock)
        scores = grades(read(cache, t, i, True, {}, lock))
        for r in raw['request_states']:
            v = r['instance']
            if v.get('perturbation'):
                continue
            pred = r['result']['completions'][0]['text'].strip()
            options = v['references']
            if t in ('legal', 'lsat'):
                labels = {chr(65+j) for j, ref in enumerate(options) if 'correct' in ref['tags']}
            else:
                labels = {ref['output']['text'].strip() for ref in options if 'correct' in ref['tags']}
            assert labels
            value = int(bool(pred) and pred in labels)
            count['checked'] += 1
            count['disagreements'] += int(value != scores[v['id'], r['train_trial_index']])
        del raw, scores
    print(t, dict(count), flush=True)
    counts[t] = count
assert __debug__ and sum(v['checked'] for v in counts.values()) == 66915
assert not any(v['disagreements'] for v in counts.values())
