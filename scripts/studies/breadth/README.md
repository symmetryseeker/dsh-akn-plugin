# Reviewed history across eight classification datasets

[Study 43 plan](../../../docs/study-43-plan.md) · [Study 44 plan](../../../docs/study-44-plan.md) · [Findings](../../../docs/breadth-study-43-44.md) · [Sources and versions](./SOURCE.md)

The first study evaluates access to more reviewed training feedback in a fixed panel of retrieval classifiers. Four receivers obtained a mean improvement of 8.55 percentage points in accuracy across eight datasets. Equal-volume replacement had negative utility and centralized access to the same reviews reproduced every pooled prediction. The second study explores source screening under a controlled label shift on the same test panels. These studies do not measure real-world coding agents.

## Recompute the scores offline

Run from the repository root with Python 3.12 and Node 24. These steps use the standard libraries, frozen predictions, review counts and numeric test categories. They require no model credentials, network, AEN installation or GPU. Keep Python assertions enabled.

```sh
python -B scripts/studies/breadth/test_stats.py
python -B scripts/studies/breadth/test_faults.py
python -B scripts/studies/breadth/grade.py
node scripts/studies/breadth/verify.mjs
python -B scripts/studies/breadth/robustness.py
python -B scripts/studies/breadth/faults.py
node scripts/studies/breadth/verify_faults.mjs
python -B scripts/studies/breadth/figure.py
git diff --exit-code -- scripts/studies/breadth assets/breadth-43*.svg
```

- [Prediction lock](./lock.json) lists dataset order and dimensions. The uncompressed bytes of predictions.bin.gz are zero-based class indices, with axes dataset, receiver, allocation, arm, query. Query varies fastest. The labels in targets.bin.gz have axes dataset and query. The class vocabulary sorts the training labels as strings. The [paired ledger](./paired.csv) contains unscaled counts of corrections, regressions and changes. The first letter identifies the new arm, the second the comparator.
- P retains private reviewed records. S adds peer reviews. M keeps the private class counts with a pooled subset. G substitutes peer forecasts for reviews. R cyclically shifts every peer class. C computes the same pooled decision from the direct training file. The scorer requires C and S to agree on all 444,816 decisions. The frozen predictor and the study 43 scoring code were [published before scoring](https://github.com/symmetryseeker/aen/tree/9736699/scripts/studies/breadth).
- [Summary](./summary.json) includes the full arm metrics, sign flips, Holm adjustments, bootstrap interval, omission range and decision gates. The [sensitivity checks](./robustness.json) are descriptive additions. The Node checks recompute the ledger, macro F1, exact dataset tests and decision rule. The query-level Monte Carlo draws and bootstrap use Python. A small reference test checks the bit-packed sign calculation.
- [Study 44 counts](./audits.json) give per-class totals and correct counts on each receiver's private training data for clean and shifted peers. In interventions.bin.gz the arm axis instead runs through 27 base-three states, with peer IDs in increasing order excluding the receiver. The last peer varies fastest. Values 0, 1 and 2 mean absent, unchanged and shifted. [Fault results](./faults.json) use arrays indexed by the number of shifted sources. Node independently checks all placements, screening decisions, equal-count subset expectations and outcome contrasts.
- [Power illustration](./power.py) is an optional sample-size calculation for the [next design](../../../docs/general-agent-validation.md). It uses hypothetical rates.

## Optional end-to-end reconstruction

Use a fresh full checkout with no previous .work/study43 directory. The offline replay bundle omits the application and upstream corpora. A reconstruction needs the complete repository, the software in [SOURCE.md](./SOURCE.md) and access to the referenced public releases under their own terms. Check the Python environment before installing GPU dependencies. The downloader verifies byte sizes and object digests. The neural models load only from local safetensors with remote code disabled. Node and pnpm build the AEN application.

```sh
pnpm install --frozen-lockfile
pnpm build
python -B scripts/studies/breadth/fetch.py
python -B scripts/studies/breadth/prepare.py
python -B scripts/studies/breadth/encode.py
python -B scripts/studies/breadth/test_local.py
python -B scripts/studies/breadth/agent.py
node scripts/studies/breadth/exchange.mjs
python -B scripts/studies/breadth/blind.py
python -B scripts/studies/breadth/verify_local.py
python -B scripts/studies/breadth/export_targets.py
python -B scripts/studies/breadth/audit.py
git diff --exit-code -- scripts/studies/breadth
```

Then run the offline scoring steps. The exchange reuses the existing [MCP publication helper](../chronicle/exchange.mjs) in isolated study-only databases. It resumes using a local packet ledger. A clean run compares batch IDs, counts, payload size and reconstructed rows with [exchange.json](./exchange.json). Fresh database identifiers and timestamps can differ, so the receipt seal is specific to the original run. The public aggregate cannot authenticate a private database or prove an external deployment. The label file is separated by the preparation script, with no third-party escrow. Hardware and numerical differences may change predictions near ties. Report any digest mismatch as a reconstruction difference. Do not replace the published locks to conceal differences.
