# Study 105 · Select a history source before reading its outcomes

[Design](https://github.com/symmetryseeker/dsh-akn-plugin/blob/6ba8becdfd3df6d71862874eaf5a98bdb8161229/docs/study-105-plan.md) · [M4 policy before M3](https://github.com/symmetryseeker/dsh-akn-plugin/blob/ac2ca81be6d74e99fd18d923fd74f015717083d5/scripts/studies/deferral/policy.json) · [M3 allocation and prediction lock](https://github.com/symmetryseeker/dsh-akn-plugin/blob/c85e794c20e6964006bda7c8422b2a639dffbaaf/scripts/studies/deferral/lock.json) · [Report](../../../docs/deferral-study-105.md)

Study 104 provides all three historical outcomes per training example. An exhaustive search selects a depth-two tree on 2,304 M4 networks. The other 768 M4 networks can only switch a leaf to private history. Both external branches survived. On M3 each of 239 networks contains eight deterministic receivers. This is offline transfer across forecasting datasets. It provides no estimate of performance in language model hosts.

## Replay the committed artifacts

Run from the repository root with Node 24, pnpm and Python 3.12. Keep Python assertions enabled for every check. NumPy is needed for confirm.py, rebuild.py and crosscheck.py. The last one also needs SciPy. After installing dependencies the following uses only the checkout.

~~~sh
pnpm install --frozen-lockfile
pnpm build
node --test test/history-selector.test.mjs
python -B scripts/studies/deferral/learn.py
python -B scripts/studies/deferral/confirm.py
node scripts/studies/deferral/route.mjs
python -B scripts/studies/deferral/analyse.py --check
python -B scripts/studies/deferral/figure.py
python -B scripts/studies/deferral/crosscheck.py
git diff --exit-code -- assets/deferral-105.svg
~~~

The CI path refits the policy, reproduces all six arms in the client, checks the Python mirror, recomputes the report and redraws the chart. The local NumPy and SciPy checks independently search the policy space, compare the network-level tests and exhaust all 81 labelings of the four frozen leaves.

## Rebuild from the public archives

Use a fresh .work/105 directory. The first two commands fetch or verify cached M4 training files and three M3 ZIPs. The curl command retrieves the public pre-score lock. In PowerShell use curl.exe. The rest runs locally. Raw forecasts, archives and outcomes stay under .work. See [the previous study](../bounded/README.md) for reconstructing the M4 training evidence itself.

~~~sh
python -B scripts/studies/forecast/fetch.py .work/102 Train
python -B scripts/studies/deferral/fetch.py .work/105
python -B scripts/studies/deferral/build.py .work/102 .work/105
node scripts/studies/deferral/route.mjs .work/105
python -B scripts/studies/deferral/mirror.py .work/105
python -B scripts/studies/deferral/rebuild.py .work/105
curl -fL https://raw.githubusercontent.com/symmetryseeker/dsh-akn-plugin/c85e794c20e6964006bda7c8422b2a639dffbaaf/scripts/studies/deferral/lock.json -o .work/105/public-lock.json
python -B scripts/studies/deferral/evaluate.py .work/105
python -B scripts/studies/deferral/rebuild.py .work/105 --scores
~~~

## Read the records

- [inputs.json](./inputs.json) pins the original ZIPs. [counts.json](./counts.json) tracks all 2,829 input series. [lock.json](./lock.json) binds the policy, inputs, eligibility counts, panels, decisions and both local forecast matrices. Gzip hashes are computed over decompressed bytes.
- [panels.json.gz](./panels.json.gz) contains frequency, scope digest and eight rows per network. Each row stores ID, length, private action, features, inner loss totals and four historical records. Only metadata and the receiver's own inner state enter the tree.
- [choices.json.gz](./choices.json.gz) groups rows in the same order. Each row contains fixed alternatives in D, P, H, F order, then the calibrated G and original T triples of leaf, route and decision. Each decision contains the proposal, margin flag and four slots. Divide each zero-based slot by four and take the floor to recover the source. A pooled route may still read only the receiver's records.
- [scores.json.gz](./scores.json.gz) follows flattened panel order. Each row contains the five raw and five bounded losses in millionths of an sMAPE point, then five pairs counting clipped and changed forecast steps. [summary.json](./summary.json) separates receipt reads, changed forecasts and paired effects. The analysis uses network means, a 0.10-point margin and five one-sided tests. Identical decisions remain in the family as a failed comparison.
