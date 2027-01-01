"""Project nine pinned public paper archives without exposing conversation text."""
import hashlib
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
DOMAINS = ['airline','retail','telecom']
MODELS = ['claude-3-7-sonnet-20250219','gpt-4.1-2025-04-14','o4-mini-2025-04-16']
SIZES = [50,114,114]
HELD = [n-n//4 for n in SIZES]
FIELDS = ['assistantMessages','toolCalls','promptTokens','completionTokens','noUsage']


def sha(data):
    return hashlib.sha256(data).hexdigest()


def dump(obj):
    return json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(',',':'), allow_nan=False)


def save(path, data):
    path.write_text(dump(data)+'\n', encoding='utf8', newline='\n')


def project(run, symbols):
    actions, messages, counts = set(), 0, [0]*4
    errors = False
    for m in run['messages']:
        if m['role']=='tool' and m['requestor']=='assistant':
            assert isinstance(m['error'],bool)
            errors |= m['error']
        if m['role']!='assistant':
            continue
        messages += 1
        usage = m.get('usage')
        if usage is None:
            counts[3] += 1
        else:
            counts[1] += usage['prompt_tokens']
            counts[2] += usage['completion_tokens']
        for c in m['tool_calls'] or []:
            assert isinstance(c['name'],str) and isinstance(c['arguments'],dict)
            key = dump([c['name'],c['arguments']])
            actions.add(symbols.setdefault(key,len(symbols)))
            counts[0] += 1
    return dict(normal=run['termination_reason']=='user_stop',toolError=errors,
                actions=sorted(actions)), [messages,*counts]


def success(run):
    reward = run['reward_info']['reward']
    assert isinstance(reward,(int,float)) and 0<=reward<=1
    return int(reward==1)


def matrix(root, idx):
    domain = DOMAINS[idx]
    files = json.loads((HERE/'sources.json').read_bytes())['sha256']
    definitions = None
    by_source = []
    for model in MODELS:
        name = f'{model}_{domain}_default_{MODELS[1]}_4trials.json'
        raw = (root/name).read_bytes()
        if sha(raw)!=files[name]:
            raise ValueError('Archive digest mismatch: '+name)
        data = json.loads(raw)
        config = data['info']
        assert config['agent_info']['llm']==model and config['user_info']['llm']==MODELS[1]
        assert config['num_trials']==4
        roster = {t['id']:sha(dump(t).encode()) for t in data['tasks']}
        assert len(data['tasks'])==len(roster)==SIZES[idx]
        if definitions is None:
            definitions = roster
        assert definitions==roster
        cells = {(s['task_id'],s['trial']):s for s in data['simulations']}
        assert len(cells)==len(data['simulations'])==4*len(roster)
        assert set(cells)=={(key,i) for key in roster for i in range(4)}
        by_source.append(cells)
    ordered = sorted(definitions, key=lambda k:(sha(f'aen95/v1/{domain}/{k}'.encode()),k))
    for key in ordered:
        yield [source[key,i] for source in by_source for i in range(4)]


def prepare(root):
    history, tasks, usage = [], [], []
    for domain,n in enumerate(SIZES):
        wins = [0,0,0]
        for j,runs in enumerate(matrix(root,domain)):
            if j<n//4:
                for i,r in enumerate(runs):
                    wins[i//4] += success(r)
                continue
            symbols = {}
            rows, resources = zip(*(project(r,symbols) for r in runs))
            tasks.append(dict(domain=domain,rows=rows))
            usage.append(resources)
        history.append([dict(domain=domain,source=i,wins=w,attempts=4*(n//4)) for i,w in enumerate(wins)])
    assert len(tasks)==len(usage)==sum(HELD)
    save(root/'inputs.json',dict(history=history,tasks=tasks))
    save(root/'usage.json',usage)
    print('Matched task rosters',SIZES,'held out',HELD,'calibration',history)


if __name__=='__main__':
    prepare(Path(sys.argv[1]))
