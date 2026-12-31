# Study 73 · Answer adoption on QuAC

[Registered design](../../../docs/study-73-plan.md) · [Study report](../../../docs/adoption-study-73.md) · [Archive manifest](./inputs.json)

Use the locked dependencies, Node 24 and Python 3.10 or newer from the repository root. Keep Python assertions enabled.

```sh
pnpm build
node --test test/answer-adoption.test.mjs
node scripts/studies/adoption/run.mjs --check
python -B scripts/studies/adoption/audit.py
python -B scripts/studies/adoption/decompose.py
python -B scripts/studies/adoption/figure.py
git diff --exit-code -- assets/adoption-73*.svg
```

The Node runner ranks the five sources, fits two regularized adoption policies, and replays the same frozen decisions on the original and paired dialect views. It uses Gauss-Jordan elimination. The Python audit independently solves the normal equations by Cholesky decomposition, reconstructs every nomination and acceptance, compares all recorded slots and quantized predictions, then reads evaluation grades. The veto and adoption identities are checked per item and again with equal article weights. CI needs no external models or archive access.

## File layout

- [inputs.json](./inputs.json) binds the original objects, model order, article counts, grouping digest and analysis code. The Classic v0.4.0 index points to v0.3.0 runs for this roster. Only trial zero is retained.
- [panels.json](./panels.json) contains 144 ranking groups with five archived token F1 grades per item in millionths. Calibration, raw and dialect records each contain five evidence objects, five grades and five UTF-8 byte lengths. Token IDs are local to one question. The evidence flags record exact passage containment, copying a prior answer and explicit no-answer phrases. Supported counts distinct tokens present in the passage. No original question, article, reference or response text is included.
- [policy.json](./policy.json) stores the zero-based source ranking, reliability weights, number of calibration disagreements and fitted coefficients rounded to thousandths for inspection. Routing uses full precision coefficients and integer thousandths of the predicted benefit. Positive predictions accept the proposal.
- [choices.csv](./choices.csv) records the selected source for each arm, followed by the two predicted benefits. Each raw item and its paired stress case share group and item coordinates. S and Z return the same answer but Z reads all five responses. C always adopts the weighted review. J and M use different consensus rules. F, L and A accept or decline C according to the registered fixed, vote-only and full rules.
- [grades.csv](./grades.csv) records the outcome of the decision and the score under each arm. The proposal difference is in millionths. [summary.json](./summary.json) reports per-task means, article-weighted contrasts, event counts and receiver risk. The dialect view is descriptive and never expands the independent sample. [decompose.py](./decompose.py) recovers the positive and negative contributions of adopted and declined nominations.

## Optional verification against public archives

Run `python -B scripts/studies/adoption/prepare.py .work/helm73 --check`. This verifies the [HELM Classic release index](https://storage.googleapis.com/crfm-helm-public/classic/benchmark_output/releases/v0.4.0/runs_to_run_suites.json), ten model files, partition, evidence and anonymous scores. Only missing files in the registered manifest are retrieved. An offline cache may supply `runs_to_run_suites.json` and `quac{slot}-{filename}` for slots 0–4 and filenames instances.json and display_predictions.json. The original files stay out of version control.
