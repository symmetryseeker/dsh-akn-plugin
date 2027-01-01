# Study 81 · Complementary observations

[Initial protocol](https://github.com/symmetryseeker/dsh-akn-plugin/tree/77e0db64ba33626a2f6761e7c8b2cfe1eb7d663e/scripts/studies/multiview) · [Predictions before test label release](https://github.com/symmetryseeker/dsh-akn-plugin/tree/f7a8416a8f255416189aa4d38b56f0af74e08fd2/scripts/studies/multiview) · [Results](../../../docs/multiview-study-81.md)

## Verify the published predictions

From the repository root with the project dependencies installed, use the project Node and pnpm versions and Python 3.11+.

```sh
pnpm build
node --test test/view-review.test.mjs
node scripts/studies/multiview/run.mjs --check
python3 -B scripts/studies/multiview/audit.py --verify-blind
python3 -B scripts/studies/multiview/test_bound.py
python3 -B scripts/studies/multiview/audit.py --check
python3 -B scripts/studies/multiview/accounting.py
python3 -B scripts/studies/multiview/test_margin.py
python3 -B scripts/studies/multiview/figure.py
git diff --exit-code -- assets/multiview-81.svg
```

The independent audit uses the Python standard library. It reselects all models, origins and integer weights from historical messages and checks every action. Only the grading stage reads test labels. The opportunity check is also performed on a development partition whose outcomes are never used. The synthetic margin check and accounting script were added after scoring. Neither selects a policy or changes the registered tests.

## Refit from public features

Use the Python, NumPy and SciPy versions listed in `inputs.json`. Run `python -B scripts/studies/multiview/prepare.py .work/multiview81 --check`. Missing files are downloaded from the [fixed feature archive](https://github.com/ChuanbinZhang/Multi-view-datasets/tree/03ead31e6538322e4e0701c3c28a01595c1a015d). Each file must match the published digest before processing. Keep raw data local and refer to the original dataset descriptions for attribution and use terms. Different floating-point libraries may change a near tie. A mismatch in the integer reports fails verification.

## Format and scope

- `inputs.json` fixes source file digests, dimensions, software, code, the registration document and the ordered split digests. The public data already included labels. Stratification uses these labels. We separated policy execution from evaluation scoring within this project.
- `panels/*.json` contains historical labels and arrays of integer probability units. The axes are row, view, algorithm, class. The last view is the pooled comparator. Slots 0–2 are linear kernel ridge, Gaussian kernel ridge and seven-neighbor classification. Rows are ordered as calibration, opportunity-only development, then held-out test. Raw features, item identifiers and test labels are absent.
- `blind.json` fixes the report digests, plans and decisions. Model identifiers equal three times the view index plus the algorithm slot. Choices have axes item, receiving view, strategy in OPAFSKZC order. `opportunity.json` contains single-contrast bounds, the joint upper bound and disagreement counts. The initial ungraded commit contains no `targets.json`.
- `targets.json` contains only test class indices. `summary.json` records per-dataset and aggregate results and each receiver's change relative to O and P. Ordered tests after a failed gate are descriptive only. `accounting.json` reconciles the same controls and gains against additional errors.
- Results apply to these eight feature matrices and these training partitions. View-specific predictions with shared labels do not establish independent knowledge creation or online agent behavior.
