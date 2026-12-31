# Study 80 · Protected review on 23 OpenML-CC18 tasks

[Pre-scoring commit](https://github.com/symmetryseeker/dsh-akn-plugin/blob/e3c3871337b1d6a9f953b6da92f79811cc43c83d/docs/study-80-plan.md) · [Findings](../../../docs/protected-study-80.md)

## Offline replay

From the repository root with project dependencies installed and Python 3.11+ available, run the following checks. The audit of the existing predictions uses the Python standard library only.

```sh
pnpm build
node --test test/protected-review.test.mjs
node scripts/studies/protected/run.mjs --check
python3 -B scripts/studies/protected/erratum.py
python3 -B scripts/studies/protected/audit.py
python3 -B scripts/studies/protected/test_ceiling.py
python3 -B scripts/studies/protected/accounting.py
python3 -B scripts/studies/protected/figure.py
git diff --exit-code -- assets/protected-80.svg
```

The client enforces the pre-read stop, independent approval and receipt checks. A trusted host binds the independently validated policy to the revision and provides the current authorization state. No online lookup is implemented. The TypeScript implementation is used for A. The Python audit independently reconstructs the search, selection, admission and decisions for all policies before scoring each test task. CI checks compact predictions and recomputed decision traces, without downloading source records.

The [audit correction](./ERRATUM.md) documents the original assertion failure. The correction check verifies the initial registration digest and all original vote and read traces. The additional ceiling check exhaustively compares the bound with 11,664 configurations of two receivers and a common reference.

## Refit from public inputs

Use the exact environment in `inputs.json` in the order Python, NumPy, pandas, PyArrow, SciPy, scikit-learn. The command below downloads only missing public Parquet files and official splits from the pinned OpenML URLs, verifies each digest and compares the regenerated predictions byte for byte. Keep the source cache local. Tiny numerical differences across platforms or library builds can change a tied classification. A mismatch fails the check.

```sh
python -B scripts/studies/protected/prepare.py .work/openml80 --check
```

Data and metadata originate from the [OpenML-CC18 benchmark](https://www.openml.org/search?type=study&id=99). Append the task ID in the manifest to `https://www.openml.org/t/` for its source, attribution and licensing information. This study uses a subset, one fold, exact-feature deduplication and a smaller training budget. Scores cannot be submitted as full-suite benchmark results.

## Data layout

- `inputs.json` locks public file digests, task metadata, the four disjoint partitions and code. The split digest encodes ordered original row indices for learning, selection, validation and test.
- `panels/<data-id>.json` contains selection, validation and test arrays. Each row contains three retrieval codes for k = 1, 5 and 15, support of the five-neighbor vote, four blocks of five predictions in manifest order, and one reference code. Labels use dataset-local integer codes. No feature rows or source identifiers for individual records are saved here.
- `decisions.json` contains one record per task and receiver. The trace digest covers the ordered bytes [answer, additional reads] for each arm in OBAPQDRSZ order on every test row. The audit recomputes the trace from the compact panels. The `fit` fields are quarter-unit sums over the selection partition relative to the chosen local policy.
- `summary.json` contains test levels and paired diagnostics at task and receiver level. `accounting.json` is a post-scoring reconciliation of observed costs, preservation and skipped opportunities. It does not select a new rule or conduct further tests.
