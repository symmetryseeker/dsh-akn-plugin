"""Recreate the paper-era call catalog and project only ordered assistant requests."""
import ast
import hashlib
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'trajectory'))
from archive import DOMAINS, SIZES, HELD, dump, save, sha, matrix
from verify import locked

COMMIT = '37199f36924c8896f5e048360691f8476cd89ba1'
BLOBS = dict(airline='adc5c09a155d82d91e2f0647682023419eaca2ea',
             retail='182295868b2e2d5046309588e4d225d4ffa09552',
             telecom='c531b4c717233285271f3c4039961a6a8e562ed6',
             user='a79447b0af1abbe23caeaaefa79b34432279f942')


def catalog(root):
    result = {}
    for domain,digest in BLOBS.items():
        raw = (root/(domain+'.py')).read_bytes()
        if hashlib.sha1(f'blob {len(raw)}\0'.encode()+raw).hexdigest()!=digest:
            raise ValueError('Unexpected catalog file: '+domain)
        # Static syntax only. Do not import or run benchmark tools.
        tree = ast.parse(raw)
        if domain=='user':
            result[domain] = sorted({n.name for n in ast.walk(tree) if isinstance(n,ast.FunctionDef)})
            continue
        entries = {}
        for fn in ast.walk(tree):
            if not isinstance(fn,ast.FunctionDef):
                continue
            for tag in fn.decorator_list:
                if isinstance(tag,ast.Call) and ast.unparse(tag.func)=='is_tool':
                    kind, = tag.args
                    role = {'ToolType.WRITE':'change','ToolType.READ':'read',
                            'ToolType.GENERIC':{'calculate':'read','transfer_to_human_agents':'change'}.get(fn.name)}
                    entries[fn.name] = role[ast.unparse(kind)]
                    assert entries[fn.name] in ('read','change')
        assert len(entries)==dict(airline=14,retail=15,telecom=13)[domain]
        result[domain] = entries
    return result


def project(old,root):
    locked(old)
    table = catalog(root)
    observed = set()
    ordered = []
    baseline = json.loads((old/'inputs.json').read_bytes())['tasks']
    for d,domain in enumerate(DOMAINS):
        for j,runs in enumerate(matrix(old,d)):
            if j<SIZES[d]//4:
                continue
            task = len(ordered)
            assert baseline[task]['domain']==d
            registry = {}
            rows = []
            for k,run in enumerate(runs):
                calls, opaque = [], set()
                for m in run['messages']:
                    if m['role']!='assistant':
                        continue
                    for c in m['tool_calls'] or []:
                        key = dump([c['name'],c['arguments']])
                        opaque.add(registry.setdefault(key,len(registry)))
                        kind = table[domain].get(c['name'],'unknown')
                        if kind=='unknown':
                            assert domain=='telecom' and c['name'] in table['user']
                            observed.add(c['name'])
                        invocation = 'sha256:'+sha((f'aen96/{task}/'+key).encode())
                        calls.append(dict(invocation=invocation,kind=kind))
                prev = baseline[task]['rows'][k]
                assert sorted(opaque)==prev['actions']
                rows.append(dict(calls=calls,clean=prev['normal'] and not prev['toolError']))
            ordered.append(rows)
    assert len(ordered)==sum(HELD)
    save(root/'effects.json',ordered)
    return {'commit':COMMIT,'assistant':{d:table[d] for d in DOMAINS},'observedUserOnly':sorted(observed)}


if __name__=='__main__':
    data = project(Path(sys.argv[1]),Path(sys.argv[2]))
    path = HERE/'catalog.json'
    if '--freeze' in sys.argv:
        with path.open('x',newline='\n') as f:
            f.write(json.dumps(data,indent=2,sort_keys=True)+'\n')
    else:
        assert json.loads(path.read_bytes())==data
    print('Verified source catalog, projected 210 tasks and found',len(data['observedUserOnly']),'user-only names')
