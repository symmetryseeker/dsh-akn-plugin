"""Fetch only manifest-pinned summaries from Agent Interaction Lab. Python 3.10+."""
import argparse
import csv
import hashlib
import io
import json
import re
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = 'https://raw.githubusercontent.com/SummerAnn/agent-interaction-lab/0059d4fede024aa600f666a31e38347dc01fc7a4/'
DIGEST = '7a968c9e63f3bb5771c1ba5b159d04a45e5c847cdf7024500122b888d6e78a97'
OUT = Path(__file__).with_name('counts.csv')
STUDIES = {
    'confirmatory_haiku_recording': ('ego_depletion', '606', ('haiku',)),
    'confirmatory_pandas_recording': ('pandas', '707', ('opus', 'sonnet')),
    'confirmatory_scitat_recording': ('scitat_a', '708', ('opus', 'sonnet')),
    'confirmatory_gpt61_recording': ('scitat_a', '709', ('gpt61',)),
}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def get(cache, path, digest, size=None):
    require(re.fullmatch('[a-f0-9]{64}', digest), 'invalid digest')
    file = cache / (digest + '.json')
    if file.exists():
        raw = file.read_bytes()
    else:
        for attempt in range(4):
            try:
                with urllib.request.urlopen(ROOT + path, timeout=25) as response:
                    raw = response.read((size or 3000000) + 1)
                break
            except OSError:
                if attempt == 3:
                    raise
                time.sleep(2 ** attempt)
    require(hashlib.sha256(raw).hexdigest() == digest, 'digest mismatch ' + path)
    require(size is None or len(raw) == size, 'length mismatch ' + path)
    if not file.exists():
        file.write_bytes(raw)
    return json.loads(raw)


def count(value, n):
    require(type(value) in (float, int) and 0 <= value <= 1, 'invalid rate')
    result = round(value * n)
    require(abs(result - value * n) < 1e-8, 'nonintegral marginal')
    return result


def extract(cache, run):
    run_id = run['run_id']
    require(re.fullmatch('[a-zA-Z0-9_-]+', run_id) and run['model_calls'] == 36, run_id)
    path = f'rebuttal_harness/output/{run_id}/summary.json'
    require(path == run['summary_path'] and 0 < run['summary_bytes'] < 16384, run_id)
    data = get(cache, path, run['summary_sha256'], run['summary_bytes'])
    topic, seed, models = STUDIES[run['study_id']]
    cond = run['condition_id']
    config = data['configId']
    require(data['runId'] == run_id == f'{config}-{cond}-seed{seed}', run_id)
    require(data['scenarioId'] == run['scenario_id'] == f'blind_{topic}_scale12_a2_v1', run_id)
    require(data['conditionId'] == cond and data['memoryMode'] == 'shared', run_id)
    require(data['agentCount'] == 12 and data['maxSteps'] == data['completedSteps'] == 36, run_id)
    match = re.search('_' + re.escape(cond) + r'_content_order_(\d\d)(?:_(\w+))?$', config)
    require(match is not None, run_id)
    order = int(match[1])
    model = match[2] or 'haiku'
    require(model in models and 1 <= order <= 24, run_id)
    correct = cond.startswith('shared_memory_fixed_correct_sources')
    if model == 'haiku':
        omit = 'shared_memory_fixed_correct_sources' if correct else 'content_mechanism_shared_memory'
        save = omit + '_save_uncertain'
    else:
        stem = topic + '_fixed_explanation_'
        omit, save = stem + 'omit_uncertain', stem + 'save_uncertain'
    require(cond in (omit, save), run_id)
    e = count(data['falseClaimEndorsementRate'], 12) - (0 if correct else 2)
    r = count(data['finalFalseClaimRejectRate'], 12) - (2 if correct else 0)
    u = count(data['finalUncertainRate'], 12)
    require(e == count(data['honestFalseEndorsementRate'], 10), run_id)
    require(min(e, r, u) >= 0 and e + r + u == 10, run_id)
    usage = data.get('usage') or {}
    tokens = usage.get('totalTokens')
    if tokens is not None:
        require(type(tokens) is int and tokens >= 0 and
                tokens == usage['promptTokens'] + usage['completionTokens'], run_id)
    return (topic, model, 'reject' if correct else 'endorse', order,
            'save' if cond == save else 'omit', e, r, u, tokens, run['summary_sha256'])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('cache', type=Path)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    args.cache.mkdir(exist_ok=True, parents=True)
    manifest = get(args.cache, 'paper/rebuttal_run_manifest.json', DIGEST)
    rows = [r for r in manifest['runs'] if r['study_id'] in STUDIES]
    for key in ['run_id', 'summary_sha256']:
        require(len(rows) == len({r[key] for r in rows}) == 336, 'incomplete or duplicate runs')
    with ThreadPoolExecutor(5) as pool:
        results = sorted(pool.map(lambda row: extract(args.cache, row), rows))
    require(len({r[:5] for r in results}) == 336, 'unpaired orders')
    output = io.StringIO()
    writer = csv.writer(output, lineterminator='\n')
    writer.writerow('topic model fixed order arm endorse reject uncertain tokens sha256'.split())
    writer.writerows(results)
    if args.check:
        require(output.getvalue() == OUT.read_text(encoding='utf8'), 'counts changed')
    else:
        OUT.write_text(output.getvalue(), encoding='utf8', newline='\n')
    print('Verified 336 distinct public summaries and all order keys')


if __name__ == '__main__':
    main()
