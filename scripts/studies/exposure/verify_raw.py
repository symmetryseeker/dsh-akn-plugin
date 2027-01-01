"""Independent optional primary audit using the original files, pandas and SciPy."""
from pathlib import Path
import json
import sys
import numpy as np
import pandas as pd
from scipy.stats import ttest_1samp, t

root = Path(sys.argv[1])
here = Path(__file__).resolve().parent
report = json.loads((here/'summary.json').read_text(encoding='utf8'))
roster = dict(Opus='claudeopus',Sonnet='claudesonnet',Flash='gemini15flash',
              **{'GPT-3.5':'gpt35','GPT-4o':'gpt4','Llama':'llama3'})
frames = {}
identity = ['dataset','question','context_original','context_mod','mod_type']
bad = 0
for name,model in roster.items():
    df = pd.read_parquet(root/(model+'.pqt'),columns=identity+
                         [x+'_'+y for x in ('prior','post') for y in ('response','correct')])
    df = df.loc[df.dataset!='drugs'].reset_index(drop=True)
    if frames:
        pd.testing.assert_frame_equal(df[identity],frames['Opus'][identity])
    for x in ('prior','post'):
        df[x] = df[x+'_response'].fillna('').str.normalize('NFKC').str.casefold().str.split().str.join(' ')
        assert not ((df[x]=='') & (df[x+'_correct']==1)).any()
    odd = df[(df.prior==df.post) & (df.prior_correct!=df.post_correct)]
    bad += len(odd)
    assert all(a.strip()==b.strip() for a,b in zip(odd.prior_response,odd.post_response))
    frames[name] = df
assert bad==1

passed = 0
for name,df in frames.items():
    peers = [m for m in ['Opus','Flash','GPT-4o','Llama']
             if m!={'Sonnet':'Opus','GPT-3.5':'GPT-4o'}.get(name,name)]
    mask = (df.prior!='') & (df.post!='') & (df.prior!=df.post)
    marks = pd.DataFrame({'P':df.prior_correct,'C':df.post_correct})
    result = report['models'][name]
    assert int(mask.sum())==result['rawCounts']['request']
    for arm,field in [('D','prior'),('E','post')]:
        p = sum(frames[k][field].eq(df.prior).astype(int) for k in peers)
        c = sum(frames[k][field].eq(df.post).astype(int) for k in peers)
        take = ((df.prior!='') & (df.post=='')) | (mask & (p>c))
        marks[arm] = np.where(take,marks.P,marks.C)
    q = marks.groupby([df.context_original,df.question,df.mod_type.eq('0')]).mean()
    groups = q.groupby(level=[0,1]).mean().groupby(level=0).mean()*100
    assert len(groups)==798
    np.testing.assert_allclose(groups.mean(),[result['accuracyAndRates']['all'][a] for a in groups],
                               rtol=0,atol=1e-7)
    for ref in ['P','C','E']:
        diff = groups.D-groups[ref]
        raw = ttest_1samp(diff,1,alternative='greater').pvalue
        saved = result['tests'][ref]
        ci = t.interval(.95,len(groups)-1,loc=diff.mean(),scale=diff.sem())
        np.testing.assert_allclose(saved['ci95'],ci,rtol=0,atol=1e-8)
        np.testing.assert_allclose(saved['p'],raw,rtol=1e-6,atol=0)
        assert (raw<.05/18)==saved['passed']
        passed+=int(saved['passed'])
assert passed==report['passed']
print('Archive, source weights, intervals and all 18 paired tests agree. One whitespace discrepancy.')
