# Study 72 · Exact early stopping for multi-source short answers

[Design and proof](../../../docs/study-72-plan.md) · [Results](../../../docs/coordinate-study-72.md) · [Public input digests](./inputs.json)

Run from the root with the locked dependencies, Node 24 and Python 3.10 or newer. Leave Python assertions enabled.

```sh
pnpm build
node --test test/token-review.test.mjs
node scripts/studies/coordinate/run.mjs --check
python -B scripts/studies/coordinate/audit.py
python -B scripts/studies/coordinate/attribution.py
python -B scripts/studies/coordinate/figure.py
git diff --exit-code -- assets/coordinate-72*.svg
```

The client sees one requested token set at a time. The simulator authenticates neither live agents nor real content. It binds the local source, scope and task and checks every read against a single fixed order. The calibration group supplies the weights. Evaluation grades are used only after the independent verifier checks every decision.

## Reproduction files

- [panels.json](./panels.json) holds validation and test groups. Each row contains five anonymous token sets, five archived F1 scores in millionths and five UTF-8 response lengths. Token numbers are meaningful only for equality within a single question. Duplicate words, case and word order do not affect the selector.
- [policy.json](./policy.json) contains validation totals, integer weights and the read order in zero-based model slots. [choices.csv](./choices.csv) records the returned slot and chronological read path. Preserve leading zeros. The grades ledger adds scores and bytes only after replay verification.
- [audit.py](./audit.py) reconstructs each shortest safe prefix by testing adversarial completions. Missing sources copy an earlier rival, or all toggle a single coordinate of the current winner. The special ID −1 stands for an unseen word. This differs from the client's direct counting implementation. The verifier also checks the whole-set baseline, Dice scores, equal weighting, the calibrated anchor and full selection.
- [summary.json](./summary.json) contains the two testing chains and the five risk bounds. The first five rows of each potential table follow the model order. The sixth uses the best observed grade per question and is an unattainable diagnostic. [attribution.py](./attribution.py) describes which source selections contributed to the raw grade difference from the anchor.

## Optional archive verification

Run `python -B scripts/studies/coordinate/prepare.py .work/helm72 --check` to retrieve missing registered [HELM Lite](https://storage.googleapis.com/crfm-helm-public/lite/benchmark_output/releases/v1.9.0/runs_to_run_suites.json) objects and verify hashes, the 470 summary inputs, two references per question, trials, split, groups and anonymous conversion. An offline cache can provide `runs_to_run_suites.json` and `{slot}-{filename}` with slots 0–4 and filenames instances.json or display_predictions.json. No original answers, prompts or reference text are included in the numeric package. CI does not access these archives.
