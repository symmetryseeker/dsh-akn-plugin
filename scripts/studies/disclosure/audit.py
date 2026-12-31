"""Recreate every peer packet and refit the frozen HellaSwag estimator in Python."""
from collections import Counter
import csv
import hashlib
import io
import json
import math
from pathlib import Path
import runpy
from statistics import mean, stdev
import struct
import sys

ROOT = Path(__file__).resolve().parent
OLD = ROOT.parent/'contrast'
ARMS = 'LKFTDG'


def sha(b):
    return hashlib.sha256(b).hexdigest()


def reconstruct(arm, receiver, profiles, selected, ask):
    trace = bytearray()
    requests = replies = 0
    for step in range(1+int(ask)):
        for i,(tag, fields) in enumerate(profiles):
            if i == receiver:
                continue
            if step:
                mask = sum(1 << j for j in selected)
                req = struct.pack('>H', 32768+mask)
                out = b''.join(struct.pack('>hh', *fields[j]) for j in sorted(selected))
            else:
                req = bytes([int(arm=='F')])
                out = bytes([tag])
                if arm=='F':
                    out += b''.join(struct.pack('>hh', *p) for p in fields)
            requests += len(req)
            replies += len(out)
            trace.extend(req)
            trace.extend(out)
    expected = 8+16*len(profiles[0][1]) if arm=='F' else 16+16*len(selected) if ask else 8
    assert requests+replies == expected <= 216
    return requests,replies,sha(trace)


def trained():
    original = runpy.run_path(str(OLD/'audit.py'))
    rows = [row for block in json.loads((OLD/'panels.json').read_text())['train'] for row in block]
    assert len(rows)==2928
    beta = original['fit'](rows,'A')
    counts = Counter((i,original['band'](p,'K'),p[0]==y) for peers,y in rows for i,p in enumerate(peers))

    def evaluate(peers):
        size = len(peers[0][2])
        score = [0]*size
        for i,p in enumerate(peers):
            key = original['band'](p,'K')
            odds = 3*(counts[i,key,True]+1)/(counts[i,key,False]+1)
            score[p[0]] += original['million'](max(0,math.log(odds)))
        k = [c if score[c]+405465>=max(score) else score.index(max(score)) for c,_,_ in peers]
        if size==5:
            return k,k
        prob = [original['million'](original['predict'](beta,original['features'](peers,j,'A')))
                for j in range(size)]
        a = [c if 2*max(prob)<=3*prob[c]+2000 else prob.index(max(prob)) for c,_,_ in peers]
        return k,a
    return evaluate


def verify(panels, lines):
    policy = trained()
    groups = []
    nominations, traffic = Counter(), Counter()
    for g, block in enumerate(panels):
        agents = [{a: Counter() for a in ARMS} for _ in range(5)]
        for t,(profiles,grade) in enumerate(block):
            votes = [tag % 16 for tag,_ in profiles]
            ids = list(dict.fromkeys(votes))
            n = len(ids)
            nominations[n] += 1
            assert len(profiles)==5 and -1 <= grade < n
            peers = []
            for tag, fields in profiles:
                assert len(fields)==len(profiles[0][1]) and 2 <= len(fields) <= 13
                assert 0<=tag<64 and (tag%16)<len(fields)
                assert all(-1000<=x<=1000 for pair in fields for x in pair)
                assert bool(tag&32)==(fields[tag%16][1]>0)
                peers.append([ids.index(tag%16), int(bool(tag&16)), [fields[j] for j in ids]])
            k,a = policy(peers)
            for i,(own,_,_) in enumerate(peers):
                sizes = {}
                for arm in ARMS:
                    ask = arm=='T' or (1<n<5 and (arm=='D' or
                          (arm=='G' and max(map(votes.count,ids))<4)))
                    choice = own if arm=='L' else a[i] if ask or arm=='F' else k[i]
                    if arm in 'FTD':
                        assert choice==a[i]
                    rounds = requests = replies = 0
                    if arm!='L':
                        rounds = 1+int(ask)
                        requests,replies,digest = reconstruct(arm,i,profiles,ids,ask)
                        expected = [g,t,i,arm,choice,requests+replies,rounds,digest]
                        assert next(lines)==list(map(str,expected)), (g,t,i,arm)
                    sizes[arm] = requests+replies
                    change = int(choice!=own)
                    gain,loss = int(change and choice==grade),int(change and own==grade)
                    before = 1000*gain-1500*loss-change
                    net = before-4*rounds-sizes[arm]/16
                    agents[i][arm].update(n=1, correct=int(choice==grade), gain=gain, loss=loss,
                        changed=change, requests=requests, replies=replies, payload=sizes[arm],
                        rounds=rounds, extra=int(ask), before=before, net=net)
                for other in 'FTK':
                    traffic[other+'_more'] += int(sizes['D']>sizes[other])
                    traffic[other+'_less'] += int(sizes['D']<sizes[other])
                    traffic[other+'_equal'] += int(sizes['D']==sizes[other])
        groups.append(agents)
    assert next(lines,None) is None
    return groups,nominations,traffic


