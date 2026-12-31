"""Score only after verifying all logs. Recompute corpus metrics from counts."""
from collections import Counter, defaultdict
import csv
import io
import json
import math
from statistics import mean, stdev
import sys

from reconstruct import ARMS, ACTIVE, HERE, IDS, gain, verify


def corpus(counts):
    # Default effective-order chrF2 and exp-smoothed, case-sensitive 13a BLEU.
    usable = [(a,b,c) for a,b,c in zip(counts[0:18:3], counts[1:18:3], counts[2:18:3]) if a and b]
    precision = mean(c/a for a,b,c in usable) if usable else 0
    recall = mean(c/b for a,b,c in usable) if usable else 0
    chrf = 500*precision*recall/(4*precision+recall) if precision else 0
    length, target, *grams = counts[18:]
    if not any(grams[:4]) or not all(grams[4:]):
        return chrf, 0
    missing = 0
    ratios = []
    for correct, total in zip(grams[:4], grams[4:]):
        missing += int(not correct)
        ratios.append((correct or 2**(-missing))/total)
    bleu = 100*math.exp(min(0, 1-target/length)+mean(map(math.log, ratios)))
    return chrf, bleu


def graded(clock, data, actions):
    counts = defaultdict(lambda: [0]*28)
    rows = {}
    for lang, choices in actions.items():
        docs = dict(data[lang]['stream'])
        for t, selected in choices.items():
            panel = docs[clock[t]]
            for i, decision in enumerate(selected):
                baseline = panel[i][0]
                for a, j in decision.items():
                    values, stats, blanks = panel[j]
                    bucket = counts[lang, i, a]
                    for k, value in enumerate(stats):
                        bucket[k] += value
                    ds = [x-y for x,y in zip(values,baseline,strict=True)]
                    n = len(ds)
                    rows[lang,t,i,a] = Counter(
                        n=n, score=sum(values), blank=blanks, peer=n*int(j!=i),
                        improved=sum(d>0 for d in ds), worse=sum(d<0 for d in ds),
                        scaled=sum(gain(d) for d in ds), changed_D=n*int(j!=decision['D']),
                        changed_H=n*int(j!=decision['H']), changed_F=n*int(j!=decision['F']))
    return rows, counts


def total(records):
    result = Counter()
    for x in records:
        result.update(x)
    return result


def interval(values, critical):
    avg = mean(values)
    radius = critical*stdev(values)/math.sqrt(len(values))
    return dict(delta=avg, lower=avg-radius, upper=avg+radius)


def report(rows, counts, logs):
    by_doc = defaultdict(Counter)
    by_lang = defaultdict(Counter)
    by_slot = defaultdict(Counter)
    for (lang,t,i,a), r in rows.items():
        by_doc[t,i,a].update(r)
        by_lang[lang,a].update(r)
        by_slot[i,a].update(r)
    times = sorted({t for t,i,a in by_doc})
    assert times == [t for t in range(327) if t%4]
    metrics = {k: corpus(v) for k, v in counts.items()}
    def fees(a,i):
        return 3.25*sum(v[a]['pairs'][i] for v in logs.values()) if a in ACTIVE else 0

    def doc(t, i, a):
        row = by_doc[t,i,a]
        return row['scaled']/(2000*row['n']) - fees(a,i)/1499

    def macro(t,a):
        return mean(doc(t,i,a) for i in IDS)

    def basic(r, fee, scores):
        return dict(**r, sentence_chrf=r['score']/r['n']/10000, fee=fee,
                    gross=r['scaled']/2000/r['n'], micro=(r['scaled']/2000-fee)/r['n'],
                    chrf=mean(p[0] for p in scores), bleu=mean(p[1] for p in scores))

    arms, directions, risks, tests = {}, {}, [], {}
    for a in ARMS:
        r = total(by_slot[i,a] for i in IDS)
        assert r['n'] == 1499*5
        arms[a] = basic(r, sum(fees(a,i) for i in IDS),
                        [metrics[lang,i,a] for lang in logs for i in IDS])
        arms[a]['net'] = mean(macro(t,a) for t in times)
        arms[a]['doc_gross'] = arms[a]['net']+arms[a]['fee']/r['n']
        arms[a]['share_D'] = mean(by_doc[t,i,a]['changed_D']/by_doc[t,i,a]['n'] for t in times for i in IDS)
        if a in 'UDAHT':
            assert arms[a]['fee'] == 1293.5
        if a in ACTIVE:
            arms[a]['late'] = sum(v[a]['late'] for v in logs.values())
            arms[a]['starts'] = list(map(sum,zip(*(v[a]['starts'] for v in logs.values()))))
            arms[a]['events'] = sum(len(v[a]['changes']) for v in logs.values())
    for lang in logs:
        directions[lang] = {a:basic(by_lang[lang,a],3.25*sum(logs[lang][a]['pairs']) if a in ACTIVE else 0,
                                    [metrics[lang,i,a] for i in IDS]) for a in ARMS}
    testing = True
    for a in 'DHAUFPS':
        test = interval([macro(t,'T')-macro(t,a) for t in times], 1.98)
        test['micro'] = arms['T']['micro']-arms[a]['micro']
        passed = test['lower']>10 and test['micro']>0
        test['status'] = ('pass' if passed else 'stop') if testing else 'descriptive'
        tests[a] = test
        testing = testing and passed
    for i in IDS:
        r = interval([doc(t,i,'T')-doc(t,i,'P') for t in times],2.62)
        r.update(by_slot[i,'T'])
        r['fee'] = fees('T',i)
        risks.append(r)
    return dict(arms=arms, tests=tests, risk=risks, protected=all(x['lower']>=-10 for x in risks),
                languages=directions, logs=logs)


def rounded(x):
    if isinstance(x, dict):
        return {k:rounded(v) for k,v in x.items()}
    if isinstance(x, list):
        return [rounded(v) for v in x]
    return round(x,6) if isinstance(x,float) else x


def emit(name, text):
    target = HERE/name
    if sys.argv[1:] == ['--write']:
        with target.open('x', encoding='ascii', newline='\n') as f:
            f.write(text)
    else:
        assert len(sys.argv) == 1 and target.read_text(encoding='ascii') == text, name


if __name__ == '__main__':
    clock, data, actions, logs = verify()
    rows, counts = graded(clock, data, actions)
    result = rounded(report(rows, counts, logs))
    out = io.StringIO()
    w = csv.writer(out, lineterminator='\n')
    w.writerow(['lang','tick','receiver','arm',*next(iter(rows.values())).keys()])
    for key,r in rows.items():
        w.writerow([*key,*r.values()])
    emit('groups.csv',out.getvalue())
    emit('summary.json',json.dumps(result,indent=2)+'\n')
    print('Verified 245 scored document groups and 7,495 receiver positions.',result['tests']['D'])
