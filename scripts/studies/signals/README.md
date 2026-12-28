# Study 45 · transferring a recipient audit to new time series

[Plan before inference](https://github.com/symmetryseeker/aen/blob/338c9db/docs/study-45-plan.md) · [Predictions before scoring](https://github.com/symmetryseeker/aen/tree/a4483b5/scripts/studies/signals) · [Findings](../../../docs/signals-study-45.md)

The prior rule screened each peer by class-balanced recall on the receiver's own reviewed training history. Study 45 applied it to 16 new datasets, four deterministic receiver algorithms and four training allocations. Only 10 of 16 datasets exceeded the minimum improvement against a size-matched control under one shifted source. The predeclared breadth criterion required 12. No external inference service was used.

## Offline scoring

From the checkout root, Python 3.12 and Node 24 with their standard libraries are sufficient. Keep Python assertions enabled. The last command checks the tracked files in a complete Git checkout.

```sh
python -B scripts/studies/signals/test_signals.py
python -B scripts/studies/signals/grade.py
node scripts/studies/signals/verify.mjs
python -B scripts/studies/signals/figure.py
git diff --exit-code -- scripts/studies/signals assets/signals-45*.svg
```

The [input manifest](./inputs.json) fixes dataset order, row counts, sorted class strings, lengths and SHA-256 of the two uncompressed .ts files in TRAIN then TEST order. The tested conditions follow [lock.json](./lock.json). Each uncompressed byte of predict.gz is a zero-based class index. The axes are dataset, receiver, allocation, condition, source subset and query, with query varying fastest. Each receiver uses peers in ascending node ID with itself excluded. Condition 0 uses clean deliveries. Conditions 1–3 shift one peer's labels in turn. Conditions 4–6 substitute one peer's actual leave-one-out training forecasts in turn. The three bits of the subset select the three peers, with bit zero denoting the first. Private examples are retained even in subset zero. Repeated subsets with equivalent inputs must reproduce their clean predictions. Target bytes in target.gz follow dataset then query order.

[reviews.json](./reviews.json) contains the receiver's per-class support, number of incorrect training forecasts for each peer and the receiver's per-class correct counts, in dataset, receiver-allocation, peer, delivery form and class order. Delivery forms are correct, shifted, forecast. The matched control averages all same-count subsets, preserving the retained sample count of each individual decision. [results.json](./results.json) contains all means and prespecified tests, [cells.json](./cells.json) each receiver by dataset. Pair codes put the replacement first. G screens by chance recall, M randomly selects the same number of peers, A takes all, T ranks and selects two, P stays private. The Node implementation checks subset choice and outcome counts independently and enumerates all 65,536 patterns for the direction tests. Python computes the percentile intervals. Neither procedure treats allocations, peer positions or receiver repetitions as additional datasets.

## Optional public reconstruction

Use a fresh, complete checkout, a clean .work/study45 cache, Node 24, pnpm, Python 3.12 and NumPy 2.4.6. Only the download step needs upstream data access after dependencies are available. The standard scoring path above does not download anything. The full procedure starts local MCP processes and uses fresh isolated SQLite databases. No personal AEN database is read.

```sh
pnpm install --frozen-lockfile
pnpm build
python -B scripts/studies/signals/fetch.py
python -B scripts/studies/signals/prepare.py
python -B scripts/studies/signals/classify.py
node scripts/studies/signals/exchange.mjs
python -B scripts/studies/signals/blind.py
python -B scripts/studies/signals/verify_local.py
python -B scripts/studies/signals/export.py
git diff --exit-code -- scripts/studies/signals
```

Run the offline scoring commands after reconstruction. The publication helper [performs local MCP round-trips](../chronicle/exchange.mjs). Fresh receipt identifiers differ. Compare deterministic payload IDs, feedback rows and sizes with [exchange.json](./exchange.json). The original seal includes instance-specific digests. Public hashes cannot authenticate an unseen local database. Different numerical libraries may resolve close class boundaries differently. Report discrepancies against the original lock. The local reconstruction check builds an alternative Gram-matrix implementation without reading the evaluation categories. Both implementations are from this project.

## Provenance

We acknowledge H. A. Dau et al., [The UCR Time Series Classification Archive](https://www.cs.ucr.edu/~eamonn/time_series_data_2018/) and the original data creators. Per-dataset archives were obtained from [Time Series Classification](https://www.timeseriesclassification.com/dataset.php). Exact public URLs and uncompressed file digests are in the input manifest. The original archive and data remain subject to their respective terms. We provide derived class indices, counts and predictions. No raw time series, model weights, private records or credentials are included. This study uses a custom few-shot protocol with simulated source faults. It does not implement a full-training leaderboard protocol or measure deployed LLM agents.
