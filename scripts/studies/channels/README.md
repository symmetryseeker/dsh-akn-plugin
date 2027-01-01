# Study 82 · Peer selection across disjoint sensor channels

[Registration](https://github.com/symmetryseeker/dsh-akn-plugin/blob/af3c243ab3f59754c08bdd99dac6ea6a25676395/docs/study-82-plan.md) · [Decisions committed without test targets](https://github.com/symmetryseeker/dsh-akn-plugin/tree/8a617eb7d9f1b1111d80fac5a31c2b07706e68e1/scripts/studies/channels) · [Report](../../../docs/channel-study-82.md)

## Replay the published decisions

From the repository root, install the repository dependencies with pnpm and use Node 24 and Python 3.11 or later. The audit and figure need only the Python standard library.

```sh
pnpm build
node --test test/admitted-review.test.mjs
node scripts/studies/channels/run.mjs --check
python3 -B scripts/studies/channels/audit.py --verify-blind
python3 -B scripts/studies/channels/audit.py --check
python3 -B scripts/studies/channels/test_bound.py
python3 -B scripts/studies/channels/diagnose.py --check
python3 -B scripts/studies/channels/figure.py
git diff --exit-code -- assets/channels-82.svg
```

The Node replay reconstructs every receiver's plan, tests the candidate weights with the isolated client and checks the resulting decisions. The independent Python replay recomputes the same choices and message digests. The blind path uses the historical calibration and admission labels only. The evaluation path additionally reads test targets. The source archive is public and contains labels. These steps document the sequence of analysis without claiming independent custody of test answers.

## Refit from the UEA archive

Use Python 3.12.0, NumPy 2.4.6 and SciPy 1.17.1 as frozen in inputs.json. Run `python -B scripts/studies/channels/build.py .work/channel82 --check`. Missing archives are obtained from the [time series classification repository](https://www.timeseriesclassification.com/dataset.php). Place the original dataset ZIPs under that cache directory for an offline run. Keep raw files outside Git. The builder checks the uncompressed TRAIN and TEST file digests, channel assignments and split identities before fitting. It then compares every quantized report and label with the publication. Other numerical libraries or hardware may change rounding or near ties. The CI replay does not train or download data.

## Evidence map

- inputs.json binds the study specification, implementations and source digests. The input to each receiver is a disjoint group of channels on the same item. Training labels are shared.
- panels/ holds probability vectors in integer units of 1/4096. Rows are calibration, admission, test in that order. The final view is a centralized comparator. Method order is linear kernel ridge, radial kernel ridge, seven nearest neighbors.
- blind.json contains one decision per test item and receiver in OPBFWTKGZCR order. R is a list of actions for all unordered pairs. Average their scores to recover the expected utility of a single random pair. The audit never counts these alternatives as independent samples.
- bounds.json records the label-free upper bounds for each primary contrast and their common opportunity. targets.json contains test class indices. summary.json includes receiver risks, utility, intervals and the frozen decision rule. Read p values outside the failed primary gate descriptively.
- diagnose.py, diagnostics.json and the exhaustive synthetic tests were added after scoring. They explain the existing comparisons without changing them or fitting a new policy.

This is a public benchmark of offline classifier reports. It cannot support a claim of significant gains for live agents, learned push policies or the full AEN stack.
