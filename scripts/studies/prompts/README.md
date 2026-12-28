# Prompt transfer replay

Studies [35](../../../docs/study-34-35-plan.md) and [36](../../../docs/study-36-plan.md) share data and allocation keys. The [report](../../../docs/transfer-study-34-36.md) distinguishes the two planned comparisons from the post-hoc counterfactual. See [attribution, license and bit layout](./SOURCE.md) for the underlying public correctness indicators.

## Offline replay

From the repository root, with Python 3.12 and Node 24. No Python packages, inference endpoint or secret required. Keep Python assertions enabled.

```sh
python -B scripts/studies/prompts/train.py
python -B scripts/studies/prompts/replay.py
python -B scripts/studies/prompts/sources.py
python -B scripts/studies/prompts/bounds.py
python -B scripts/studies/prompts/power.py
python -B scripts/studies/prompts/test_panel.py
node scripts/studies/prompts/check.mjs
python -B scripts/studies/prompts/figure.py
git diff --exit-code -- scripts/studies/prompts assets/prompts-35*.svg
```

- `train.py` re-creates `weights.json` from twelve subjects. Its grid lists the local, prior and peer weights in quarters. Validation scores are proportions.
- `replay.py` produces `paired.csv` and `summary.json`. `sources.py` checks the first two columns of policy counts against the original replay and writes `sources.csv` and `sources.json`. Neighbor IDs are zero-based indices in `source.json`.
- Each CSV row is a subject and a receiver. The denominator includes 32 overlapping allocations. Policy columns count correct decisions. Divide `uniform_sum` by another 100 for the uniform policy. Gains and losses count wrong-to-right and right-to-wrong changes on the exact same questions. Compute ratios within rows, then average by subject. Never treat the denominator as the number of independent trials.
- `bounds.py` uses exact rational arithmetic on the counts. Each oracle can only accept or reject a given policy for an entire group. No test outcomes enter a deployable rule.
- `power.py` computes prospective power for hypothetical independent task pairs, with no measured outcomes as input. It uses a fixed total number of tasks, a binomial number of discordant pairs and a conditional binomial test. See [interpretation and limitations](../../../docs/paired-power.md).
- `test_panel.py` verifies disjointness in all allocations and flips held-out bits for the first and last allocation in each test subject. Node independently rebuilds both action hashes, all paired outcomes and control columns from individual bits, conditional on the frozen weights and the three-peer graph. It does not independently fit the weights or reproduce p-values.
- `figure.py` writes both SVGs from the summaries. No error bars are computed over repeated splits.

## Optional upstream reconstruction

Use an environment with requests, NumPy and PyArrow. These commands access public Hugging Face data. The full parquet spot checks include additional source fields in the local cache. Only the binary correctness indicators are repacked. Keep the cache under the ignored .work directory.

```sh
python -B scripts/studies/prompts/fetch.py
python -B scripts/studies/prompts/pack.py
python -B scripts/studies/prompts/audit_source.py
git diff --exit-code -- scripts/studies/prompts/source.json scripts/studies/prompts/outcomes.bin
```

The first step verifies all 855 LFS digests with the pinned tree. The audit separately compares six model and format combinations from a second pinned revision of the full dataset. This tests index consistency at those positions. The upstream archive determines the remaining row mappings.
