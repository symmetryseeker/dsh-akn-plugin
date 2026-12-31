"""Generate stripped calibration counts and test outcomes only after public registration."""
import json
import sys
from collections import Counter, defaultdict
from prepare import HERE, compact, digest, require, verify


def bank(snippets):
    counts = defaultdict(Counter)
    for text in snippets:
        for i, char in enumerate(text):
            for k in range(min(5, i) + 1):
                counts[text[i-k:i]][char] += 1
    return counts


def predict(model, prompt):
    for order in range(5, -1, -1):
        votes = model.get(prompt[len(prompt) - order:])
        if votes:
            total = sum(votes.values())
            if total >= 2 or order == 0:
                winner = min(votes, key=lambda char: (-votes[char], char))
                band = 2 * int(order >= 3) + int(2 * votes[winner] >= total)
                return winner, band
    raise ValueError('empty model')


def example(models, side, query):
    # No target enters predict. Only a cell is exposed before the allocation.
    local, a = predict(models[side], query[:12])
    peer, b = predict(models[1-side], query[:12])
    return 4 * a + b, 2 * int(local == query[12]) + int(peer == query[12])


def generate(path):
    train, cal, test = verify(path)
    for i, pair in enumerate(train):
        models = [bank(bank_rows) for bank_rows in pair]
        for side in (0, 1):
            prior = [[0, 0, 0] for _ in range(16)]
            for query in cal[i][side]:
                cell, code = example(models, side, query)
                prior[cell][0] += 1
                if code in (1, 2):
                    prior[cell][code] += 1
            stream = ''.join(f'{cell:x}{code}' for cell, code in
                             (example(models, side, q) for q in test[i][side]))
            yield dict(pool=i, side=side, prior=prior, stream=stream)


if __name__ == '__main__':
    lines = list(generate(sys.argv[1]))
    body = ''.join(compact(row) + '\n' for row in lines)
    path = HERE / 'ledger.jsonl'
    if sys.argv[2:] == ['--write']:
        with path.open('x', encoding='ascii', newline='\n') as out:
            out.write(body)
    else:
        require(not sys.argv[2:] and path.read_text() == body, 'ledger mismatch')
    print('Verified', len(lines), 'directional streams', digest(lines))