def total(rows):
    r = Counter()
    for x in rows:
        r.update(x)
    return r


def metrics(rows):
    r = total(rows)
    return dict(**r, micro_net=r['net']/r['n'], micro_before=r['before']/r['n'],
                micro_pct=100*r['correct']/r['n'], macro_pct=100*mean(v['correct']/v['n'] for v in rows),
                macro_net=mean(v['net']/v['n'] for v in rows),
                macro_before=mean(v['before']/v['n'] for v in rows))


def summarize(groups,nominations,traffic):
    grouped = {a:[total(position[a] for position in block) for block in groups] for a in ARMS}
    stats = {a:metrics(grouped[a]) for a in ARMS}
    receivers = [{a:metrics([block[i][a] for block in groups]) for a in ARMS} for i in range(5)]
    assert all(s['n']==4085 for s in stats.values())
    tests = {}
    confirm = True
    for other in 'KL':
        ds = [(x['net']-y['net'])/x['n'] for x,y in zip(grouped['D'],grouped[other])]
        assert len(ds)==38
        delta, half = mean(ds), 2.027*stdev(ds)/math.sqrt(38)
        micro = stats['D']['micro_net']-stats[other]['micro_net']
        leave = [(sum(ds)-v)/37 for v in ds]
        ok = delta-half>10 and micro>0
        tests[other] = dict(delta=delta, lower=delta-half, upper=delta+half, micro=micro,
            no_communication=stats['D']['macro_before']-stats[other]['macro_before'],
            wins=sum(v>0 for v in ds), ties=ds.count(0), losses=sum(v<0 for v in ds),
            leave_one_out=[min(leave),max(leave)],
            status=('pass' if ok else 'stop') if confirm else 'descriptive')
        confirm = confirm and ok
    savings = {a:100*(1-stats['D']['payload']/stats[a]['payload']) for a in 'FTK'}
    return dict(arms=stats, contrasts=tests, receivers=receivers, nominations=dict(sorted(nominations.items())),
                traffic=dict(traffic), saving_pct=savings, engineering_pass=savings['F']>=20)


def rounded(value):
    if isinstance(value,dict):
        return {k:rounded(v) for k,v in value.items()}
    if isinstance(value,list):
        return list(map(rounded,value))
    return round(value,6) if isinstance(value,float) else value


def emit(filename,content):
    path = ROOT/filename
    if sys.argv[1:]==['--write']:
        with path.open('x',encoding='ascii',newline='\n') as out:
            out.write(content)
    else:
        assert len(sys.argv)==1 and path.read_text(encoding='ascii')==content, filename


def main():
    lock = json.loads((ROOT/'inputs.json').read_text())
    for p,expected in lock['files'].items():
        assert sha((ROOT/p).read_text(encoding='utf8').encode())==expected
    panels = json.loads((ROOT/'panels.json').read_text())
    assert list(map(len,panels))==lock['sizes']
    with (ROOT/'decisions.csv').open(newline='') as f:
        rows = csv.reader(f)
        assert next(rows)=='group item receiver arm answer bytes rounds trace'.split()
        groups,nominations,traffic = verify(panels,rows)
    summary = rounded(summarize(groups,nominations,traffic))
    s = io.StringIO()
    writer = csv.writer(s,lineterminator='\n')
    fields = list(groups[0][0]['L'])
    writer.writerow(['group','receiver','arm',*fields])
    for g,block in enumerate(groups):
        for i,receiver in enumerate(block):
            for a,r in receiver.items():
                assert r['correct']==receiver['L']['correct']+r['gain']-r['loss']
                writer.writerow([g,i,a,*(r[k] for k in fields)])
    emit('groups.csv',s.getvalue())
    emit('summary.json',json.dumps(summary,indent=2)+'\n')
    print('Rebuilt 20,425 transcripts and all choices.',summary['contrasts']['K'],summary['saving_pct'])


if __name__=='__main__':
    main()
