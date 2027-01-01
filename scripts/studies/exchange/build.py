"""Construct anonymous vote patterns. Use --truth only after public choice freeze."""
import argparse
from collections import Counter
from itertools import chain
import json
from pathlib import Path
import re
from sources import MATH, SOURCES, fetch, hashlib, require

HERE = Path(__file__).resolve().parent
ANSWER = re.compile(r'#### (\-?[0-9\.\,]+)')


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def normalize(text):
    return ''.join(c for c in text.lower() if c.isalnum())


def answer(text):
    found = ANSWER.search(text)
    return found[1].replace(',', '') if found else None


def archive(path):
    # Stream a JSON array one complete problem at a time.
    decoder = json.JSONDecoder()
    with path.open(encoding='utf8') as f:
        require(f.read(1) == '[', 'expected JSON array')
        left = ''
        first = True
        while True:
            left += f.read(4 * 1024**2)
            while True:
                left = left.lstrip()
                if left.startswith(']'):
                    require(not (left[1:] + f.read()).strip(), 'trailing data')
                    return
                start = 0 if first else 1
                if not left or (start and not left.startswith(',')):
                    break
                start += len(left[start:]) - len(left[start:].lstrip())
                try:
                    obj, end = decoder.raw_decode(left, start)
                except json.JSONDecodeError:
                    break
                first = False
                left = left[end:]
                yield obj
            require(len(left) < 16000000 and f.tell() < path.stat().st_size, 'truncated or malformed array')


def extract(folder, questions, model):
    name, size, sha = SOURCES[model]
    path = folder / name
    with path.open('rb') as f:
        require(path.stat().st_size == size and hashlib.file_digest(f,'sha256').hexdigest() == sha, name)
    records = {}
    for row in archive(path):
        i = row['orig_dset_idx']
        require(type(i) is int and 0 <= i < len(questions) and i not in records, 'invalid question index')
        require(row['question'].strip() == questions[i] and row['orig_dset_split'] == 'test', 'question mismatch')
        require(len(row['samples']) == len(row['is_corrects']) == 10000, 'incomplete question')
        order = sorted(range(10000), key=lambda j: digest(f'AEN87/{i}/{model}/{j}'))
        records[i] = (digest(row['prompt']), [answer(row['samples'][j]) for j in order])
    return records


def blind(folder):
    official = (folder/'test.jsonl').read_bytes()
    require(hashlib.sha256(official).hexdigest() == MATH[1], 'GSM8K digest')
    questions = [json.loads(line)['question'].strip() for line in official.splitlines()]
    require(len(questions) == 1319, 'official rows')
    old = sorted((digest('aen-handoff-02-20261226|math/'+str(i)), i)
                 for i,q in enumerate(questions) if re.search(r'(?<=[.!?])\s+([^.?!]+\?)$', q))[:32]
    seen = {normalize(questions[i]) for _,i in old}
    a,b = [extract(folder, questions, model) for model in ('8B','70B')]
    info = {'available': [len(a),len(b)], 'only8B':sorted(a.keys()-b.keys()),
            'only70B':sorted(b.keys()-a.keys()), 'differentPrompt':[], 'previous':[], 'duplicate':[],
            'retained':[]}
    kept = {}
    for i in sorted(a.keys() & b.keys()):
        q = normalize(questions[i])
        if a[i][0] != b[i][0]:
            info['differentPrompt'].append(i)
        elif q in seen:
            info['previous' if any(q == normalize(questions[j]) for _,j in old) else 'duplicate'].append(i)
        else:
            seen.add(q)
            info['retained'].append(i)
            kept[i] = (a[i][1],b[i][1])
    require(kept, 'empty roster')
    return info, kept


def group(votes, gold=None):
    patterns, linked = Counter(), Counter()
    for item,(small,large) in votes.items():
        for j in range(0,10000,4):
            codes = {}
            pattern = ''.join('0' if v is None else codes.setdefault(v, str(len(codes)+1))
                              for v in chain(small[j:j+4],large[j:j+4]))
            patterns[item,pattern] += 1
            if gold is not None:
                # 9 means the official answer was absent from all eight outputs.
                linked[item,pattern,codes.get(gold[item],'9')] += 1
    return patterns, linked


def csv(header, data):
    return header + '\n' + ''.join(','.join(map(str, (*k,v)))+'\n' for k,v in sorted(data.items()))


def materialize(name, value, check):
    path = HERE/name
    if check:
        require(path.read_text(encoding='utf8') == value, 'changed '+name)
    else:
        path.write_text(value,encoding='utf8',newline='\n')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder',type=Path)
    parser.add_argument('--fetch',action='store_true')
    parser.add_argument('--check',action='store_true')
    parser.add_argument('--truth',action='store_true')
    args = parser.parse_args()
    if args.fetch:
        fetch(args.folder)
    info, votes = blind(args.folder)
    blind_counts,_ = group(votes)
    materialize('roster.json',json.dumps(info,indent=2)+'\n',args.check or args.truth)
    materialize('patterns.csv',csv('item,pattern,count',blind_counts),args.check or args.truth)
    print('Verified source roster',len(votes),'questions',sum(blind_counts.values()),'opportunities')
    print('Exclusions',{k:v for k,v in info.items() if k!='retained'})
    if args.truth:
        require((HERE/'choices.csv').exists(), 'missing frozen choices')
        gold = [answer(json.loads(row)['answer']) for row in (args.folder/'test.jsonl').read_bytes().splitlines()]
        require(all(gold[i] for i in votes),'missing official answer')
        _, linked = group(votes,gold)
        materialize('truth.csv',csv('item,pattern,correct,count',linked),args.check)


if __name__ == '__main__':
    main()
