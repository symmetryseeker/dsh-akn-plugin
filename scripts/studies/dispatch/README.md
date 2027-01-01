# Study 85 · Cost-aware transport dispatch

[Registration](https://github.com/symmetryseeker/dsh-akn-plugin/blob/2c9c1ee83bd3c7a0e15215e91efc94f18e78a093/docs/study-85-plan.md) · [Forecasts frozen before replay](https://github.com/symmetryseeker/dsh-akn-plugin/tree/ba4473015e2ee7b07e99392fcdb47cef3c33bca1/scripts/studies/dispatch) · [Findings](../../../docs/dispatch-study-85.md)

## Reproduce from published probability reports

Run at the repository root with Node 24, the pinned project dependencies and Python 3.11 or later. Replay is offline and uses the Python standard library.

```sh
pnpm build
node --test test/transport-selection.test.mjs test/switching-opportunity.test.mjs test/claim-boundary.test.mjs
node scripts/studies/dispatch/run.mjs --plans
node scripts/studies/dispatch/run.mjs --check
python3 -B scripts/studies/dispatch/audit.py --check
node scripts/studies/dispatch/accounting.mjs
python3 -B scripts/studies/dispatch/figure.py
git diff --exit-code -- assets/dispatch-85.svg
```

To refit from the [UCR archive](https://www.timeseriesclassification.com/dataset.php), run `python -B scripts/studies/dispatch/build.py .work/choose85 --check` with the Python, NumPy and SciPy versions recorded in inputs.json. Missing .ts files are obtained from the public ZIP archives. Place the original TRAIN and TEST files under the cache directory for offline refitting. Each uncompressed file must match its digest. The model uses the same features as study 84, applied to a single channel. Numerical libraries can affect the rounding of near ties.

## What is verified

- inputs.json locks source, versions and task splits. The last field of each test row is excluded before numeric decoding. panels/ stores integer probability vectors on the historical calibration partition and on the subsequent workload. Calibration risks fix the order of the two peers.
- plans.json contains the route, budget, lower and upper byte bounds and forecast in thousandths of a byte for every session. The selector receives historical path counts, class count, window length, session length, envelope overhead and budget. It cannot inspect the current reports. Its histogram requires complete historical panels.
- frames.json records complete decisions, requests, replies, and stream digests for both actions. The [study 84 format](../batched/) is unchanged. The independent Python replay reconstructs these streams, the stopping rule and the calibration frequencies. Its numerical forecast cross-check tolerates one thousandth of a byte of floating-point difference. Gate decisions use the exact published integer prices.
- summary.json reports all 17 task families with five sessions per receiver. H pays the cheaper of two fixed routes separately per receiver. I is the sum of the cheaper session costs using hindsight. Both are analytical comparators. accounting.mjs was added after scoring to reconcile the registered costs using a general paired-loss audit. Context buckets are unique per receiver in this workload, so that check does not estimate predictability on unseen data.
- The separate claim-boundary tests are software checks for governance. There was no execution of online agents or claim about classification accuracy.
