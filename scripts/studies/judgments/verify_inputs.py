"""Recheck stripped data from the pinned files without exposing generated text."""
import json
import re
import sys
from pathlib import Path
from prepare import HERE, check, digest, roster


def extract(text, n, key, model):
    # Match the original three tiers. For the greedy second regex, only
    # the first matching line can win. Choose the rightmost valid match on it.
    primary = re.search(r'answer is \(?([A-J])', text)
    if primary:
        letter = primary[1]
    else:
        alt = re.search(r'[aA]nswer:\s*[A-J]', text)
        if alt:
            start = text.rfind('\n', 0, alt.start()) + 1
            letter = re.match(r'.*[aA]nswer:\s*([A-J])', text[start:])[1]
        else:
            tokens = re.findall(r'\b[A-J]\b', text)
            letter = tokens[-1] if tokens else None
    if letter and letter in 'ABCDEFGHIJ'[:n]:
        return ord(letter) - 65, int(primary is not None), 0
    vote = int(digest(['guess62',key,model]),16) % n
    return vote, 0, 1


def main(folder):
    pinned = json.loads((HERE/'inputs.json').read_text())['data']
    meta, models, train, test = roster(folder, pinned['archives'])
    check(meta == pinned, 'roster changed')
    data = json.loads((HERE/'partitions.json').read_text())
    counts = []
    for keys, rows in [(train, data['calibration'])]+[(test[s], data['heldout'][s]) for s in test]:
        check(len(keys) == len(rows), 'missing rows')
        for key, row in zip(keys,rows):
            k, votes, strong, fallback, gold = row
            n = len(models[0][key]['options'])
            out = [extract(m[key]['generated_text'], n, key, i) for i,m in enumerate(models)]
            check(k == n and len(votes) == len(out) == 5, 'bad voter count')
            for i,(x, first, guess) in enumerate(out):
                check(((strong >> i)&1, (fallback >> i)&1) == (first, guess), 'parsing flags')
                check((votes[i] == gold) == (x == models[i][key]['answer_index']), 'label mismatch')
                for j in range(i):
                    check((votes[i] == votes[j]) == (x == out[j][0]), 'partition mismatch')
        counts.append(len(rows))
    print('Reconciled all', sum(counts)*5, 'predictions and agreement groups.')


if __name__ == '__main__':
    main(Path(sys.argv[1]))
