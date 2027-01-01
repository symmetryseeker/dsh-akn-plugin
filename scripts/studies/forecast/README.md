# Study 102 · Four historical correction receipts per M4 forecast

[Registration](https://github.com/symmetryseeker/dsh-akn-plugin/blob/cf57cd376d3269886df9e221c74be1f99e70d9ed/docs/study-102-plan.md) · [Commitment before test retrieval](https://github.com/symmetryseeker/dsh-akn-plugin/blob/a3af4c3bae0e16e949f070367d62ea9509903c9d/scripts/studies/forecast/lock.json) · [Report](../../../docs/forecast-study-102.md)

The independent unit in this offline study is a disjoint group of eight same-frequency series. The primary outcome is the comparator's mean sMAPE minus D's, in percentage points. The main tests require improvement above 0.10 points with Bonferroni adjustment across five comparisons. These are deterministic rule agents. The setup does not measure a language model, production delivery costs or a leaderboard entry.

## Replay without external data

Use Node 24, the repository pnpm lockfile and Python 3.12 with assertions enabled from the repository root. After dependencies are available, the replay below uses no network. Only crosscheck.py and verify.py require NumPy. The former also requires SciPy.

~~~sh
pnpm install --frozen-lockfile
pnpm build
node --test test/correction-index.test.mjs
node scripts/studies/forecast/route.mjs
python -B scripts/studies/forecast/score.py --check
python -B scripts/studies/forecast/figure.py
python -B scripts/studies/forecast/crosscheck.py
~~~

- [counts.json](./counts.json) gives the eligibility and cap counts. Each [panel](./panels.json) stores frequency, scope token and eight source rows. Each row contains the public series ID, prefix length, six integer query coordinates and four historical records. Each record is a feature vector and four signed improvements over the uniform blend. The unit is one millionth of a percentage point.
- [route.mjs](./route.mjs) binds the records to local evidence IDs, injects identical copies in reverse order and checks that exactly four distinct receipts are opened per decision. The mirrored allocator in [audit.py](./audit.py) independently recovers the same selections without the copies or the TypeScript library.
- [choices.json](./choices.json) follows panel and receiver order. D, P, H, F each have one array with a final action followed by four slots. A slot is four times the zero-based source index plus the historical cut index. D keeps one local record and one each from three distinct peers. P keeps all four from self. H uses the four nearest without a quota. F uses the latest from a fixed ring.
- Each [loss row](./losses.json) stores sMAPE for actions 0 through 4 and the last-value baseline N, in the same units. Action 0 is the uniform blend E. The other four put 75% weight on one base forecast and 25% on E. Only these derived scores and training summaries are included. [summary.json](./summary.json) includes per-frequency, node, overlap and action breakdowns. Its substitution bounds are post hoc arithmetic diagnostics.

## Rebuild from the public data

[inputs.json](./inputs.json) pins the [M4 competition CSVs](https://github.com/Mcompetitions/M4-methods/tree/6c1067e5a57161249b17289a565178dc7a3fb3ca/Dataset) by revision, length and Git blob ID. Fetching uses the public raw GitHub URLs. Cached copies in .work/102/Train, .work/102/Test and .work/102/public-lock.json allow offline use. The original retrieval used the same blobs from the GitHub API or raw files, verified against the tree. The first two stages work without any test outcomes.

~~~sh
python -B scripts/studies/forecast/fetch.py .work/102 Train
python -B scripts/studies/forecast/prepare.py .work/102
node scripts/studies/forecast/route.mjs .work/102
python -B scripts/studies/forecast/audit.py .work/102
python -B scripts/studies/forecast/verify.py .work/102
python -B scripts/studies/forecast/fetch.py .work/102 Test
python -B scripts/studies/forecast/grade.py .work/102
python -B scripts/studies/forecast/verify.py .work/102 --scores
~~~

The training path regenerates every eligible group, historical card and forecast. The full prediction matrix stays in scratch space. [grade.py](./grade.py) checks its digest and the publicly archived decision lock before attaching outcomes. Scores use integer forecast numerators and an exact fraction fallback near rounding boundaries. [verify.py](./verify.py) computes all historical gains and forecasts independently using NumPy, checking the rounding tolerance. [crosscheck.py](./crosscheck.py) gathers the chosen actions, repeats paired inference with SciPy and checks the veto bounds. Original creation flags `--freeze` and `--publish` are unnecessary for replay.
